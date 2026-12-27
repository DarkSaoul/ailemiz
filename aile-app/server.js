'use strict';
// Ailemiz: davetli aile üyeleri için mesaj ve arama sunucusu. Node 22.13+ ve tar kullanır.
if (Number(process.versions.node.split('.')[0]) < 22 || !require('node:module').isBuiltin('node:sqlite')) {
  console.error('SQLite modülüne sahip Node.js 22.13 veya üzeri gerekli.');
  process.exit(1);
}
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const backups = require('./yedek');
const auth = require('./auth');
process.umask(0o077);
const push = require('./push');
const fcm = require('./fcm');

const PORT = +(process.env.PORT || 3917);
const ORIGIN = (process.env.ORIGIN || 'http://localhost:' + PORT).replace(/\/$/, '');
const ROOT = new URL(ORIGIN).pathname.replace(/\/$/,'') + '/';
if (!/^\/(?:[a-zA-Z0-9_-]+\/)*$/.test(ROOT)) throw Error('Geçersiz uygulama yolu');
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const TURN_HOST = process.env.TURN_HOST || '';
const TURN_SECRET = process.env.TURN_SECRET || '';
const SECURE = ORIGIN.startsWith('https:');
const RING_MS = +(process.env.RING_MS || 50000);
const PUB = path.join(__dirname, 'public');
const DB = path.join(DATA, 'db.json');
const KEYFILE = process.env.BACKUP_KEY_FILE || path.join(DATA,'yedek.key');
const PHOTOS = path.join(DATA, 'photos'); // fotoğraflar ve sesli mesajlar
const BACKUP = process.env.BACKUP_DIR || path.resolve(DATA) + '-yedek';
const KEEP_DAYS = 14;
const GROUP = 'aile'; // herkesin yazdığı ortak sohbetin kimliği

fs.mkdirSync(PHOTOS, { recursive: true, mode: 0o700 });
const rnd = n => push.b64u(crypto.randomBytes(n));
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');

// ---------- Veri ----------
let db = { users: [], sessions: {}, read: {}, vapid: null };
if (fs.existsSync(DB)) db = JSON.parse(fs.readFileSync(DB, 'utf8'));
db.devices ||= {};
db.failures ||= [];
for (const key of Object.keys(db.sessions)) db.devices[key] ||= {id:rnd(15),label:'Önceki oturum',created:0};
if (!db.vapid) db.vapid = push.createVapid();
function save() {
  try {
    for (const key of Object.keys(db.devices)) if (!db.sessions[key]) delete db.devices[key];
    fs.writeFileSync(DB + '.tmp', JSON.stringify(db), { mode: 0o600, flush:true });
    fs.renameSync(DB + '.tmp', DB);
  } catch (e) {
    if (fs.existsSync(DB)) db = JSON.parse(fs.readFileSync(DB,'utf8'));
    throw e;
  }
}
const COLORS = 6;
function addUser(name, admin) {
  const u = { id: rnd(6), name, admin: !!admin, color: db.users.length % COLORS, invite: rnd(24), avatar: '', subs: [], fcm: [], seen: 0 };
  db.users.push(u); save(); return u;
}
const linkOf = u => u.password ? ORIGIN + '/' : ORIGIN + '/d/' + u.invite;

// Parolayı yalnız standart girdiden al. Veritabanına açık parola yazılmaz.
if (process.argv[2] === 'yonetici-sifre') {
  if (process.stdin.isTTY) { console.error('Şifreyi standart girdiden verin. OKU.txt dosyasına bakın.'); process.exit(1); }
  const pw = fs.readFileSync(0,'utf8').replace(/\r?\n$/,'');
  auth.hash(pw).then(record => {
    const a = db.users.find(u => u.admin) || addUser(process.argv[3] || 'Baba',true);
    a.password = record; delete a.invite; a.subs = [];
    for (const key of Object.keys(db.sessions)) if (db.sessions[key] === a.id) delete db.sessions[key];
    save();
    console.log('Yönetici şifresi kaydedildi.');
  }).catch(() => { console.error('Şifre kaydedilemedi. 8 ile 128 karakter kullanın.'); process.exitCode=1; });
  return;
}

// Komut satırı: node server.js yonetici "Baba"
if (['yonetici','yonetici-yenile'].includes(process.argv[2])) {
  let a = db.users.find(u => u.admin);
  if (!a) a = addUser((process.argv[3] || 'Yönetici').slice(0, 30), true);
  if (process.argv[2] === 'yonetici-yenile') {
    if (!a.password) a.invite = rnd(24);
    a.subs = [];
    for (const key of Object.keys(db.sessions)) if (db.sessions[key] === a.id) delete db.sessions[key];
    save();
  }
  console.log(linkOf(a));
  process.exit(0);
}
save();

const store = require('./messages').open(DATA);
function addMessage(from, to, kind, body, extra) {
  const m = family.expand(store.add(from,to,kind,body,extra));
  emitMessage(m, 'msg', m);
  return m;
}
function emitMessage(m, type, data) {
  if (m.to === GROUP) emitAll(type, data); else { emit(m.from, type, data); emit(m.to, type, data); }
}
function dropMedia(id) {
  if (/^[\w-]{22}$/.test(id)) fs.unlink(path.join(PHOTOS,id), e => {
    if (e && e.code !== 'ENOENT') console.error('Medya silinemedi:', e.code);
  });
}
function deleteMessage(m) {
  store.erase(m.id);
  if (['voice','photo','file','video'].includes(m.kind)) dropMedia(m.body);
  emitMessage(m, 'del', { id: m.id });
}
const user = id => db.users.find(u => u.id === id);

