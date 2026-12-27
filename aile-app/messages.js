'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const group = 'aile';
const thread = (a, b) => b === group ? group : [a, b].sort().join(':');
const sql = `CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, thread TEXT NOT NULL,
  sender TEXT NOT NULL, recipient TEXT NOT NULL, kind TEXT NOT NULL,
  body TEXT NOT NULL, at INTEGER NOT NULL, sec INTEGER
);
CREATE INDEX by_thread ON messages(thread, id);
CREATE INDEX by_media ON messages(body,kind) WHERE kind IN ('photo','voice');
PRAGMA user_version=1;`;
const fields = 'id, sender AS "from", recipient AS "to", kind, body, at, sec, extra';
function message(row) {
  if (row) {
    const extra = row.extra;
    delete row.extra;
    if (extra) Object.assign(row,JSON.parse(extra));
  }
  if (row && row.sec == null) delete row.sec;
  return row;
}

// İlk aktarım tek işlemde yapılır. Eski dosya hiçbir zaman değiştirilmez.
function migrate(db, legacy) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(sql);
    if (fs.existsSync(legacy)) {
      const insert = db.prepare('INSERT INTO messages VALUES (?,?,?,?,?,?,?,?)');
      let line = 0, tail = Buffer.alloc(0);
      function ingest(bytes, last) {
        line++;
        if (!bytes.length) return;
        let m;
        try { m = JSON.parse(bytes.toString('utf8')); }
        catch {
          if (!last) throw new Error('Mesaj günlüğü bozuk, aktarım geri alındı. Satır ' + line);
          fs.writeFileSync(legacy + '.yarim', bytes, { mode: 0o600, flush: true });
          console.warn('Yarım kalan son kayıt korundu. Satır ' + line);
          return;
        }
        if (!Number.isSafeInteger(m.id) || m.id <= 0 || typeof m.from !== 'string' ||
            typeof m.to !== 'string' || typeof m.body !== 'string') throw new Error('Geçersiz mesaj satırı ' + line);
        insert.run(m.id, thread(m.from, m.to), m.from, m.to, m.kind, m.body, m.at, m.sec ?? null);
      }
      const fd = fs.openSync(legacy, 'r');
      try {
        const chunk = Buffer.alloc(65536);
        for (;;) {
          const n = fs.readSync(fd, chunk, 0, chunk.length, null);
          if (!n) break;
          const bytes = Buffer.concat([tail, chunk.subarray(0, n)]);
          let start = 0, end;
          while ((end = bytes.indexOf(10, start)) !== -1) {
            ingest(bytes.subarray(start, end), false);
            start = end + 1;
          }
          tail = bytes.subarray(start);
        }
        ingest(tail, true);
      } finally { fs.closeSync(fd); }
    }
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

function open(data) {
  const file = path.join(data, 'messages.sqlite');
  const db = new DatabaseSync(file);
  fs.chmodSync(file, 0o600);
  db.exec('PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON; PRAGMA busy_timeout=3000;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version === 0) migrate(db, path.join(data, 'messages.jsonl'));
  else if (version !== 1) throw new Error('Bilinmeyen mesaj veritabanı sürümü');
  if (!db.prepare("PRAGMA table_info(messages)").all().some(c=>c.name==='extra')) db.exec('ALTER TABLE messages ADD COLUMN extra TEXT');
  db.exec(`CREATE INDEX IF NOT EXISTS attachments ON messages(body,kind) WHERE kind IN ('video','file');
    CREATE TABLE IF NOT EXISTS family(id INTEGER PRIMARY KEY,kind TEXT NOT NULL, owner TEXT NOT NULL, info TEXT NOT NULL);`);
  db.function('turkish', s=>String(s).toLocaleLowerCase('tr'));
  const insert = db.prepare('INSERT INTO messages(thread,sender,recipient,kind,body,at,sec,extra) VALUES(?,?,?,?,?,?,?,?)');
  const get = db.prepare('SELECT ' + fields + ' FROM messages WHERE id=?');
  const del = db.prepare("UPDATE messages SET kind='deleted',body='',sec=NULL,extra=NULL WHERE id=?");
  const media = db.prepare("SELECT " + fields + " FROM messages WHERE body=? AND kind=? AND kind IN ('photo','voice')");
  const attachment = db.prepare("SELECT " + fields + " FROM messages WHERE body=? AND kind IN ('video','file')");
  const page = db.prepare('SELECT ' + fields + ' FROM messages WHERE thread=? AND id<? ORDER BY id DESC LIMIT 50');
  const newer = db.prepare('SELECT ' + fields + ' FROM messages WHERE thread=? AND id>? ORDER BY id LIMIT 100');
  const last = db.prepare('SELECT ' + fields + ' FROM messages WHERE thread=? ORDER BY id DESC LIMIT 1');
  const count = db.prepare("SELECT COUNT(*) AS n FROM messages WHERE thread=? AND id>? AND sender<>? AND kind NOT IN ('call','deleted')");
  return {
    file, db,
    max: () => db.prepare('SELECT COALESCE(MAX(id),0) AS id FROM messages').get().id,
    add(from, to, kind, body, extra) {
      const at = Date.now();
      const {sec,...meta} = extra || {};
      const result = insert.run(thread(from,to), from, to, kind, body, at, sec ?? null,Object.keys(meta).length ? JSON.stringify(meta) : null);
      return { id: result.lastInsertRowid, from, to, kind, body, at, ...extra };
    },
    get: id => Number.isSafeInteger(id) ? message(get.get(id)) : undefined,
    erase: id => del.run(id),
    media: (id, kind) => media.get(id, kind),
    attachment: id => message(attachment.get(id)),
    update(m,delta) {
      const {id,from,to,kind,body,at,sec,...meta} = m;
      db.prepare('UPDATE messages SET body=?, extra=? WHERE id=?').run(body,JSON.stringify({...meta,...delta}),id);
      return message(get.get(id));
    },
    matches(me,id,filter,term,before) {
      const base = 'SELECT '+fields+' FROM messages WHERE id<? AND ';
      const order = ' ORDER BY id DESC LIMIT 60';
      if (filter==='album') return db.prepare(base+"recipient='aile' AND kind IN ('photo','video')"+order).all(before).map(message);
      if (filter==='calls') return db.prepare(base+"(sender=? OR recipient=? OR kind='meeting') AND kind IN ('call','missed','meeting')"+order).all(before,me,me).map(message);
      const key=thread(me,id);
      if (filter==='pins') return db.prepare(base+"thread=? AND json_extract(extra,'$.pinned')=1"+order).all(before,key).map(message);
      return db.prepare(base+"thread=? AND kind IN ('text','file','video') AND instr(turkish(COALESCE(json_extract(extra,'$.name'),body)),?)>0"+order).all(before,key,term.toLocaleLowerCase('tr')).map(message);
    },
    list(me, id, before, after) {
      const key = thread(me,id);
      return (after == null ? page.all(key, before).reverse() : newer.all(key, after)).map(message);
    },
    summary(me, id, read) {
      const key = thread(me,id);
      return { last: message(last.get(key)) || null, unread: count.get(key,read,me).n, readSelf: read };
    }
  };
}

module.exports = { open };
