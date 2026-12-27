'use strict';
// AILE1 + 16 bayt tuz + 12 bayt IV + şifreli tar.gz + 16 bayt doğrulama etiketi.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);
const magic = Buffer.from('AILE1');
const derive = (password, salt) => scrypt(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 67108864 });
const writeOptions = { mode: 0o600, flag: 'wx', flush: true };

function dailyKey(file) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), writeOptions);
  const key = fs.readFileSync(file,'utf8').trim();
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Günlük yedek anahtarı geçersiz');
  return key;
}
function clean(db) {
  return {
    users: db.users.map(({ id, name, admin, color, avatar }) => ({ id, name, admin, color, avatar })),
    gone: db.gone || {}, read: db.read || {}, sessions: {}
  };
}
function references(db, sqlite) {
  const ids = new Set(db.users.map(u => u.avatar).filter(Boolean));
  for (const row of sqlite.prepare("SELECT body FROM messages WHERE kind IN ('photo','voice','video','file')").iterate()) ids.add(row.body);
  for (const id of ids) if (!/^[\w-]{22}$/.test(id)) throw new Error('Geçersiz medya adı');
  return ids;
}
// Aynı işlem içinde tutarlı bir anlık görüntü al. Bağlantılar, silme sırasında dosyayı korur.
function stage(dir, db, store) {
  fs.mkdirSync(path.join(dir, 'photos'), { mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify(clean(db)), writeOptions);
  fs.copyFileSync(store.file, path.join(dir,'messages.sqlite'), fs.constants.COPYFILE_FICLONE);
  for (const id of references(db,store.db)) {
    fs.linkSync(path.join(path.dirname(store.file),'photos',id),path.join(dir,'photos',id));
  }
}
async function archive(db, store, output, password) {
  const dir = fs.mkdtempSync(path.join(path.dirname(store.file), '.yedek-'));
  const temp = output + '.' + crypto.randomUUID() + '.tmp';
  try {
    stage(dir,db,store);
    const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
    const header = Buffer.concat([magic,salt,iv]);
    const cipher = crypto.createCipheriv('aes-256-gcm', await derive(password,salt), iv);
    cipher.setAAD(header);
    fs.writeFileSync(temp,header,writeOptions);
    const tar = spawn('tar',['-czf','-','-C',dir,'db.json','messages.sqlite','photos'], { stdio:['ignore','pipe','inherit'] });
    const exit = new Promise((resolve,reject) => {
      tar.on('error',reject);
      tar.on('close',code => code === 0 ? resolve() : reject(new Error('Arşivleme başarısız')));
    });
    await Promise.all([exit,pipeline(tar.stdout,cipher,fs.createWriteStream(temp,{flags:'a'}))]);
    fs.appendFileSync(temp,cipher.getAuthTag(), { flush:true });
    fs.renameSync(temp,output);
  } finally {
    fs.rmSync(temp,{force:true});
    fs.rmSync(dir,{recursive:true,force:true});
  }
}

async function restore(input, dest, password) {
  if (fs.existsSync(dest)) throw new Error('Hedef zaten var. Yeni bir klasör seçin.');
  const tmp = fs.mkdtempSync(path.join(path.dirname(dest),'.geri-'));
  const file = path.join(tmp,'verified.tar.gz'), data = path.join(tmp,'data');
  try {
    const n = fs.statSync(input).size;
    const head = Buffer.alloc(33), tag = Buffer.alloc(16);
    const fd = fs.openSync(input,'r');
    try {
      if (n < 50 || fs.readSync(fd,head,0,33,0)!==33 || !head.subarray(0,5).equals(magic)) throw new Error('Yedek biçimi geçersiz');
      fs.readSync(fd,tag,0,16,n-16);
    } finally { fs.closeSync(fd); }
    const key = await derive(password,head.subarray(5,21));
    const decipher = crypto.createDecipheriv('aes-256-gcm',key,head.subarray(21));
    decipher.setAAD(head); decipher.setAuthTag(tag);
    await pipeline(fs.createReadStream(input,{start:33,end:n-17}),decipher,fs.createWriteStream(file,writeOptions));
    const list = execFileSync('tar',['-tzvf',file],{ encoding:'utf8', maxBuffer:64*1024*1024 }).trim().split('\n');
    for (const line of list) {
      const name = line.split(/\s+/).at(-1);
      if (line[0]==='d' && name==='photos/') continue;
      if (line[0]!=='-' || !/^(db\.json|messages\.sqlite|photos\/[\w-]{22})$/.test(name)) throw new Error('Beklenmeyen arşiv içeriği');
    }
    fs.mkdirSync(data,{mode:0o700});
    execFileSync('tar',['-xzf',file,'--no-same-owner','--no-same-permissions','-C',data]);
    const dbFile = path.join(data,'db.json');
    const db = clean(JSON.parse(fs.readFileSync(dbFile,'utf8')));
    const sqlite = new (require('node:sqlite').DatabaseSync)(path.join(data,'messages.sqlite'),{readOnly:true});
    try {
      if (sqlite.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('Mesaj veritabanı hasarlı');
      for (const id of references(db,sqlite)) if (!fs.statSync(path.join(data,'photos',id)).size) throw new Error('Eksik medya');
    } finally { sqlite.close(); }
    for (const u of db.users) Object.assign(u,{ invite:crypto.randomBytes(24).toString('base64url'), subs:[], seen:0 });
    fs.writeFileSync(dbFile,JSON.stringify(db),{mode:0o600,flush:true});
    fs.renameSync(data,dest);
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
}
module.exports = { archive, restore, dailyKey };
if (require.main === module) {
  process.umask(0o077);
  (async () => {
    const [input,dest,keyfile] = process.argv.slice(2);
    if (!input || !dest) throw new Error('node yedek.js ARŞİV YENİ_KLASÖR [ANAHTAR_DOSYASI]');
    if (!keyfile && process.stdin.isTTY) throw new Error('Parolayı standart girdiden iletin. OKU.txt dosyasına bakın.');
    const password = keyfile ? fs.readFileSync(keyfile,'utf8').trim() : fs.readFileSync(0,'utf8').replace(/\r?\n$/,'');
    if (!password) throw new Error('Parola eksik');
    await restore(input,path.resolve(dest),password);
    console.log('Yedek doğrulandı ve açıldı. Yeni davetler için yönetici bağlantısını alın.');
  })().catch(e => { console.error('Yedek açılamadı:',e.message); process.exitCode=1; });
}