// ---------- Canlı bağlantı (SSE) ----------
const clients = new Map(); // cid -> {uid,res,buf,seq,visible,gone}
function sendTo(c, type, data) {
  const e = { id: ++c.seq, s: JSON.stringify({ type, data }) };
  c.buf.push(e); if (c.buf.length > 300) c.buf.shift();
  if (c.res) c.res.write('id: ' + e.id + '\ndata: ' + e.s + '\n\n');
}
function emit(uid, type, data, except) {
  clients.forEach((c, cid) => { if (c.uid === uid && cid !== except) sendTo(c, type, data); });
}
const emitAll = (type, data) => clients.forEach(c => sendTo(c, type, data));
const online = uid => Array.from(clients.values()).some(c => c.uid === uid && c.res && c.visible);
function presence(uid) {
  const u = user(uid); if (!u) return;
  const on = online(uid);
  if (u._on === on) return;
  Object.defineProperty(u, '_on', { value: on, writable: true, configurable: true, enumerable: false });
  if (!on) { u.seen = Date.now(); try { save(); } catch (e) { console.error('Son görülme kaydedilemedi:', e.code); } }
  emitAll('presence', { id: uid, online: on, seen: u.seen });
}
setInterval(() => {
  const now = Date.now();
  clients.forEach((c, cid) => {
    if (c.res) c.res.write(': .\n\n');
    else if (now - c.gone > 60000) clients.delete(cid);
  });
}, 20000).unref();

// ---------- Bildirim ----------
function notify(uid, payload, ttl) {
  const u = user(uid); if (!u) return;
  u.subs.slice().forEach(s => push.send(s, payload, db.vapid, ORIGIN, ttl).then(code => {
    if (code === 404 || code === 410) { u.subs = u.subs.filter(x => x.endpoint !== s.endpoint); save(); }
    else if (code < 200 || code > 299) console.error('bildirim gönderilemedi, kod:', code);
  }).catch(e => console.error('Bildirim kaydı güncellenemedi:',e.code)));
}

// Yeni mesaj bildirimi: native uygulaması (FCM token'ı) olana gerçek native bildirim,
// yoksa web push. Böylece mesaj bildirimleri de arama gibi native ve profil resimli gelir.
function msgPush(toU, fromU, text, g) {
  const tag = 'm' + (g ? GROUP : fromU.id);
  const title = fromU.name + (g ? ' (Aile grubu)' : '');
  if (fcm.enabled() && toU.fcm && toU.fcm.length) {
    const body = String(text || '');
    // NOT: 'from' FCM'de rezerve bir anahtardır; 'fromid' kullanıyoruz.
    // YALNIZCA-VERI (data-only): bildirimi her zaman uygulamanın kendi kodu çizer (onMessageReceived),
    // böylece uygulama kapalıyken bile gönderenin profil fotoğrafı (avatar) gösterilir.
    // (notification bloğu eklenirse sistem çizer ve avatar görünmez; arama da data-only ve kapalıyken çalışıyor.)
    const data = { type: 'msg', fromid: String(fromU.id), name: title, body, tag, avatar: fromU.avatar || '' };
    toU.fcm.slice().forEach(t => fcm.send(t, data).then(code => {
      if (code === 404 || code === 410 || code === 403) { toU.fcm = toU.fcm.filter(x => x !== t); save(); }
    }).catch(() => {}));
    return;
  }
  notify(toU.id, { title, body: text, tag }, 86400);
}

// Mesajı kaydeder, uygulaması açık olmayanlara bildirim yollar.
function deliver(me, to, kind, body, text, extra) {
  let m;
  try { m = addMessage(me.id, to.id, kind, body, extra); }
  catch (e) { if (['photo','voice','file','video'].includes(kind)) dropMedia(body); throw e; }
  const g = to.id === GROUP;
  (g ? db.users.filter(u => u.id !== me.id) : [to]).forEach(u => {
    if (!online(u.id)) msgPush(u, me, text, g);
  });
  return m;
}

// ---------- Yedek ----------
let backupState = { at: 0, ok: true }, backingUp = false, downloading = false;
const dayName = () => {
  const d = new Date();
  return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(x=>String(x).padStart(2,'0')).join('-');
};
async function backup() {
  if (backingUp) return;
  backingUp = true;
  try {
    fs.mkdirSync(BACKUP,{recursive:true,mode:0o700});
    const file = path.join(BACKUP,dayName()+'.aile');
    if (!fs.existsSync(KEYFILE) && fs.readdirSync(BACKUP).some(f => /^\d{4}-\d\d-\d\d\.aile$/.test(f))) {
      throw new Error('Eski yedek anahtarı bulunamadı. Yeni anahtar üretilmedi.');
    }
    const password = backups.dailyKey(KEYFILE);
    if (!fs.existsSync(file)) await backups.archive(db,store,file,password);
    if (!fs.existsSync(KEYFILE) || fs.statSync(file).size < 50) throw new Error('Yedek veya anahtar eksik');
    const days = fs.readdirSync(BACKUP).filter(f => /^\d{4}-\d\d-\d\d\.aile$/.test(f)).sort();
    for (const old of days.slice(0,-KEEP_DAYS)) fs.unlinkSync(path.join(BACKUP,old));
    backupState = { at: fs.statSync(file).mtimeMs, ok:true };
  } catch (e) { if (backupState.ok) alertTelegram('Günlük yedek oluşturulamadı. Yönetim ekranını kontrol edin.'); backupState.ok = false; console.error('Yedek alınamadı:',e.message); }
  finally { backingUp = false; }
}


