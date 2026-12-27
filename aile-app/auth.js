'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const scrypt = require('node:util').promisify(crypto.scrypt);
const params = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const random = () => crypto.randomBytes(32).toString('base64url');
const digest = s => crypto.createHash('sha256').update(s).digest('hex');
const valid = s => typeof s === 'string' && s.trim().length >= 8 && s.length <= 128;
async function hash(password) {
  if (!valid(password)) throw new Error('Şifre 8 ile 128 karakter arasında olmalı.');
  const salt = crypto.randomBytes(16).toString('base64url');
  const value = await scrypt(password, salt, 32, params);
  return { scheme:'scrypt-v1', salt, value:value.toString('base64url') };
}
async function verify(password, saved) {
  if (!valid(password) || saved?.scheme !== 'scrypt-v1') return false;
  const value = await scrypt(password,saved.salt,32,params);
  return crypto.timingSafeEqual(value, Buffer.from(saved.value,'base64url'));
}

// Bot yalnızca özel eşleştirme bağlantısıyla belirlenen sohbete yazabilir.
function telegram(data, request = globalThis.fetch) {
  const tokenFile = path.join(data,'telegram.token');
  const config = path.join(data,'telegram.json');
  const read = () => fs.existsSync(config) ? JSON.parse(fs.readFileSync(config,'utf8')) : {};
  function write(value) {
    fs.writeFileSync(config+'.new', JSON.stringify(value), {mode:0o600, flush:true});
    fs.renameSync(config+'.new',config);
  }
  async function api(method, body={}, token=fs.readFileSync(tokenFile,'utf8').trim()) {
    if (!/^\d+:[\w-]+$/.test(token)) throw new Error('Bot anahtarı okunamadı');
    const r = await request('https://api.telegram.org/bot'+token+'/'+method, {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(10000),
      headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)
    });
    const result = await r.json();
    if (!r.ok || !result.ok) throw new Error('Telegram isteği tamamlanamadı');
    return result.result;
  }
  async function begin(challenge = random()) {
    if (read().chat) throw new Error('Telegram zaten bağlı');
    if (!/^[\w-]{24,64}$/.test(challenge)) throw new Error('Bağlantı geçersiz');
    const me = await api('getMe');
    if (!me.is_bot || !/^[\w]+$/.test(me.username)) throw new Error('Bot doğrulanamadı');
    if ((await api('getWebhookInfo')).url) throw new Error('Bot başka bir servise bağlı');
    write({ bot:me.id, pending:digest(challenge), expires:Date.now()+86400000 });
    return 'https://t.me/'+me.username+'?start='+challenge;
  }
  const waiting = c => c.pending && !c.chat && c.expires > Date.now();
  const paired = () => {
    const c = read();
    return Number.isSafeInteger(c.chat) && c.chat > 0 && fs.existsSync(tokenFile) &&
      fs.readFileSync(tokenFile,'utf8').startsWith(c.bot+':');
  };
  async function check() {
    const c = read();
    if (!waiting(c)) return paired();
    const batch = await api('getUpdates',{ timeout:0, limit:100, ...(c.offset ? { offset:c.offset } : {}) });
    if (read().pending !== c.pending) return paired();
    for (const update of batch) {
      const m = update.message;
      if (!m || m.chat?.type !== 'private' || m.from?.is_bot || m.from?.id !== m.chat.id ||
          !Number.isSafeInteger(m.chat.id) || m.chat.id <= 0 || !m.text?.startsWith('/start ')) continue;
      if (digest(m.text.slice(7).trim()) !== c.pending || !waiting(c)) continue;
      write({bot:c.bot,chat:m.chat.id});
      return true;
    }
    if (batch.length) write({...c,offset:batch.at(-1).update_id+1});
    return false;
  }
  async function monitor() {
    try {
      if (!waiting(read()) || await check()) return;
    } catch { console.error('Telegram eşleştirmesi kontrol edilemedi.'); }
    setTimeout(monitor,15000).unref();
  }
  async function reset(link) {
    if (!paired()) throw new Error('Telegram bağlı değil');
    const dest = read().chat;
    const message = await api('sendMessage',{
      chat_id:dest, protect_content:true, link_preview_options:{is_disabled:true},
      text:'Ailemiz • Baba hesabı\n\nŞifrenizi yenilemek için bu bağlantıyı 10 dakika içinde bir kez açın.\n'+link+
           '\n\nBu isteği siz yapmadıysanız bağlantıyı açmayın. Şifreniz değişmedi.'
    });
    if (message?.chat?.id !== dest) throw new Error('Teslim doğrulanamadı');
  }
  async function setToken(value) {
    const token = value.trim();
    const me = await api('getMe',{},token);
    const c = read();
    if (!me.is_bot || (c.bot && c.bot !== me.id)) throw new Error('Bot doğrulanamadı');
    fs.writeFileSync(tokenFile+'.new', token+'\n', {mode:0o600,flush:true});
    fs.renameSync(tokenFile+'.new',tokenFile);
  }
  async function alert(text) {
    if (!paired()) return false;
    const chat_id=read().chat;
    const r=await api('sendMessage',{chat_id, text:'Ailemiz • '+text,protect_content:true,link_preview_options:{is_disabled:true}});
    return r?.chat?.id === chat_id;
  }
  return {begin,paired,check,monitor,reset,setToken,alert};
}

function recovery(bot,origin) {
  let sent = 0, generation = 0;
  const links = new Map();
  function clear() { links.clear(); generation++; sent = 0; }
  async function send() {
    if (Date.now() - sent < 90000) return false;
    sent = Date.now();
    const issued = generation, token = random();
    try {
      await bot.reset(origin+'/#sifre='+token);
    } catch (e) { if (generation === issued) sent = Date.now()-75000; throw e; }
    if (generation !== issued) return false;
    for (const [key,exp] of links) if (exp <= Date.now()) links.delete(key);
    links.set(digest(token), Date.now()+600000);
    return true;
  }
  function accepts(token) {
    return typeof token === 'string' && /^[\w-]{43}$/.test(token) && links.get(digest(token)) > Date.now();
  }
  return {send,accepts,clear};
}
module.exports = {hash,verify,valid,telegram,recovery};
if (require.main === module) {
  process.umask(0o077);
  const bot = telegram(process.env.DATA_DIR || path.join(__dirname,'data'));
  (async () => {
    if (process.argv[2] === 'anahtar' && !process.stdin.isTTY) {
      await bot.setToken(fs.readFileSync(0,'utf8')); console.log('Telegram bot anahtarı doğrulandı ve kaydedildi.');
    }
    else if (process.argv[2] === 'eslestir') console.log(await bot.begin());
    else if (process.argv[2] === 'kontrol') console.log(bot.paired() ? 'Bağlı' : 'Eşleştirme bekleniyor');
    else throw Error('node auth.js eslestir | kontrol');
  })().catch(()=>{ console.error('Telegram ayarı tamamlanamadı. Bot anahtarını ve mevcut bağlantıyı kontrol edin.'); process.exitCode=1; });
}