async function sendBackup(res,password) {
  if (typeof password !== 'string' || password.trim().length < 12 || password.length > 256) throw new Err(400,'En az 12 karakterlik bir yedek parolası belirleyin');
  if (downloading) throw new Err(409,'Bir yedek hazırlanıyor');
  downloading = true;
  const file = path.join(DATA,'.indir-' + rnd(12) + '.aile');
  try {
    await backups.archive(db,store,file,password);
    if (res.destroyed) return;
    res.writeHead(200, { 'Content-Type':'application/octet-stream', 'Cache-Control':'no-store',
      'Content-Length':fs.statSync(file).size,'Content-Disposition':'attachment; filename="aile-yedek-' + dayName() + '.aile"' });
    try { await require('node:stream/promises').pipeline(fs.createReadStream(file),res); }
    catch (e) { if (e.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw e; }
  } finally { downloading = false; fs.rmSync(file,{force:true}); }
}

// ---------- Aramalar ----------
const calls = new Map(); // id -> {id,from,to,video,fromCid,toCid,state,timers}
const pub = c => ({ id: c.id, from: c.from, to: c.to, video: c.video });
const busy = uid => family.inside(uid) || Array.from(calls.values()).some(c => c.from === uid || c.to === uid);
function endCall(c, reason) {
  if (!calls.delete(c.id)) return;
  c.timers.forEach(clearTimeout);
  const d = { id: c.id, reason };
  emit(c.from, 'call-end', d); emit(c.to, 'call-end', d);
  // Native çağrılan kişinin çalan arama bildirimini kapat (arayan kapattı/zaman aşımı/cevaplandı).
  const toU = user(c.to);
  if (fcm.enabled() && toU && toU.fcm && toU.fcm.length) {
    toU.fcm.slice().forEach(t => fcm.send(t, { type: 'callend', call: c.id }).catch(() => {}));
  }
  try {
    if (c.state === 'ringing') addMessage(c.from, c.to, 'missed', c.video ? 'video' : 'audio');
    else addMessage(c.from, c.to, 'call', String(Math.round((Date.now() - c.start) / 1000)));
  } catch (e) { console.error('Arama kaydı oluşturulamadı:', e.code); }
  if (c.state === 'ringing') {
    if (reason !== 'declined') notify(c.to, { title: user(c.from) ? user(c.from).name : '', body: 'Cevapsız arama', tag: 'call' }, 86400);
  }
}
function ringPush(c) {
  const to = user(c.to), from = user(c.from); if (!to || !from) return;
  // Native uygulaması olan (FCM token'ı bulunan) kullanıcıya gerçek arama ekranı gönder.
  if (fcm.enabled() && to.fcm && to.fcm.length) {
    const data = { type: 'call', call: c.id, name: from.name, video: c.video ? '1' : '0', avatar: from.avatar || '' };
    to.fcm.slice().forEach(t => fcm.send(t, data).then(code => {
      if (code === 404 || code === 410 || code === 403) { to.fcm = to.fcm.filter(x => x !== t); save(); }
      else if (code < 200 || code > 299) console.error('FCM arama bildirimi gönderilemedi, kod:', code);
    }).catch(e => console.error('FCM gönderim hatası:', e && e.message)));
    return;
  }
  notify(c.to, { title: from.name + ' arıyor', body: c.video ? 'Görüntülü arama. Açmak için dokunun.' : 'Sesli arama. Açmak için dokunun.', tag: 'call', kind: 'call', call: c.id }, 30);
}
// Aramadaki cihazın bağlantısı uzun süre gelmezse aramayı kapat.
setInterval(() => calls.forEach(c => {
  const dead = cid => { const x = clients.get(cid); return !x || (!x.res && Date.now() - x.gone > 40000); };
  if (dead(c.fromCid) || (c.toCid && dead(c.toCid))) endCall(c, 'lost');
}), 5000).unref();

function ice() {
  if (!TURN_HOST || !TURN_SECRET) return [];
  const username = Math.floor(Date.now() / 1000 + 12 * 3600) + ':' + rnd(8);
  const credential = crypto.createHmac('sha1', TURN_SECRET).update(username).digest('base64');
  return [{ urls: 'stun:' + TURN_HOST + ':3478' },
    { urls: ['turn:' + TURN_HOST + ':3478?transport=udp', 'turn:' + TURN_HOST + ':3478?transport=tcp'], username, credential }];
}

// ---------- HTTP ----------
class Err extends Error { constructor(code, m) { super(m); this.code = code; } }
function readBody(req, max) {
  return new Promise((ok, no) => {
    const parts = []; let n = 0;
    req.on('data', d => { n += d.length; if (n > max) { no(new Err(413, 'Dosya çok büyük')); req.destroy(); } else parts.push(d); });
    req.on('end', () => ok(Buffer.concat(parts)));
    req.on('error', no);
  });
}
function json(res, code, o, h) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, h));
  res.end(JSON.stringify(o));
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };
function file(res, name) {
  fs.readFile(path.join(PUB, name), (e, d) => {
    if (e) return json(res, 404, { error: 'Bulunamadı' });
    if (name==='index.html') d=d.toString('utf8').replaceAll('__ROOT__',ROOT);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(name)], 'Cache-Control': 'no-cache' });
    res.end(d);
  });
}
function sessionKey(req) {
  const m = /(?:^|;\s*)aile=([\w-]+)/.exec(req.headers.cookie || '');
  return m && sha(m[1]);
}
function sessionOf(req) {
  const key = sessionKey(req);
  return key && user(db.sessions[key]);
}
function deviceLabel(req) {
  const agent=req.headers['user-agent']||'';
  const os=['Android','iPhone','iPad','Windows','Macintosh','Linux'].find(x=>agent.includes(x)) || 'Cihaz';
  const browser=['Edg','Firefox','Chrome','Safari'].find(x=>agent.includes(x)) || 'Tarayıcı';
  return os+' · '+browser;
}
function alertTelegram(text) {
  bot.alert(text+'\n'+ORIGIN+'/').catch(()=>console.error('Telegram uyarısı iletilemedi'));
}
function failed(req,account) {
  db.failures.unshift({at:Date.now(),label:deviceLabel(req),account:account ? 'Üye' : 'Yönetici'});
  db.failures.length=Math.min(60,db.failures.length); save();
}
function signIn(req,res,u) {
  const previous=sessionKey(req);
  if (previous && db.sessions[previous]) revoke(previous);
  const t = rnd(32);
  db.sessions[sha(t)] = u.id;
  const label=deviceLabel(req);
  db.devices[sha(t)]={id:rnd(15),label,created:Date.now()};
  save();
  alertTelegram('Yeni oturum açıldı. '+u.name+' • '+label);
  return json(res,200,{ok:1,path:ROOT},{'Set-Cookie':'aile='+t+'; Path='+ROOT+'; HttpOnly; SameSite=Lax; Max-Age=34560000'+(SECURE?'; Secure':'')});
}
const readOf = (uid, other) => (db.read[uid] || {})[other] || 0;
const view = (u, me) => ({
  id: u.id, name: u.name, login:me.admin ? u.login : undefined, color: u.color, avatar: u.avatar, online: online(u.id), seen: u.seen, admin: u.admin,
  ...store.summary(me.id,u.id,readOf(me.id,u.id)), read:readOf(u.id,me.id)
});
const groupView = me => ({...store.summary(me.id,GROUP,readOf(me.id,GROUP)),
  read:Math.min(...db.users.filter(u=>u.id!==me.id).map(u=>readOf(u.id,GROUP)),Number.MAX_SAFE_INTEGER)});
function revoke(key) {
  const uid=db.sessions[key], u=user(uid);
  if (!u) throw new Err(404,'Oturum bulunamadı');
  const device=db.devices[key].id;
  u.subs=u.subs.filter(s=>s.device && s.device!==device);
  delete db.sessions[key]; save();
  for (const [id,c] of clients) if (c.key===key) {
    sendTo(c,'logout',{}); if (c.res) c.res.end(); clients.delete(id);
  }
  family.prune();
  calls.forEach(c=>{if (!clients.has(c.fromCid)||(c.toCid&&!clients.has(c.toCid))) endCall(c,'lost');});
  presence(uid);
}
function dashboard(req) {
  const stat=fs.statfsSync(DATA);
  const devices=Object.entries(db.devices).map(([key,d])=>{
    const live=[...clients.values()].find(c=>c.key===key && c.res);
    return {...d,uid:db.sessions[key],current:sessionKey(req)===key,online:!!live,label:live?.label || d.label};
  }).sort((a,b)=>b.created-a.created);
  const bytes=dir=>fs.existsSync(dir)?fs.readdirSync(dir,{withFileTypes:true}).reduce((n,f)=>{
    try {return n+(f.isFile()?fs.statSync(path.join(dir,f.name)).size:0);}catch{return n;}
  },0):0;
  return {devices,failures:db.failures,backup:backupState,media:bytes(PHOTOS),files:bytes(DATA),backups:bytes(BACKUP),
    free:stat.bavail*stat.bsize,total:stat.blocks*stat.bsize,telegram:bot.paired()};
}
const cleanName = s => {
  const n = String(s || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 30);
  if (!n) throw new Err(400, 'İsim yazın'); return n;
};
function dropSessions(uid,keep) {
  for (const key of Object.keys(db.sessions)) if (key !== keep && db.sessions[key] === uid) delete db.sessions[key];
  save();
  if (user(uid)?.admin) recovery.clear();
  clients.forEach((c, cid) => {
    if (c.uid !== uid || c.key === keep) return;
    sendTo(c,'logout',{}); if (c.res) c.res.end(); clients.delete(cid);
  });
  family.prune();
  calls.forEach(c => {
    if ((c.from === uid || c.to === uid) && (!keep || !clients.has(c.from === uid ? c.fromCid : c.toCid))) endCall(c, 'lost');
  });
}
function savePhoto(buf) {
  if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw new Err(400, 'Fotoğraf okunamadı');
  return saveMedia(buf);
}
function audioType(b) {
  if (b.length < 100) return '';
  if (b.readUInt32BE(0) === 0x1a45dfa3) return 'audio/webm';
  if (b.toString('latin1', 4, 8) === 'ftyp') return 'audio/mp4';
  return b.toString('latin1', 0, 4) === 'OggS' ? 'audio/ogg' : '';
}
// iPhone ses dosyasını parça parça ister (Range).
function sendAudio(req, res, d) {
  const h = { 'Content-Type': audioType(d) || 'application/octet-stream', 'Cache-Control': 'private, no-store', 'Accept-Ranges': 'bytes' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (!m || (!m[1] && !m[2])) { h['Content-Length'] = d.length; res.writeHead(200, h); return res.end(d); }
  const from = m[1] ? +m[1] : Math.max(0, d.length - m[2]), to = m[1] && m[2] ? Math.min(+m[2], d.length - 1) : d.length - 1;
  if (from > to) { res.writeHead(416, { 'Content-Range': 'bytes */' + d.length }); return res.end(); }
  h['Content-Range'] = 'bytes ' + from + '-' + to + '/' + d.length; h['Content-Length'] = to - from + 1;
  res.writeHead(206, h); res.end(d.slice(from, to + 1));
}
function saveMedia(buf) {
  const id = rnd(16);
  fs.writeFileSync(path.join(PHOTOS, id), buf, { mode: 0o600, flush:true, flag:'wx' });
  return id;
}

const bot = auth.telegram(DATA);
const recovery = auth.recovery(bot,ORIGIN);
bot.monitor();
const family = require('./family')({store,clients,Err,emit,emitAll,sendTo,emitMessage,user,state:()=>db,
  busy,notify,online,addMessage,deliver,alert:alertTelegram,photos:PHOTOS,saveMedia});
backup();
setInterval(backup,3600000).unref();
const attempts = new Map(); let checking = 0;
async function checkPassword(u, password) {
  const now = Date.now(), record = u?.password;
  const key=u?.id||'unknown';
  const recent=(attempts.get(key)||[]).filter(t=>now-t<300000);
  if (checking >= 2 || recent.length >= 8) throw new Err(429,'Çok fazla deneme oldu. Birkaç dakika sonra yeniden deneyin.');
  attempts.set(key,[...recent,now]); checking++;
  try {
    if (!record || !(await auth.verify(password,record)) || u !== user(u.id) || record !== u.password) return false;
    attempts.delete(key);
    return true;
  } finally { checking--; }
}
function changePassword(a, hash, keep) {
  a.password = hash;
  delete a.invite;
  a.subs = [];
  dropSessions(a.id,keep);
  attempts.delete(a.id);
}
function validateNew(password) {
  if (!auth.valid(password)) throw new Err(400,'Şifre 8 ile 128 karakter arasında olmalı.');
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname, q = url.searchParams;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), display-capture=(self)');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  if (SECURE) res.setHeader('Strict-Transport-Security', 'max-age=31536000');

  if (req.method==='GET' && p==='/health') return json(res,200,{ok:1});
  if (req.method === 'GET' && !p.startsWith('/api/')) {
    if (p === '/' || /^\/d\/[\w-]+$/.test(p)) return file(res, 'index.html');
    if (p === '/manifest.json') {
      return json(res, 200, {
        id: ROOT, name: 'Ailemiz', short_name: 'Ailemiz', lang: 'tr', display: 'standalone', scope: ROOT, start_url: ROOT,
        background_color: '#FFF6E9', theme_color: '#FFF6E9',
        icons: [192, 512].map(s => ({ src: ROOT+'icon-' + s + '.png', sizes: s + 'x' + s, type: 'image/png', purpose: 'any' }))
      });
    }
    if (/^\/[\w-]+\.(js|css|png)$/.test(p)) return file(res, p.slice(1));
    return json(res, 404, { error: 'Bulunamadı' });
  }
  if (req.method === 'POST' && req.headers['x-aile'] !== '1') throw new Err(403, 'Geçersiz istek');
  if (p === '/api/login' && req.method === 'POST') {
    const b = JSON.parse((await readBody(req, 1000)).toString() || '{}');
    if (typeof b.invite !== 'string' || !b.invite) throw new Err(401,'Davet bağlantısı gerekli');
    const h = sha(b.invite);
    const u = db.users.find(x => x.invite && !x.password && sha(x.invite) === h);
    if (!u) { if(Date.now()-(db.failures[0]?.at||0)>1000)failed(req,true); throw new Err(401, 'Bu davet bağlantısı artık geçerli değil'); }
    const cur = sessionOf(req);
    if (cur && cur.id === u.id) return json(res, 200, { ok: 1 });
    return signIn(req,res,u);
  }

  if (req.method === 'POST' && p.startsWith('/api/password/')) {
    const b = JSON.parse((await readBody(req,2048)).toString() || '{}') || {};
    const a = db.users.find(u => u.admin);
    if (p === '/api/password/login') {
      const account=String(b.account||'').trim().toLowerCase();
      const target=account ? db.users.find(u=>!u.admin && u.login===account) : a;
      if (!(await checkPassword(target,b.password))) { failed(req,account); throw new Err(401,'Kullanıcı veya şifre hatalı.'); }
      return signIn(req,res,target);
    }
    if (p === '/api/password/forgot') {
      if (!a?.password || !bot.paired()) throw new Err(503,'Telegram henüz eşleştirilmedi. Önce özel bağlantıdan botu başlatın.');
      let sent;
      try { sent = await recovery.send(); }
      catch { throw new Err(503,'Telegram mesajı gönderilemedi. Bot bağlantısını kontrol edin.'); }
      if (!sent) throw new Err(429,'Kısa süre önce bağlantı istendi. Telegram sohbetini kontrol edin.');
      return json(res,200,{ok:1});
    }
    if (p === '/api/password/reset') {
      const invalid = () => new Err(400,'Bağlantı geçersiz veya süresi dolmuş. Yeni bağlantı isteyin.');
      if (!a?.password || !recovery.accepts(b.token)) throw invalid();
      validateNew(b.password);
      const record = await auth.hash(b.password);
      if (a !== user(a.id) || !recovery.accepts(b.token)) throw invalid();
      changePassword(a, record, null);
      return json(res,200,{ok:1});
    }
    throw new Err(404,'Bulunamadı');
  }

  if (p === '/api/pushaction' && req.method === 'POST') {
    const b = JSON.parse((await readBody(req, 2048)).toString() || '{}') || {};
    const c = calls.get(String(b.call || ''));
    if (c && b.token) {
      const owner = user(c.to);
      if (owner && owner.fcm && owner.fcm.includes(b.token) && c.state === 'ringing') endCall(c, 'declined');
    }
    return json(res, 200, { ok: 1 });
  }

  // Oturumsuz: profil resmini native bildirim/arama ekranı çekebilsin (yalnızca mevcut bir
  // kullanıcının avatar id'si; id'ler rastgele ve tahmin edilemez).
  if (p.startsWith('/api/pub-avatar/') && req.method === 'GET') {
    const id = p.slice(16);
    if (!/^[\w-]+$/.test(id) || !db.users.some(u => u.avatar === id)) throw new Err(404, 'Bulunamadı');
    return fs.readFile(path.join(PHOTOS, id), (e, d) => {
      if (e) return json(res, 404, { error: 'Bulunamadı' });
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' }); res.end(d);
    });
  }

  const me = sessionOf(req);
  if (!me) throw new Err(401, 'Oturum yok');
  const target = id => {
    const t = id === GROUP ? { id: GROUP } : user(id);
    if (!t || t.id === me.id) throw new Err(404, 'Kişi bulunamadı');
    return t;
  };

  if (req.method === 'GET') {
    if (p==='/api/admin/dashboard') {
      if (!me.admin) throw new Err(403,'Yetkiniz yok');
      return json(res,200,dashboard(req));
    }
    if (p.startsWith('/api/family/')) return json(res,200,family.get(p.slice(12),q,me));
    if (p.startsWith('/api/attachment/')) return family.attach(req,res,me,p.slice(16));
    if (p === '/api/me') return json(res, 200, { me: { id: me.id, name: me.name, admin: me.admin, passwordSet: me.admin ? !!me.password : undefined, telegramReady: me.admin ? bot.paired() : undefined, color: me.color, avatar: me.avatar }, vapid: db.vapid.publicKey, people: db.users.filter(u => u.id !== me.id).map(u => view(u, me)), group: groupView(me), gone: db.gone || {}, backup: me.admin ? backupState : undefined });
    if (p === '/api/ice') return json(res, 200, ice());
    if (p === '/api/messages') {
      const id = q.get('with');
      const before = q.has('before') ? Number(q.get('before')) : Number.MAX_SAFE_INTEGER;
      const after = q.has('after') ? Number(q.get('after')) : null;
      if (!/^[\w-]+$/.test(id || '') || !Number.isSafeInteger(before) ||
          (after !== null && (!Number.isSafeInteger(after) || after < 0))) throw new Err(400,'Geçersiz mesaj aralığı');
      return json(res,200,store.list(me.id,id,before,after).map(family.expand));
    }
    const sees = m => m && (m.from === me.id || m.to === me.id || m.to === GROUP);
    if (p === '/api/admin/backup') throw new Err(me.admin ? 405 : 403,'Parolalı yedek için uygulamayı yenileyin');
    if (p.startsWith('/api/voice/')) {
      const id = p.slice(11);
      if (!/^[\w-]+$/.test(id) || !sees(store.media(id,'voice'))) throw new Err(404, 'Bulunamadı');
      return fs.readFile(path.join(PHOTOS, id), (e, d) => e ? json(res, 404, { error: 'Bulunamadı' }) : sendAudio(req, res, d));
    }
    if (p.startsWith('/api/photo/')) {
      const id = p.slice(11);
      const ok = /^[\w-]+$/.test(id) && (db.users.some(u => u.avatar === id) || sees(store.media(id,'photo')));
      if (!ok) throw new Err(404, 'Bulunamadı');
      return fs.readFile(path.join(PHOTOS, id), (e, d) => {
        if (e) return json(res, 404, { error: 'Bulunamadı' });
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' }); res.end(d);
      });
    }
    if (p === '/api/events') {
      const cid = q.get('cid') || '';
      if (!/^[\w-]{16,40}$/.test(cid)) throw new Err(400, 'Geçersiz');
      let c = clients.get(cid);
      if (c && (c.uid !== me.id || c.key !== sessionKey(req))) throw new Err(403, 'Geçersiz');
      const fresh = !c;
      if (!c) { c = { uid: me.id, key: sessionKey(req), res: null, buf: [], seq: 0, visible: true, gone: 0 }; clients.set(cid, c); }
      if (c.res) c.res.end();
      c.label=deviceLabel(req);
      c.res = res; c.visible = q.get('v') !== '0';
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      res.write('retry: 1500\n\n');
      // Kopmada kaçan olayları tekrar gönder.
      const last = fresh ? 0 : +(q.get('last') || 0);
      c.buf.filter(e => e.id > last).forEach(e => res.write('id: ' + e.id + '\ndata: ' + e.s + '\n\n'));
      if (fresh || (c.buf.length && last < c.buf[0].id - 1)) {
        sendTo(c, 'fresh', {});
        calls.forEach(k => { if (k.to === me.id && k.state === 'ringing') sendTo(c, 'ring', pub(k)); });
      }
      presence(me.id);
      res.on('close', () => { if (c.res === res) { c.res = null; c.gone = Date.now(); presence(me.id); } });
      return;
    }
    throw new Err(404, 'Bulunamadı');
  }
  if (req.method !== 'POST') throw new Err(405, 'Geçersiz');

  async function authenticatedBody(max) {
    const body = await readBody(req,max);
    if (sessionOf(req) !== me) throw new Err(401,'Oturum kapandı');
    return body;
  }
  if (p === '/api/attachment') {
    const buf=await authenticatedBody(50*1024*1024);
    return json(res,200,family.upload(me,target(q.get('to')),buf,q));
  }
  if (p === '/api/photo') {
    const buf = await authenticatedBody(6e6), to = target(q.get('to'));
    const meta=family.quote(Number(q.get('reply')),me.id,to.id), id = savePhoto(buf);
    return json(res, 200, deliver(me, to, 'photo', id, 'Fotoğraf gönderdi',meta));
  }
  if (p === '/api/voice') {
    const buf = await authenticatedBody(4e6), to = target(q.get('to'));
    if (!audioType(buf)) throw new Err(400, 'Ses kaydı okunamadı');
    const meta=family.quote(Number(q.get('reply')),me.id,to.id);
    const sec = Math.min(600, Math.max(1, Math.round(+q.get('sec')) || 1));
    return json(res, 200, deliver(me, to, 'voice', saveMedia(buf), 'Sesli mesaj gönderdi', { sec,...meta }));
  }
  if (p === '/api/avatar') {
    const id = q.get('id') || me.id;
    if (id !== me.id && !me.admin) throw new Err(403, 'Yetkiniz yok');
    const buf = await authenticatedBody(2e6);
    const u = user(id); if (!u) throw new Err(404, 'Kişi bulunamadı');
    const old = u.avatar;
    u.avatar = savePhoto(buf);
    try { save(); } catch (e) { dropMedia(u.avatar); throw e; }
    if (old) dropMedia(old);
    emitAll('people', {});
    return json(res, 200, { ok: 1 });
  }

  const b = JSON.parse((await authenticatedBody(200000)).toString() || '{}');
  if (!b || typeof b!=='object' || Array.isArray(b)) throw new Err(400,'Geçersiz istek');
  if (p.startsWith('/api/family/')) return json(res,200,family.post(p.slice(12),me,b,sessionKey(req)));
  if (p === '/api/visible') {
    const c = clients.get(b.cid);
    if (c && c.uid === me.id) { c.visible = !!b.visible; presence(me.id); }
    return json(res, 200, { ok: 1 });
  }
  if (p === '/api/message') {
    const to = target(b.to);
    const text = String(b.text || '').trim().slice(0, 4000); if (!text) throw new Err(400, 'Mesaj boş');
    return json(res, 200, deliver(me, to, 'text', text, text.slice(0, 120),family.quote(b.reply,me.id,to.id)));
  }
  if (p === '/api/delete') {
    const m = store.get(b.id);
    if (!m || m.from !== me.id || !['text', 'photo', 'voice','video','file'].includes(m.kind)) throw new Err(404, 'Bu mesaj silinemiyor');
    deleteMessage(m);
    return json(res, 200, { ok: 1 });
  }
  if (p === '/api/read') {
    const id = +b.id;
    const m = store.get(id);
    if (!m || !(b.with === GROUP ? m.to === GROUP : (m.from === me.id && m.to === b.with) || (m.to === me.id && m.from === b.with))) throw new Err(400, 'Geçersiz');
    const r = db.read[me.id] = db.read[me.id] || {};
    if (id > (r[b.with] || 0)) { r[b.with] = id; save(); if (b.with===GROUP) emitAll('group-read',{}); else emit(b.with, 'read', { by: me.id, id }); emit(me.id, 'read-self', { with: b.with, id }); }
    return json(res, 200, { ok: 1 });
  }
  if (p === '/api/callme') {
    if (me._callme && Date.now() - me._callme < 30000) throw new Err(429, 'Az önce haber verdiniz, birazdan ararlar');
    Object.defineProperty(me, '_callme', { value: Date.now(), writable: true, configurable: true, enumerable: false });
    db.users.filter(u => u.id !== me.id).forEach(u => {
      addMessage(me.id, u.id, 'callme', '');
      if (!online(u.id)) notify(u.id, { title: me.name, body: 'Beni arar mısınız?', tag: 'm' + me.id }, 3600);
    });
    return json(res, 200, { ok: 1 });
  }
  if (p === '/api/subscribe') {
    const s = b.sub; if (!push.validSub(s)) throw new Err(400, 'Bildirim adresi geçersiz');
    db.users.forEach(u => { u.subs = u.subs.filter(x => x.endpoint !== s.endpoint); });
    me.subs.push({ device:db.devices[sessionKey(req)].id, endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } });
    me.subs = me.subs.slice(-6); save();
    return json(res, 200, { ok: 1 });
  }

  if (p === '/api/fcm') {
    const t = String(b.token || '');
    if (!t || t.length > 4096) throw new Err(400, 'Geçersiz');
    db.users.forEach(u => { if (u.fcm) u.fcm = u.fcm.filter(x => x !== t); });
    me.fcm = (me.fcm || []).filter(x => x !== t); me.fcm.push(t); me.fcm = me.fcm.slice(-6);
    save();
    return json(res, 200, { ok: 1 });
  }

  if (p === '/api/call') {
    const to = user(b.to), mine = clients.get(b.cid);
    if (!to || to.id === me.id) throw new Err(404, 'Kişi bulunamadı');
    if (!mine || mine.uid !== me.id || mine.key!==sessionKey(req)) throw new Err(409, 'Bağlantı yok, tekrar deneyin');
    if (busy(me.id)) throw new Err(409, 'Zaten bir aramadasınız');
    if (busy(to.id)) throw new Err(409, to.name + ' şu an başka bir aramada');
    const c = { id: rnd(9), from: me.id, to: to.id, video: !!b.video, fromCid: b.cid, toCid: null, state: 'ringing', timers: [], start: 0 };
    calls.set(c.id, c);
    emit(to.id, 'ring', pub(c));
    if (!online(to.id)) ringPush(c);
    [8000, 18000, 30000].forEach(t => c.timers.push(setTimeout(() => ringPush(c), t)));
    c.timers.push(setTimeout(() => endCall(c, 'noanswer'), RING_MS));
    return json(res, 200, pub(c));
  }
  const cm = /^\/api\/call\/([\w-]+)\/(accept|signal|end)$/.exec(p);
  if (cm) {
    const c = calls.get(cm[1]);
    if (!c || (c.from !== me.id && c.to !== me.id)) throw new Err(404, 'Arama sona ermiş');
    if (clients.get(b.cid)?.key!==sessionKey(req)) throw new Err(409,'Arama başka bir cihazda');
    if (cm[2] === 'end') {
      const current = me.id === c.from ? c.fromCid : c.toCid;
      if (current ? b.cid !== current : clients.get(b.cid)?.uid !== me.id) throw new Err(409,'Arama başka bir cihazda');
      endCall(c, c.state === 'ringing' ? (me.id === c.to ? 'declined' : 'cancelled') : 'hangup');
    } else if (cm[2] === 'accept') {
      const cl = clients.get(b.cid);
      if (me.id !== c.to || c.state !== 'ringing' || !cl || cl.uid !== me.id) throw new Err(409, 'Arama açılamadı');
      c.state = 'active'; c.toCid = b.cid; c.start = Date.now(); c.timers.forEach(clearTimeout);
      emit(c.to, 'ring-stop', { id: c.id }, b.cid);
      const f = clients.get(c.fromCid); if (f) sendTo(f, 'accepted', { id: c.id });
    } else {
      const other = b.cid === c.fromCid && me.id === c.from ? c.toCid : b.cid === c.toCid && me.id === c.to ? c.fromCid : null;
      const t = other && clients.get(other);
      if (t) sendTo(t, 'signal', { id: c.id, signal: b.signal });
    }
    return json(res, 200, { ok: 1 });
  }

  if (p==='/api/admin/logout' || p==='/api/logout') {
    revoke(sessionKey(req));
    return json(res,200,{ok:1},{'Set-Cookie':'aile=; Path='+ROOT+'; Max-Age=0; HttpOnly; SameSite=Lax'+(SECURE ? '; Secure':'')});
  }
  if (p.startsWith('/api/admin/')) {
    if (!me.admin) throw new Err(403, 'Yetkiniz yok');
    const act = p.slice(11);
    if (act==='revoke') {
      const key=Object.keys(db.devices).find(k=>db.devices[k].id===b.device);
      if (!key || key===sessionKey(req)) throw new Err(400,'Farklı bir cihaz seçin');
      revoke(key); return json(res,200,{ok:1});
    }
    if (act === 'backup') return sendBackup(res,b.password);
    if (act === 'password') {
      const old = me.password;
      if (old && !(await checkPassword(me,b.current))) throw new Err(400,'Mevcut şifre yanlış.');
      validateNew(b.password);
      const record = await auth.hash(b.password);
      if (old !== me.password || sessionOf(req) !== me) throw new Err(401,'Oturum değişti.');
      changePassword(me,record,sessionKey(req));
      return json(res,200,{ok:1});
    }
    if (act === 'add') {
      if (db.users.length >= 30) throw new Err(400, 'En fazla 30 kişi eklenebilir');
      const u = addUser(cleanName(b.name), false);
      db.read[u.id] = { [GROUP]: store.max() }; save(); // grubun eski mesajları okunmamış sayılmasın
      alertTelegram('Aileye yeni bir üye eklendi. '+u.name);
      emitAll('people', {});
      return json(res, 200, { id: u.id, link: linkOf(u) });
    }
    const u = user(b.id); if (!u) throw new Err(404, 'Kişi bulunamadı');
    if (act==='member-password') {
      if (u.admin) throw new Err(400,'Yönetici kendi şifresini değiştirir');
      const login=String(b.login||'').trim().toLowerCase();
      if (!/^[a-z0-9_.-]{3,32}$/.test(login)) throw new Err(400,'Kullanıcı adı 3–32 karakter olmalı. İngilizce harf ve rakam kullanın.');
      validateNew(b.password);
      const hash=await auth.hash(b.password);
      if (sessionOf(req)!==me || user(u.id)!==u) throw new Err(401,'Oturum değişti');
      if (db.users.some(x=>x!==u && x.login===login)) throw new Err(409,'Bu kullanıcı adı alındı');
      u.login=login; changePassword(u,hash,null); emitAll('people',{});
      return json(res,200,{ok:1});
    }
    if (act === 'link') {
      if (u.password) throw new Err(400,'Bu hesap şifreyle açılır.');
      return json(res,200,{link:linkOf(u)});
    }
    if (act === 'rename') { u.name = cleanName(b.name); save(); emitAll('people', {}); return json(res, 200, { ok: 1 }); }
    if (act === 'renew') {
      if (!u.admin && u.password) {
        if (!b.restoreInvite) throw new Err(409,'Bu hesap şifreyle açılır');
        delete u.password; delete u.login;
      }
      if (!u.password) u.invite = rnd(24);
      u.subs = [];
      dropSessions(u.id, u.id === me.id ? sessionKey(req) : null);
      emitAll('people',{}); return json(res,200,{link:linkOf(u)});
    }
    if (act === 'remove') {
      if (u.id === me.id) throw new Err(400, 'Kendinizi silemezsiniz');
      db.users = db.users.filter(x => x.id !== u.id);
      db.gone = Object.assign({}, db.gone, { [u.id]: u.name }); dropSessions(u.id); if (u.avatar) dropMedia(u.avatar); emitAll('people', {});
      return json(res, 200, { ok: 1 });
    }
  }
  throw new Err(404, 'Bulunamadı');
}

const serve = (req, res) => {
  handle(req, res).catch(e => {
    if (!e.code || typeof e.code !== 'number') { if (!(e instanceof SyntaxError)) console.error(e); e = new Err(e instanceof SyntaxError ? 400 : 500, 'Bir sorun oldu'); }
    if (!res.headersSent) json(res, e.code, { error: e.message }); else res.end();
  });
};
http.createServer(serve).listen(PORT, '127.0.0.1', () => console.log('Ailemiz çalışıyor: http://localhost:' + PORT));
// Yalnızca yerel.sh kullanır: ev ağındaki telefonlar için HTTPS girişi (mikrofon ve kamera HTTPS ister).
if (process.env.LAN_IP) {
  const secure = require('https').createServer({ key: fs.readFileSync(process.env.TLS_KEY), cert: fs.readFileSync(process.env.TLS_CERT) }, serve);
  // Adres "https://" olmadan açılırsa doğru adrese yönlendir.
  const plain = http.createServer((req, res) => { res.writeHead(302, { Location: ORIGIN + req.url, Connection: 'close' }); res.end(); });
  const seen = new Set(), log = (ip, what) => { const k = ip + what; if (!seen.has(k)) { seen.add(k); console.log(new Date().toLocaleTimeString('tr-TR'), ip, what); } };
  secure.on('tlsClientError', (e, s) => log(s.remoteAddress || '?', 'sertifika uyarısında kaldı: ' + e.code));
  secure.on('secureConnection', s => log(s.remoteAddress, 'güvenli bağlandı'));
  require('net').createServer(s => {
    log(s.remoteAddress, 'ulaştı');
    s.on('error', () => {}); s.setTimeout(15000, () => s.destroy());
    s.once('readable', () => {
      const d = s.read(); if (!d) return s.destroy();
      s.setTimeout(0); s.removeAllListeners('timeout'); s.unshift(d);
      (d[0] === 0x16 ? secure : plain).emit('connection', s);
    });
  }).listen(+process.env.LAN_PORT, process.env.LAN_IP, () => console.log('Ev ağındaki telefonlar için: ' + ORIGIN));
}
