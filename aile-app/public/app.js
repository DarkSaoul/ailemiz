'use strict';
(() => {
const $ = s => document.querySelector(s);
const ROOT = $('meta[name=app-root]').content;
const app = $('#app'), callEl = $('#call');
const I = {
  back: '<path d="M15 5l-7 7 7 7"/>', phone: '<path d="M6 3h3l2 5-2.500 1.500a12 12 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z"/>',
  video: '<rect x="2" y="6" width="13" height="12" rx="3"/><path d="M15 11l7-4v10l-7-4z"/>', send: '<path d="M4 12l16-8-6 16-3-7z"/>',
  photo: '<rect x="3" y="5" width="18" height="15" rx="3"/><circle cx="9" cy="11" r="2"/><path d="M4 18l6-4 4 3 3-3 4 3"/>',
  gear: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', flip: '<path d="M4 9a8 8 0 0 1 14-3l2 2M20 4v4h-4M20 15a8 8 0 0 1-14 3l-2-2M4 20v-4h4"/>',
  people: '<circle cx="8" cy="9" r="3"/><circle cx="16.500" cy="9" r="3"/><path d="M2.500 19a5.500 5.500 0 0 1 11 0M15 14a5.500 5.500 0 0 1 6.500 5"/>', play: '<path d="M8 5l11 7-11 7z"/>', pause: '<path d="M8 5v14M16 5v14"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
  end: '<path d="M3 14c5-5 13-5 18 0l-2 3-4-2v-3a12 12 0 0 0-6 0v3l-4 2z"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>'
};
const svg = n => { const s = document.createElement('span'); s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + I[n] + '</svg>'; return s.firstChild; };
function h(tag, a, ...kids) {
  const e = document.createElement(tag);
  for (const k in a || {}) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), a[k]);
    else if (k === 'class') e.className = a[k];
    else if (k === 'c') e.style.setProperty('--c', 'var(--c' + a[k] + ')');
    else if (k in e && k !== 'list') e[k] = a[k]; else e.setAttribute(k, a[k]);
  }
  e.append(...kids.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
let tt;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 4200); }
async function api(p, body, raw) {
  let r;
  try {
    r = await fetch(ROOT+'api/' + p, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'X-Aile': '1', 'Content-Type': raw ? body.type||'application/octet-stream' : 'application/json' }, body: raw ? body : JSON.stringify(body), keepalive: /end$|visible$/.test(p) || body.action==='leave' });
  } catch (e) { throw new Error('İnternet bağlantısı yok gibi görünüyor'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && me) logout(); const e = new Error(j.error || 'Bir sorun oldu'); e.code = r.status; throw e; }
  return j;
}
const act = fn => async ev => { try { await fn(ev); } catch (e) { toast(e.message); } };

let invite = (/^\/d\/([\w-]+)$/.exec(location.pathname.slice(ROOT.length-1)) || [])[1] || '';
const cid = Array.from(crypto.getRandomValues(new Uint8Array(12)), x => x.toString(16).padStart(2, '0')).join('');
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let me, people = [], group, gone = {}, backup, sel = 0, vapid, screen = { n: 'home' }, msgs = [], sw;
const GROUP = 'aile';
const person = id => id === GROUP ? group : people.find(p => p.id === id);
const nameOf = id => id === me.id ? 'Siz' : (person(id) || { name: gone[id] || 'Eski üye' }).name;
const face = p => p.group ? h('span', { class: 'ava fam' }, svg('people')) : h('span', { class: 'ava', c: p.color }, p.avatar ? h('img', { src: ROOT+'api/photo/' + p.avatar, alt: '' }) : p.name[0].toLocaleUpperCase('tr'));

// ---------- Ekranlar ----------
function go(n, id) { history.pushState({ n, id }, ''); show({ n, id }); }
addEventListener('popstate', e => {
  if (!me) return;
  const state = e.state || { n:'home' };
  if (bigOpen) { hidePhoto(); if (state.n === screen.n && state.id === screen.id) return; }
  if (!state.photo && state.n === 'chat' && screen.n === 'chat' && state.id === screen.id) return;
  if (state.photo) {
    const m = msgs.find(x => x.id === state.photo && x.kind === 'photo');
    if (m && screen.n === 'chat' && screen.id === state.id) bigPhoto(m,false);
    else history.replaceState(screen,'');
    return;
  }
  show(state);
});
function show(s) {
  if (screen.n==='chat' && typingLast) typing('',screen.id);
  replyTo=null;editId=0;
  finishRec(false); sel = 0; syncChat = null; clearTimeout(syncTimer);
  screen = ['home','chat','admin','card','hub'].includes(s.n) ? s : { n:'home' }; if (s.n === 'chat' && !person(s.id)) screen = { n: 'home' };
  ({ home, chat, admin, card, hub })[screen.n]();
}
const header = t => h('div', { class: 'top' }, h('button', { class: 'icon', 'aria-label': 'Geri', onclick: () => history.back() }, svg('back')), h('h1', {}, t));
function lastText(p) {
  if (p.online) return [h('span', { class: 'dot' }), 'Çevrimiçi'];
  const l = p.last; if (!l) return [p.group ? 'Herkese birden yazın' : 'Dokun ve ara'];
  return [(p.group ? nameOf(l.from) + ': ' : '') + (l.kind === 'text' ? l.body : { file:l.name || 'Dosya',video:'Video',meeting:'Grup görüşmesi',sos:l.body,arrived:l.body,photo:'Fotoğraf', voice: 'Sesli mesaj', deleted: 'Mesaj silindi', missed: l.from === me.id ? 'Aradınız, açılmadı' : 'Cevapsız arama', call: 'Görüştünüz', callme: l.from === me.id ? 'Haber verdiniz' : '“Beni arayın” dedi' }[l.kind])];
}
function note() {
  if (ios && !standalone) return h('div', { class: 'note' }, h('b', {}, 'Ana ekrana ekleyin'), 'Safari’de Paylaş’a, ardından “Ana Ekrana Ekle”ye dokunun. Giriş istenirse kişisel davet bağlantınızı açın. Yönetici şifresiyle de giriş yapılabilir. Arama bildirimi için uygulamayı oradan açın.');
  if (!('Notification' in window) || !('PushManager' in window)) return null;
  if (Notification.permission === 'default') return h('div', { class: 'note' }, h('b', {}, 'Aramaları kaçırmayın'), 'Uygulama kapalıyken haber verebilmemiz için bildirimlere izin verin.', h('button', { class: 'btn', onclick: act(askPush) }, svg('bell'), 'Bildirimleri aç'));
  if (Notification.permission === 'denied') return h('div', { class: 'note' }, h('b', {}, 'Bildirimler kapalı'), 'Telefonun Ayarlar bölümünden Ailemiz için bildirimleri açın.');
  return null;
}
function home() {
  app.replaceChildren(
    h('div', { class: 'top' }, h('h1', {}, 'Merhaba ' + me.name), h('button', { class: 'icon', 'aria-label': me.admin ? 'Aileyi yönet' : 'Fotoğrafım', onclick: () => go(me.admin ? 'admin' : 'card', me.id) }, svg('gear'))),
    h('div', { class: 'scroll home' }, note(), roster.id ? roomButton():null,
      people.length ? h('button', { class: 'tile fam', onclick: () => go('chat', GROUP) }, svg('people'),
        group.unread ? h('span', { class: 'badge', 'aria-label': group.unread + ' yeni' }, String(group.unread)) : null,
        h('span', { class: 'cap' }, group.name, h('small', {}, lastText(group)))) : null,
      people.length ? h('div', { class: 'grid' }, people.map(p => h('button', { class: 'tile', c: p.color, onclick: () => go('chat', p.id) },
        p.avatar ? h('img', { src: ROOT+'api/photo/' + p.avatar, alt: '' }) : h('span', { class: 'big', 'aria-hidden': 'true' }, p.name[0].toLocaleUpperCase('tr')),
        p.unread ? h('span', { class: 'badge', 'aria-label': p.unread + ' yeni' }, String(p.unread)) : null,
        h('span', { class: 'cap' }, p.name, h('small', {}, lastText(p))))))
        : h('div', { class: 'note' }, h('b', {}, 'Henüz kimse yok'), me.admin ? h('button', { class: 'btn', onclick: () => go('admin') }, 'Aileden birini ekle') : 'Aile üyeleri eklenince burada görünecek.'), people.length ? quickActions():null),
    people.length ? h('div', { class: 'foot' }, h('button', { class: 'btn hot', onclick: act(async () => { if (confirm('Herkese “Beni arayın” bildirimi gitsin mi?')) { await api('callme', {}); toast('Herkese haber verildi'); } }) }, svg('bell'), 'Beni arayın')) : '',nav());
}

const hm = t => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
function bubble(m, p) {
  const mine = m.from === me.id;
  if (m.kind === 'missed') return h('div', { class: 'ev' + (mine ? '' : ' miss') }, (mine ? 'Aradınız, açılmadı' : 'Cevapsız arama') + ' · ' + hm(m.at));
  if (m.kind === 'callme') return h('div', { class: 'ev' + (mine ? '' : ' miss') }, (mine ? '“Beni arayın” dediniz' : p.name + ' “Beni arayın” dedi') + ' · ' + hm(m.at));
  if (m.kind === 'call') { const s = +m.body; return h('div', { class: 'ev' }, 'Görüşme ' + (s < 60 ? s + ' sn' : Math.round(s / 60) + ' dk') + ' · ' + hm(m.at)); }
  if (m.kind === 'deleted') return h('div', { class: 'm gone' + (mine ? ' me' : '') }, 'Bu mesaj silindi', h('time', {}, hm(m.at)));
  const by = p.group && !mine ? h('b', { class: 'by', c: (person(m.from) || { color: 0 }).color }, nameOf(m.from)) : null;
  if (m.kind==='meeting')return h('div',{class:'ev'},'Grup görüşmesi · '+ms(+m.body)+' · '+hm(m.at));
  const quote=quoteEl(m.quote);
  const reacts=Object.values(m.reactions||{});
  const time = [reacts.length ? button([...new Set(reacts)].join('')+' '+reacts.length,()=>messageMenu(m),'reacts'):null,
    h('time', {}, m.pinned?'📌 ':null,m.edited?'Düzenlendi · ':null, hm(m.at),
      mine?h('span',{'aria-label':m.id<=p.read?'Görüldü':'Gönderildi',class:m.id<=p.read?'seen':''},m.id<=p.read?' ✓✓':' ✓'):null,
      h('button', { class: 'more', 'aria-label': 'Mesaj seçenekleri',onclick:()=>messageMenu(m) }, svg('more')))];
  if (['video','file'].includes(m.kind))return h('div',{class:'m media'+(mine?' me':'')},by,quote,attachment(m),time);
  if (m.kind === 'voice') return h('div', { class: 'm voice' + (mine ? ' me' : '') }, by,quote,
    h('div', { class: 'vo', 'data-v': m.id, 'data-s': m.sec }, h('button', { class: 'pl', onclick: act(() => playVoice(m)) }), h('span', { class: 'bar' }, h('i')), h('span', { class: 'vt' })), time);
  if (m.kind === 'photo') return h('div', { class: 'm pic' + (mine ? ' me' : '') }, by,quote, h('img', { src: ROOT+'api/photo/' + m.body, alt: 'Fotoğraf', onload: stick, onclick: () => bigPhoto(m) }), time);
  return h('div', { class: 'm' + (mine ? ' me' : '') }, by,quote, m.kind==='sos'?h('strong',{class:'redText'},m.body):m.body,time);
}
function onDelete(id) {
  if (syncChat) syncChat.deleted.add(id);
  if(editId===id || replyTo?.id===id)composeState(null);
  for(const x of msgs)if(x.reply===id)x.quote={id,from:x.quote?.from,kind:'deleted'};
  if(screen.n==='hub' && screen.id==='album') hub();
  if (bigOpen === id) { hidePhoto(); if (history.state?.photo) history.back(); }
  const m = msgs.find(x => x.id === id);
  if (m) { m.kind = 'deleted'; m.body = ''; drawLog(); }
  if (playing === id) { player.pause(); playing = 0; }
  load().catch(() => {});
}

// ---------- Fotoğraf seçimi ----------
function photoSheet(cam, pick) {
  const close = () => { s.remove(); requestAnimationFrame(markRead); };
  const b = (cls, ic, t, inp) => h('button', { class: 'btn ' + cls, onclick: () => { close(); inp.click(); } }, ic ? svg(ic) : null, t);
  const s = h('div', { class: 'sheet', onclick: ev => { if (ev.target === s) close(); } },
    h('div', { class: 'sheetbox' },
      b('', 'photo', 'Fotoğraf çek', cam),
      b('line', '', 'Galeriden seç', pick),
      h('button', { class: 'btn line', onclick: close }, 'Vazgeç')));
  document.body.append(s);
}

// ---------- Fotoğrafı büyüt ----------
let bigOpen = 0;
function hidePhoto() {
  bigOpen = 0;
  const v = $('#photo'); v.hidden = true; v.replaceChildren();
  requestAnimationFrame(markRead);
}
function bigPhoto(m,add=true) {
  const v = $('#photo');
  v.replaceChildren(h('img', { src:ROOT+'api/photo/'+m.body, alt:'Fotoğraf' }), h('button', { class:'x', 'aria-label':'Kapat' }, '×'));
  v.hidden = false; bigOpen = m.id;
  if (add) history.pushState({ ...screen, photo:m.id },'');
  v.onclick = () => history.back();
}

// ---------- Sesli mesaj ----------
const player = new Audio(); let playing = 0;
const ms = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
function drawVoice() {
  document.querySelectorAll('.vo').forEach(e => {
    const cur = +e.dataset.v === playing, on = cur && !player.paused, sec = +e.dataset.s, t = cur ? Math.min(player.currentTime, sec) : 0;
    const b = e.querySelector('.pl'), icon = on ? 'pause' : 'play';
    if (b.dataset.i !== icon) { b.dataset.i = icon; b.setAttribute('aria-label', on ? 'Durdur' : 'Sesli mesajı dinle'); b.replaceChildren(svg(icon)); }
    e.querySelector('i').style.width = t / sec * 100 + '%'; e.querySelector('.vt').textContent = ms(t || sec);
  });
}
['play', 'pause', 'timeupdate'].forEach(x => player.addEventListener(x, drawVoice));
player.addEventListener('ended', () => { playing = 0; drawVoice(); });
async function playVoice(m) {
  if (playing === m.id && !player.paused) return player.pause();
  if (playing !== m.id) { player.src = ROOT+'api/voice/' + m.body; playing = m.id; }
  try { await player.play(); } catch (e) { if (e.name !== 'AbortError') { playing = 0; drawVoice(); throw new Error('Ses açılamadı'); } }
}
// Basılı tutup bırakınca gider; kısa dokunuşta kayıt sürer, "Sil" ve "Gönder" düğmeleri çıkar.
let rec = null; // {p,hold,t0,mr,stream,parts,tm}
const REC_MAX = 180;
function drawRec() {
  const el = $('.rec'); if (!el) return;
  el.hidden = !rec; if (!rec) return el.replaceChildren();
  const r = rec, clock = h('span', { class: 'clock' }, r.t0 ? ms((Date.now() - r.t0) / 1000) : 'Hazırlanıyor');
  el.replaceChildren(...(r.hold ? [h('span', { class: 'live' }), clock, h('span', { class: 'hint' }, 'Bırakınca gider')]
    : [h('button', { class: 'btn line', onclick: () => finishRec(false) }, 'Vazgeç'), h('span', { class: 'live' }), clock, h('button', { class: 'btn', disabled: !r.t0, onclick: act(() => finishRec(true)) }, 'Gönder')]));
}
async function startRec(p, hold) {
  if (rec || call || meeting || meetingPending || editId) return;
  if (!window.MediaRecorder || !navigator.mediaDevices) throw new Error('Bu tarayıcı ses kaydını desteklemiyor');
  const r = rec = { p, hold, t0: 0, parts: [] }; player.pause(); drawRec();
  try {
    r.stream = await media(false);
    if (rec !== r) return r.stream.getTracks().forEach(t => t.stop());
    const type = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t));
    r.mr = new MediaRecorder(r.stream, Object.assign({ audioBitsPerSecond: 32000 }, type && { mimeType: type }));
    r.mr.ondataavailable = e => { if (e.data.size) r.parts.push(e.data); };
    r.reply=replyTo?.id; typing('voice',p.id);
    r.indicator=setInterval(()=>typing('voice',p.id),3300);
    r.mr.start(); r.t0 = Date.now(); drawRec();
    r.tm = setInterval(() => {
      const s = (Date.now() - r.t0) / 1000, c = $('.rec .clock'); if (c) c.textContent = ms(s);
      if (s >= REC_MAX) finishRec(true).catch(e => toast(e.message));
    }, 250);
  } catch (e) { if (rec === r) finishRec(false); throw e; }
}
async function finishRec(send) {
  const r = rec; if (!r) return; rec = null; clearInterval(r.tm);clearInterval(r.indicator);typing('',r.p.id); drawRec();
  const sec = (Date.now() - r.t0) / 1000;
  let stopped;
  try {
    if (r.mr && r.mr.state !== 'inactive') {
      stopped = new Promise(ok => { r.mr.onstop = ok; });
      r.mr.stop();
    }
  } finally { if (r.stream) r.stream.getTracks().forEach(t => t.stop()); }
  if (stopped) await stopped;
  if (!me || !send || !r.t0) return;
  toast('Sesli mesaj gönderiliyor');
  push(await api('voice?to=' + r.p.id + '&sec=' + Math.round(sec)+'&reply='+(r.reply||0), new Blob(r.parts), true));
  if(r.reply && replyTo?.id===r.reply)composeState(null);
  toast('Sesli mesaj gönderildi');
}
addEventListener('pointerup', () => {
  const r = rec; if (!r || !r.hold) return;
  if (r.t0 && Date.now() - r.t0 > 700) finishRec(true).catch(e => toast(e.message)); else { r.hold = false; drawRec(); }
});
addEventListener('pointercancel', () => { if (rec && rec.hold) { rec.hold = false; drawRec(); } });

let atEnd = true;
function stick() {
  const l = $('.scroll');
  if (l && atEnd && screen.n === 'chat') { l.scrollTop = l.scrollHeight; requestAnimationFrame(markRead); }
}
function drawLog() {
  const p = person(screen.id), log = $('.log'); if (!p || !log) return;
  const out = []; let day = '';
  if (msgs.length >= 50 && !msgs.done) out.push(h('button', { class: 'ev', onclick: act(async () => {
    const current = screen, before = msgs[0].id;
    if (syncChat) return;
    const old = await api('messages?with=' + screen.id + '&before=' + before);
    if (screen !== current || syncChat || msgs[0]?.id !== before) return;
    const l = $('.scroll'), prev = l.scrollHeight, pos = l.scrollTop;
    msgs = old.concat(msgs); msgs.done = old.length < 50; atEnd = false; drawLog();
    l.scrollTop = pos + l.scrollHeight - prev;
  }) }, 'Daha eski mesajlar'));
  msgs.forEach(m => {
    const d = new Date(m.at).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
    if (d !== day) { day = d; out.push(h('div', { class: 'day' }, d)); }
    const el = bubble(m,p); el.dataset.mid = m.id; out.push(el);
  });
  if (!msgs.length) out.push(h('div', { class: 'ev' }, 'İlk mesajı siz yazın.'));
  log.replaceChildren(...out); drawVoice(); stick();
}
let syncChat, syncTimer;
function markRead() {
  if (!me || syncChat || screen.n !== 'chat' || call || meeting || bigOpen || $('.sheet') || document.visibilityState !== 'visible') return;
  const l = $('.scroll'), last = msgs.at(-1), p = person(screen.id);
  if (!l || !p || !last || l.scrollHeight - l.scrollTop - l.clientHeight > 3 || last.id <= (p.readSelf || 0) || p.pendingRead) return;
  p.pendingRead = true;
  api('read',{with:p.id,id:last.id}).then(() => {
    p.readSelf = Math.max(p.readSelf || 0,last.id);
    if (p.last?.id <= last.id) p.unread = 0;
    if (screen.n === 'home' && me) home();
    requestAnimationFrame(markRead);
  }).catch(() => {}).finally(() => { p.pendingRead = false; });
}
async function loadChat() {
  if (screen.n !== 'chat' || !me) return;
  clearTimeout(syncTimer);
  const current = screen, id = current.id;
  const task = syncChat = { deleted:new Set(), changes:new Map(), live:[] };
  const p = person(id);
  const initial = !msgs.length && !msgs.done;
  // Okunmamış mesajlar son sayfaya sığmıyorsa ilk okunmamış kayıttan başla.
  const since = msgs.length ? msgs[0].id - 1 : (!initial || p.unread >= 50 ? (p.readSelf || 0) : null);
  const found = new Map();
  let after = since;
  try {
    for (;;) {
      const batch = await api('messages?with=' + id + (after === null ? '' : '&after='+after));
      if (syncChat !== task || screen !== current || !me) return;
      for (const m of batch) found.set(m.id,m);
      if (after === null || batch.length < 100) break;
      after = batch.at(-1).id;
    }
    for (const m of task.live) if (!found.has(m.id)) found.set(m.id,m);
    for (const [id,m] of task.changes) if(found.has(id))found.set(id,m);
    for(const x of found.values())if(x.quote && task.deleted.has(x.reply))x.quote={id:x.reply,from:x.quote.from,kind:'deleted'};
    for (const key of task.deleted) {
      const m = found.get(key); if (m) { m.kind='deleted'; m.body=''; }
    }
    const done = since !== null ? (since === 0 || msgs.done) : found.size < 50;
    msgs = [...found.values()].sort((a,b) => a.id-b.id); msgs.done = done;
    if (bigOpen && found.get(bigOpen)?.kind !== 'photo') { hidePhoto(); if (history.state?.photo) history.back(); }
    const firstUnread = atEnd && msgs.find(m => m.id > (p.readSelf || 0) && m.from !== me.id && !['call','deleted'].includes(m.kind));
    const l = $('.scroll');
    syncChat = null;
    if (firstUnread) atEnd = false;
    drawLog();
    if (firstUnread && l) {
      const row = $('.log [data-mid="' + firstUnread.id + '"]');
      if (row) l.scrollTop += row.getBoundingClientRect().top - l.getBoundingClientRect().top - 16;
      atEnd = l.scrollHeight - l.scrollTop - l.clientHeight <= 3;
    }
    markRead();
  } catch (e) {
    if (me && screen === current && syncChat === task) {
      toast(e.message);
      syncTimer = setTimeout(loadChat,3000);
    }
  }
}
const statusText = p => p.group ? ['Siz'].concat(people.map(x => x.name)).join(', ') : p.online ? 'Çevrimiçi' : p.seen ? 'Son görülme ' + new Date(p.seen).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Henüz girmedi';
function chat() {
  const p = person(screen.id); msgs = []; atEnd = true;
  const ta = h('textarea', { rows: 1, placeholder: 'Mesaj yaz', 'aria-label': 'Mesaj', maxLength: 4000, oninput: () => { sync(); typing(ta.value.trim()?'text':''); ta.style.height = '49px'; ta.style.height = Math.min(130, ta.scrollHeight + 4) + 'px'; } });
  const sendPhoto = act(async f => { if (!f) return; toast('Fotoğraf gönderiliyor'); const reply=replyTo?.id;
    push(await api('photo?to=' + p.id+'&reply='+(reply||0), await shrink(f, 1600), true));
    if(reply && replyTo?.id===reply)composeState(null); });
  const files=h('input',{type:'file',hidden:true,onchange:act(async()=>{const f=files.files[0];files.value='';await sendAttachment(f,p.id);})});
  const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: () => { const f = cam.files[0]; cam.value = ''; sendPhoto(f); } });
  const pick = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { const f = pick.files[0]; pick.value = ''; sendPhoto(f); } });
  const send = act(async () => {
    const text = ta.value.trim(); if (!text) return;
    ta.value = ''; ta.style.height = '49px'; ta.focus(); sync();
    const id=editId, reply=replyTo?.id;
    typing('',p.id); composeState(null);
    try {
      if(id)handleChange(await tool('update',{id,action:'edit',text}));
      else push(await api('message', { to: p.id, text,reply }));
    } catch (e) { if (!ta.value) ta.value = text; sync(); throw e; }
  });
  // Yazı varken "Gönder", yokken mikrofon görünür.
  const sendB = h('button', { class: 'icon send', 'aria-label': 'Gönder', hidden: true, onclick: send }, svg('send'));
  const micB = h('button', { class: 'icon send mic', 'aria-label': 'Sesli mesaj: basılı tutun ya da dokunun', oncontextmenu: e => e.preventDefault(),
    onpointerdown: e => { if (!e.button) startRec(p, true).catch(x => toast(x.message)); },
    onclick: act(async e => { if (e.detail === 0) await startRec(p, false); }) }, svg('mic'));
  const sync = () => { const t = !!ta.value.trim(); sendB.hidden = !t; micB.hidden = t; };
  const scroll = h('div', { class: 'scroll', onscroll: () => { atEnd = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight <= 3; if (atEnd) markRead(); } }, h('div', { class: 'log' }));
  app.replaceChildren(
    h('div', { class: 'top' }, h('button', { class: 'icon', 'aria-label': 'Geri', onclick: () => history.back() }, svg('back')), face(p), h('div', { class: 'who' }, h('b', {}, p.name), h('small', { class: 'st' }, statusText(p))),
      h('button',{class:'icon','aria-label':'Sohbette ara',onclick:findMessages},svg('search'))),
    p.group ? h('div',{class:'calls'},roomButton()) : h('div', { class: 'calls' }, h('button', { class: 'btn', onclick: () => startCall(p, true) }, svg('video'), 'Görüntülü'), h('button', { class: 'btn', onclick: () => startCall(p, false) }, svg('phone'), 'Sesli')),
    scroll,h('div',{class:'composeState',hidden:true}),
    h('div', { class: 'write' }, files,cam, pick,h('button',{class:'icon','aria-label':'Video veya dosya gönder', onclick:()=>files.click()},svg('clip')), h('button', { class: 'icon', 'aria-label': 'Fotoğraf gönder', onclick: () => photoSheet(cam, pick) }, svg('photo')), ta, sendB, micB, h('div', { class: 'rec', hidden: true })));
  loadChat();
}
function push(m) {
  if (!me) return;
  const other = m.to === GROUP || m.from === me.id ? m.to : m.from, p = person(other); if (!p) return;
  const open = screen.n === 'chat' && screen.id === other;
  const fresh = !p.last || p.last.id < m.id;
  if (fresh) {
    p.last = m;
    if(m.from!==me.id && !call && !meeting && Date.now()-m.at<15000) sound(prefs['tone'+other]||'bir');
    if(screen.n==='hub' && ((screen.id==='album' && m.to===GROUP && ['photo','video'].includes(m.kind)) || (screen.id==='history' && ['call','missed','meeting'].includes(m.kind))))hub();
    if (m.from !== me.id && m.kind !== 'call' && m.id > (p.readSelf || 0)) p.unread++;
  }
  if (open && !msgs.some(x => x.id === m.id)) {
    if (syncChat) { syncChat.live.push(m); return; }
    if (!fresh && msgs.length && m.id < msgs[0].id) return;
    msgs.push(m);
    if (msgs.length > 1 && msgs.at(-2).id > m.id) msgs.sort((a,b) => a.id-b.id);
    if (m.from === me.id) atEnd = true;
    drawLog(); markRead();
  }
  if (screen.n === 'home') home();
}
async function shrink(f, max, square) {
  const url = URL.createObjectURL(f), im = new Image(); im.src = url;
  try { await im.decode(); } catch (e) { throw new Error('Bu fotoğraf açılamadı'); } finally { URL.revokeObjectURL(url); }
  let w = im.naturalWidth, t = im.naturalHeight, sx = 0, sy = 0;
  if (square) { const s = Math.min(w, t); sx = (w - s) / 2; sy = (t - s) / 2; w = t = s; }
  const k = Math.min(1, max / Math.max(w, t)), c = h('canvas', { width: Math.round(w * k), height: Math.round(t * k) });
  c.getContext('2d').drawImage(im, sx, sy, w, t, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('Fotoğraf hazırlanamadı')), 'image/jpeg', .82));
}

// ---------- Yönetim ----------
async function shareLink(name, link) {
  const text = name + ', aile uygulamamıza girmek için bu bağlantıyı aç. Sana özel, başkasına gönderme: ' + link;
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(link); toast('Bağlantı kopyalandı'); } catch (e) { prompt('Bağlantıyı kopyalayın', link); }
}
function downloadBackup() {
  const input = label => h('input',{type:'password',class:'field',placeholder:label,'aria-label':label,autocomplete:'new-password',maxLength:256,required:true});
  const first = input('Yedek parolası (en az 12 karakter)'), again = input('Parolayı tekrarlayın');
  const send = h('button',{class:'btn'},'Şifrele ve indir');
  const box = h('div',{class:'sheet'}, h('form',{class:'sheetbox',onsubmit:act(async e => {
    e.preventDefault();
    if (first.value.trim().length < 12) throw new Error('En az 12 karakter kullanın');
    if (first.value !== again.value) throw new Error('Parolalar aynı değil');
    send.disabled = true; send.textContent='Hazırlanıyor…';
    try {
      const r = await fetch(ROOT+'api/admin/backup',{method:'POST',headers:{'X-Aile':'1','Content-Type':'application/json'},body:JSON.stringify({password:first.value})});
      if (r.status === 401) return logout();
      if (!r.ok) throw new Error((await r.json()).error || 'Yedek alınamadı');
      const blob = await r.blob(); if (!me || !box.isConnected) return;
      const link = URL.createObjectURL(blob);
      h('a',{href:link,download:'aile-yedek-'+new Date().toISOString().slice(0,10)+'.aile'}).click();
      setTimeout(() => URL.revokeObjectURL(link),60000);
      box.remove();
    } finally { send.disabled=false; send.textContent='Şifrele ve indir'; }
  })}, h('b',{},'Yedeği indir'), h('p',{class:'muted'},'Yedek herkesin özel mesajlarını, fotoğraflarını ve seslerini içerir. Parolayı ayrı bir yerde saklayın. Unutursanız yedeği açamazsınız.'),
  first,again,send,h('button',{class:'btn line',type:'button',onclick:()=>box.remove()},'Vazgeç')));
  document.body.append(box); first.focus();
}
function admin() {
  const name = h('input', { class: 'field', placeholder: 'Örneğin Anneanne', maxLength: 30, 'aria-label': 'İsim', autocomplete: 'off' });
  app.replaceChildren(header('Ailemiz'), h('div', { class: 'scroll' },
    h('p', { class: 'muted' }, 'Yalnızca buraya eklediğiniz kişiler girebilir ve birbirini görebilir.'),
    h('h2', {}, 'Kişi ekle'), name,
    h('button', { class: 'btn', onclick: act(async () => { const r = await api('admin/add', { name: name.value }); await load(); go('card', r.id); toast('Eklendi. Şimdi bağlantısını gönderin.'); }) }, 'Ekle'),
    h('h2', {}, 'Kişiler'), [me].concat(people).map(p => h('button', { class: 'row', onclick: () => go('card', p.id) }, face(p), h('div', { class: 'who' }, h('b', {}, p.name), h('small', {}, p === me ? 'Siz' : statusText(p))))),
    button('Cihazlar ve depolama',()=>go('hub','devices')),
    h('h2', {}, 'Yedek'),
    h('p', { class: 'muted' }, backup && !backup.ok ? 'Son yedek alınamadı. Sunucunun diski dolmuş olabilir.' : 'Her gün kendiliğinden yedek alınır.' + (backup && backup.at ? ' Son yedek: ' + new Date(backup.at).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + '.' : '')),
    h('button', { class: 'btn line', onclick:downloadBackup }, 'Yedeği indir'),
    h('p', { class: 'muted' }, 'Son 14 otomatik yedek saklanır. Silinen içerikler önceki yedeklerde kalabilir. Ayda bir parolalı kopya indirip ayrı bir yerde saklayın.')));
}
function card() {
  const p = screen.id === me.id ? me : person(screen.id); if (!p) return home();
  const self = p === me;
  const pick = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: act(async () => { const f = pick.files[0]; pick.value = ''; if (!f) return; await api('avatar?id=' + p.id, await shrink(f, 700, true), true); await load(); toast('Fotoğraf değişti'); }) });
  const b = (t, fn, c) => h('button', { class: 'btn ' + (c || 'line'), onclick: act(fn) }, t);
  app.replaceChildren(header(p.name), h('div', { class: 'scroll stack' }, pick,
    b('Fotoğrafını seç', async () => pick.click(), ''),
    me.admin && [
      !self && b(p.login?'Üye şifresini değiştir':'Üye şifresi belirle',()=>memberPassword(p)),
      !self && p.login && hint('Kullanıcı adı · '+p.login),
      !self && !p.login && b('Davet bağlantısını gönder', async () => shareLink(p.name, (await api('admin/link', { id: p.id })).link), ''),
      !self && !p.login && h('p', { class:'muted' }, 'Bu bağlantıyı yalnız ' + p.name + ' ile paylaşın. Bağlantıyı elinde bulunduran kişi onun hesabını açabilir.'),
      self && b(me.passwordSet ? 'Şifremi değiştir' : 'Şifre belirle', () => passwordSheet()),
      self && h('p',{class:'muted'}, me.telegramReady ? 'Şifre sıfırlama için Telegram bağlı.' : 'Şifre sıfırlama için Telegram eşleştirmesi bekleniyor.'),
      self && b('Bu cihazdan çıkış yap', async () => {
        if (!confirm('Bu cihazda yönetici oturumu kapatılsın mı?')) return;
        const sub = sw && sw.pushManager ? await sw.pushManager.getSubscription().catch(()=>null) : null;
        await api('admin/logout',{cid,endpoint:sub?.endpoint});
        if (sub) await sub.unsubscribe().catch(()=>{});
        location.replace(ROOT);
      }),
      b('Adını değiştir', async () => { const n = prompt('Yeni isim', p.name); if (n) { await api('admin/rename', { id: p.id, name: n }); await load(); } }),
      self && b('Diğer cihazlarımdan çıkış yap',async () => {
        if (!confirm('Yalnızca bu oturum açık kalacak. Devam edilsin mi?')) return;
        await api('admin/renew',{id:me.id});
        await subscribe().catch(()=>{});
        toast('Diğer oturumlar kapatıldı.');
      }),
      !self && b('Telefonu kayboldu: bağlantıyı yenile', async () => { if (confirm(p.name + ' bütün cihazlardan çıkarılacak. Varsa üye şifresi silinecek ve yeni bağlantı gerekecek. Devam edilsin mi?')) shareLink(p.name, (await api('admin/renew', { id: p.id,restoreInvite:true })).link); await load(); }),
      !self && b('Aileden çıkar', async () => { if (confirm(p.name + ' çıkarılsın mı?')) { await api('admin/remove', { id: p.id }); await load(); history.back(); } })]));
}

// ---------- Bildirim ----------
async function askPush() {
  if (await Notification.requestPermission() === 'granted') { await subscribe(); toast('Bildirimler açıldı'); }
  if (screen.n === 'home') home();
}
async function subscribe() {
  if (!sw || !('Notification' in window) || !('PushManager' in window) || Notification.permission !== 'granted') return;
  const r = await navigator.serviceWorker.ready;
  const raw = Uint8Array.from(atob(vapid.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  let s = await r.pushManager.getSubscription();
  if (!s) s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
  await api('subscribe', { sub: s.toJSON() });
}

// ---------- Zil sesi ----------
let ac, ringT;
addEventListener('pointerdown', () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state !== 'running') ac.resume(); } catch (e) { /* ses yok */ } });
function tone(f, at, len, vol) {
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at;
  o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .03); g.gain.setValueAtTime(vol, t + len - .05); g.gain.linearRampToValueAtTime(0, t + len);
  o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len);
}
function ringing(kind) {
  clearInterval(ringT); if (navigator.vibrate) navigator.vibrate(0); if (!kind) return;
  const f = () => {
    if (kind === 'in' && navigator.vibrate) navigator.vibrate([500, 250, 500]);
    if (!ac || ac.state !== 'running') return;
    if (kind==='in' && prefs.ring && prefs.ring!=='classic')return sound(prefs.ring,true);
    if (kind === 'in') [660, 880, 660, 880].forEach((x, i) => tone(x, i * .22, .2, .3)); else tone(440, 0, 1, .06);
  };
  f(); ringT = setInterval(f, kind === 'in' ? 2200 : 3500);
}

// ---------- Arama ----------
let call = null; // {id,p,video,caller,state,pc,local,q,cands,front,speaker}
let autoAnswer = ''; // arama bildiriminden gelindiğinde otomatik açılacak arama kimliği
// Native Android uygulamasında ses yönü (hoparlör/kulaklık), yakınlık ve ekran yönetimi
// window.AndroidCall köprüsüyle yapılır. Tarayıcıda bu köprü yoktur; hoparlör düğmesi gizlenir.
const nativeAudio = typeof window.AndroidCall === 'object' && window.AndroidCall;
const callAudio = {
  start: v => { try { nativeAudio && nativeAudio.start(!!v); } catch (e) { /* yok say */ } },
  stop: () => { try { nativeAudio && nativeAudio.stop(); } catch (e) { /* yok say */ } },
  speaker: on => { try { nativeAudio && nativeAudio.speaker(!!on); } catch (e) { /* yok say */ } }
};
function setSpeaker(c, on) { c.speaker = on; callAudio.speaker(on); }
async function media(video) {
  if (!navigator.mediaDevices) throw new Error('Bu tarayıcı aramayı desteklemiyor');
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  try { return await navigator.mediaDevices.getUserMedia({ audio, video: video ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false }); }
  catch (e) {
    // Görüntülü aramada kamera yoksa veya kameraya izin verilmediyse sesli olarak devam et.
    if (video && ['NotFoundError', 'NotReadableError', 'NotAllowedError', 'OverconstrainedError'].includes(e.name)) {
      try { return await media(false); } catch (e2) { e = e2; }
    }
    throw new Error(e.name === 'NotAllowedError' ? 'Mikrofon izni gerekiyor. İzin verip tekrar deneyin.' : 'Mikrofon açılamadı');
  }
}
let far, near, wake;
function drawCall(text) {
  if (!call) { callEl.hidden = true; callEl.replaceChildren(); far = near = null; return; }
  const c = call, live = c.state === 'live', inc = c.state === 'in';
  if (!far) { far = h('video', { class: 'far', autoplay: true, playsInline: true }); near = h('video', { class: 'near', autoplay: true, playsInline: true, muted: true }); near.setAttribute('muted', ''); callEl.replaceChildren(far, near, h('div', { class: 'face' }), h('div', { class: 'ctl' })); }
  const hasVid = c.local && c.local.getVideoTracks().length > 0;
  callEl.className = (c.video ? 'video' : 'audio') + (live ? ' live' : ' ring'); callEl.hidden = false;
  near.hidden = !hasVid; near.classList.remove('mir'); // önizleme aynalanmasın (karşı taraf zaten düz görüyor)
  if (c.local && near.srcObject !== (c.display||c.local)) near.srcObject = c.display||c.local;
  callEl.querySelector('.face').replaceChildren(face(c.p), h('b', {}, c.p.name), h('span', { class: 'cs' }, text || c.text || ''));
  if (text) c.text = text;
  const b = (ic, t, fn, k) => h('button', { class: k || '', onclick: fn }, h('i', {}, svg(ic)), t);
  const ctl = callEl.querySelector('.ctl'); ctl.className = 'ctl' + (inc ? ' big' : '');
  const at = c.local && c.local.getAudioTracks()[0], vt = hasVid && c.local.getVideoTracks()[0];
  ctl.replaceChildren(...(inc ? [b('end', 'Reddet', hang, 'red'), b(c.video ? 'video' : 'phone', 'Aç', answer, 'green')] : [
    at && b('mic', at.enabled ? 'Sesi kapat' : 'Sesi aç', () => { at.enabled = !at.enabled; drawCall(); }, at.enabled ? '' : 'off'),
    nativeAudio && b('speaker', 'Hoparlör', () => { setSpeaker(c, !c.speaker); drawCall(); }, c.speaker ? 'off' : ''),
    vt && !c.display && b('video', vt.enabled ? 'Kamerayı kapat' : 'Kamerayı aç', () => { vt.enabled = !vt.enabled; drawCall(); }, vt.enabled ? '' : 'off'),
    vt && live && navigator.mediaDevices.getDisplayMedia && b('display',c.display?'Paylaşımı bitir':'Ekran paylaş',act(()=>shareDisplay(c))),
    vt && !c.display && b('flip', 'Çevir', act(flip)), b('end', 'Bitir', hang, 'red')].filter(Boolean)));
}
async function flip() {
  const c = call; if (!c || c.flipping) return; c.flipping = true;
  const old = c.local.getVideoTracks()[0], want = c.front === false ? 'user' : 'environment';
  const enabled = old.enabled;
  const get = m => navigator.mediaDevices.getUserMedia({ video: { facingMode: m, width: { ideal: 1280 }, height: { ideal: 720 } } });
  try {
    old.stop(); let s; try { s = await get(want); c.front = want === 'user'; } catch (e) { s = await get(want === 'user' ? 'environment' : 'user'); }
    const t = s.getVideoTracks()[0]; if (call !== c) return t.stop();
    t.enabled = enabled && old.enabled;
    c.local.removeTrack(old); c.local.addTrack(t);
    const sn = c.pc && c.pc.getSenders().find(x => x.track === old); if (sn) await sn.replaceTrack(t);
    if (call === c) { near.srcObject = null; drawCall(); }
  } finally { c.flipping = false; }
}
async function startCall(p, video) {
  if (call || meeting || meetingPending) return;
  finishRec(false); player.pause();
  const c = call = { p, video, caller: true, state: 'out', q: Promise.resolve(), cands: [] };
  drawCall('Hazırlanıyor');
  try {
    c.local = await media(video); if (call !== c) return stopLocal(c);
    c.speaker = !!video; callAudio.start(video); // görüntülüde hoparlör, seslide kulaklık
    drawCall('Aranıyor'); const r = await api('call', { to: p.id, video, cid });
    c.id = r.id; if (call !== c) { api('call/' + r.id + '/end', { cid }).catch(() => {}); return; }
    ringing('out');
  } catch (e) { if (call === c) { close(c); toast(e.message); } }
}
function incoming(d) {
  const p = person(d.from); if (!p || (call && call.id === d.id)) return;
  if (call || meeting) return;
  if (document.activeElement) document.activeElement.blur();
  finishRec(false); player.pause();
  call = { id: d.id, p, video: d.video, caller: false, state: 'in', q: Promise.resolve(), cands: [] };
  ringing('in'); drawCall(d.video ? 'Görüntülü arıyor' : 'Sesli arıyor');
  // Arama bildirimindeki "Aç"tan gelindiyse bu aramayı kendiliğinden aç.
  if (autoAnswer && autoAnswer === d.id) { autoAnswer = ''; answer(); }
}
async function answer() {
  const c = call; if (!c || c.state !== 'in') return;
  c.state = 'answering'; ringing(); drawCall('Bağlanıyor');
  try {
    c.local = await media(c.video); if (call !== c) return stopLocal(c);
    c.speaker = !!c.video; callAudio.start(c.video); // görüntülüde hoparlör, seslide kulaklık
    drawCall(); await peer(c);
    if (call !== c) return;
    await api('call/' + c.id + '/accept', { cid });
    if (call === c) { c.state='live'; drawCall(); }
  } catch (e) { if (call === c) { close(c); toast(e.message); } }
}
async function peer(c) {
  const iceServers = await api('ice');
  if (call !== c) throw new Error('Görüşme bitti');
  const pc = c.pc = new RTCPeerConnection({ iceServers });
  c.local.getTracks().forEach(t => pc.addTrack(t, c.local));
  // Arayanın kamerası yoksa da karşı tarafın görüntüsü gelsin.
  if (c.caller && c.video && !c.local.getVideoTracks().length) pc.addTransceiver('video', { direction: 'recvonly' });
  pc.onicecandidate = e => { if (e.candidate) signal(c, { cand: e.candidate }); };
  pc.ontrack = e => { if (call === c && far.srcObject !== e.streams[0]) { far.srcObject = e.streams[0]; far.play().catch(() => {}); } };
  pc.onconnectionstatechange = () => {
    if (call !== c) return; const s = pc.connectionState;
    if (s === 'connected') { c.t0 = c.t0 || Date.now(); clearTimeout(c.rt); clearTimeout(c.ft); c.ft = 0; tick(c); }
    if (s === 'disconnected' || s === 'failed') {
      setText('Bağlantı zayıf, yeniden bağlanıyor'); clearTimeout(c.rt);
      if (c.caller) c.rt = setTimeout(() => { if (call === c) offer(c, true).catch(() => {}); }, s === 'failed' ? 0 : 4000);
      if (!c.ft) c.ft = setTimeout(() => { if (call === c) { hang(); toast('Bağlantı kurulamadı'); } }, 30000);
    }
  };
  c.ft = setTimeout(() => { if (call === c && !c.t0) { hang(); toast('Bağlantı kurulamadı'); } }, 35000);
}
const setText = t => { if (call) call.text = t; const e = callEl.querySelector('.cs'); if (e) e.textContent = t; };
function tick(c) {
  clearInterval(c.tm);
  const f = () => { if (call !== c) return clearInterval(c.tm); if (c.pc.connectionState !== 'connected') return; const s = Math.floor((Date.now() - c.t0) / 1000); setText(String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')); };
  f(); c.tm = setInterval(f, 1000);
}
const signal = (c, s) => api('call/' + c.id + '/signal', { cid, signal: s }).catch(() => {});
async function offer(c, restart) { await c.pc.setLocalDescription(await c.pc.createOffer({ iceRestart: !!restart })); await signal(c, { sdp: c.pc.localDescription }); }
async function onSignal(c, s) {
  if (s.sdp) {
    await c.pc.setRemoteDescription(s.sdp);
    for (const x of c.cands.splice(0)) await c.pc.addIceCandidate(x).catch(() => {});
    if (s.sdp.type === 'offer') { await c.pc.setLocalDescription(await c.pc.createAnswer()); await signal(c, { sdp: c.pc.localDescription }); }
  } else if (s.cand) { if (c.pc.remoteDescription) await c.pc.addIceCandidate(s.cand).catch(() => {}); else c.cands.push(s.cand); }
}
const stopLocal = c => { if (c.local) c.local.getTracks().forEach(t => t.stop()); };
function close(c) {
  callAudio.stop();
  ringing(); displayStop(c); stopLocal(c); clearInterval(c.tm); clearTimeout(c.rt); clearTimeout(c.ft); if (c.pc) c.pc.close();
  if (wake) { wake.release().catch(() => {}); wake = null; }
  if (call === c) { call = null; drawCall(); requestAnimationFrame(markRead); }
}
function hang() { const c = call; if (!c) return; if (c.id) api('call/' + c.id + '/end', { cid }).catch(() => {}); close(c); }
async function keepAwake() { try { if ((call||meeting) && navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); } catch (e) { /* desteklenmiyor */ } }

// ---------- Canlı bağlantı ----------
let es, last = 0, hiddenAt = 0, retry;
function connect() {
  if (!me) return;
  clearTimeout(retry); if (es) es.close();
  const s = es = new EventSource(ROOT+'api/events?cid=' + cid + '&last=' + last + '&v=' + (document.visibilityState === 'visible' ? 1 : 0));
  s.onopen = () => {
    if (!me || es !== s) return;
    const seen=roster;
    tool('room').then(d=>{if(es===s&&roster===seen)updateRoster(d);}).catch(()=>{});
    refreshBoard();refreshLocations();
    if (screen.n === 'chat') loadChat();
    load().catch(() => {});
  };
  s.onmessage = e => { if (s !== es) return; last = +e.lastEventId; const m = JSON.parse(e.data); on(m.type, m.data); };
  s.onerror = () => {
    if (s !== es || !me) return;
    s.close();
    retry = setTimeout(connect, 1500);
    api('me').catch(() => {});
  };
}
function on(t, d) {
  if (!me || t === 'fresh') return;
  else if(t==='updated')handleChange(d);
  else if(t==='typing')showTyping(d);
  else if(t==='board')refreshBoard();
  else if(t==='location')refreshLocations();
  else if(t==='urgent')urgent(d);
  else if(t==='roster')updateRoster(d);
  else if(t==='room-signal' && meeting?.id===d.id)meeting.peers.get(d.from)?.receive(d.signal);
  else if(t==='group-read')api('me').then(r=>{if(group){group.read=r.group.read;if(screen.n==='chat'&&screen.id===GROUP)drawLog();}}).catch(()=>{});
  else if (t === 'msg') push(d);
  else if (t === 'del') onDelete(d.id);
  else if (t === 'people') load().catch(() => {});
  else if (t === 'presence') { const p = person(d.id); if (p) { p.online = d.online; p.seen = d.seen; if (screen.n === 'home') home(); else if (screen.id === d.id && $('.st')) $('.st').textContent = statusText(p); } }
  else if (t === 'read') { const p = person(d.by); if (p) { p.read = d.id; if (screen.n === 'chat' && screen.id === d.by) drawLog(); } }
  else if (t === 'read-self') {
    const p = person(d.with);
    if (p) {
      p.readSelf = Math.max(p.readSelf || 0,d.id);
      if (!p.last || p.last.id <= d.id) p.unread = 0;
      if (screen.n === 'home') home();
    }
  }
  else if (t === 'ring') incoming(d);
  else if (t === 'ring-stop') { if (call && call.id === d.id && ['in','answering'].includes(call.state)) close(call); }
  else if (t === 'accepted') { const c = call; if (c && c.id === d.id) { c.state = 'live'; ringing(); keepAwake(); drawCall('Bağlanıyor'); c.q = c.q.then(() => peer(c)).then(() => offer(c)).catch(e => { if (call === c) { hang(); toast(e.message); } }); } }
  else if (t === 'signal') { const c = call; if (c && c.id === d.id) { if (!wake) keepAwake(); c.q = c.q.then(() => onSignal(c, d.signal)).catch(e => console.error(e)); } }
  else if (t === 'call-end') { const c = call; if (c && c.id === d.id) { if (c.caller) toast({ declined: 'Şu an açamıyor', noanswer: 'Cevap vermedi', lost: 'Bağlantı koptu' }[d.reason] || 'Görüşme bitti'); close(c); } }
  else if (t === 'logout') logout();
}
function logout() {
  if (!me) return;
  leaveMeeting(meeting,false);clearWatch();roster={users:[]};prefs={};preferencesKey='';applyPrefs();
  me = null; syncChat = null; loadVersion++;
  clearTimeout(retry); clearTimeout(syncTimer);
  if (es) es.close();
  if (call) close(call);
  finishRec(false).catch(()=>{});
  player.pause(); player.removeAttribute('src'); player.load(); playing = 0;
  hidePhoto(); document.querySelectorAll('.sheet').forEach(el => el.remove());
  people = []; msgs = []; group = null; gone = {}; screen = { n:'home' };
  history.replaceState(screen,'',ROOT);
  stop('Bu cihazın erişimi kapatıldı.',true);
}
document.addEventListener('visibilitychange', () => {
  if (!me) return; const v = document.visibilityState === 'visible';
  api('visible', { cid, visible: v }).catch(() => {});
  if (!v) { hiddenAt = Date.now(); return; }
  if (ac && ac.state !== 'running') ac.resume().catch(() => {});
  if (meeting || call && call.state === 'live') keepAwake();
  if (!es || es.readyState !== 1 || Date.now() - hiddenAt > 5000) connect();
  else { if (screen.n === 'chat') loadChat(); load().catch(() => {}); }
});
addEventListener('pagehide', () => { leaveMeeting(meeting); if (call && call.id && call.state !== 'in') api('call/' + call.id + '/end', { cid }).catch(() => {}); });

let loadVersion = 0;
async function load() {
  const version = ++loadVersion;
  const r = await api('me');
  if (version !== loadVersion) return;
  me = r.me; initPrefs(); people = r.people; vapid = r.vapid; gone = r.gone; backup = r.backup;
  group = Object.assign({ id: GROUP, name: 'Aile grubu', group: true }, r.group);
  if (screen.n === 'chat' && person(screen.id)) {
    const p = person(screen.id);
    if ($('.top .ava')) $('.top .ava').replaceWith(face(p));
    if ($('.who b')) $('.who b').textContent = p.name;
    if ($('.st')) $('.st').textContent = statusText(p);
    drawLog();
  }
  else if(screen.n==='hub')return;
  else if (!(screen.n === 'admin' && document.activeElement && document.activeElement.tagName === 'INPUT')) show(screen);
}
function passwordInput(label, current = false) {
  return h('input',{class:'field',type:'password',required:true,maxLength:128,
    name:current ? 'password' : 'new-password', autocomplete:current ? 'current-password' : 'new-password',
    placeholder:label, 'aria-label':label});
}
function passwordForm(token, dismiss) {
  const current = !token && me.passwordSet ? passwordInput('Mevcut şifre',true) : null;
  const next = passwordInput('Yeni şifre'), again = passwordInput('Yeni şifreyi tekrarlayın');
  again.name = 'repeat-password';
  const submit = h('button',{class:'btn',type:'submit'},'Şifreyi kaydet');
  const form = h('form',{class:'auth-form',onsubmit:act(async e => {
    e.preventDefault();
    if (next.value.trim().length < 8) throw new Error('Şifreniz en az 8 karakter olmalı.');
    if (next.value !== again.value) throw new Error('Şifreler aynı değil.');
    submit.disabled = true;
    try {
      if (token) {
        await api('password/reset',{token,password:next.value});
        stop('Şifreniz yenilendi. Yeni şifrenizle giriş yapın.',true);
      } else {
        await api('admin/password',{current:current?.value,password:next.value});
        dismiss(); await load(); await subscribe().catch(()=>{});
        toast('Şifreniz kaydedildi. Diğer oturumlar kapatıldı.');
      }
    } finally { submit.disabled = false; }
  })},h('h2',{},token ? 'Baba için yeni şifre' : 'Yönetici şifresi'),
  h('p',{class:'muted'},'En az 8 karakter kullanın. Şifreniz değişince diğer cihazlarda oturum kapanır.'),
  current,next,again,submit,h('button',{class:'btn line',type:'button',onclick:dismiss},'Vazgeç'));
  return form;
}
function passwordSheet() {
  const box = h('div',{class:'sheet'});
  box.append(h('div',{class:'sheetbox'},passwordForm(null,()=>box.remove())));
  document.body.append(box);
  box.querySelector('input').focus();
}
function stop(m, ask) {
  const input = passwordInput('Yönetici şifresi',true);
  const account=field('Üye kullanıcı adı');account.autocomplete='username';account.hidden=true;
  const title=h('h2',{},'Baba · Yönetici girişi');
  const mode=button('Üye girişi',()=>{
    account.hidden=!account.hidden;account.required=!account.hidden;account.value='';input.value='';
    forgot.hidden=!account.hidden;
    title.textContent=account.hidden?'Baba · Yönetici girişi':'Üye girişi';
    mode.textContent=account.hidden?'Üye girişi':'Yönetici girişi';
    input.placeholder=account.hidden?'Yönetici şifresi':'Üye şifresi';input.setAttribute('aria-label',input.placeholder);
    (account.hidden?input:account).focus();
  },'btn line');
  const enter = h('button',{class:'btn',type:'submit'},'Giriş yap');
  const status = h('p',{class:'muted',role:'status'},m);
  const forgot = h('button',{class:'forgot',type:'button',onclick:act(async () => {
    if (!confirm('Baba hesabı için Telegram’a şifre sıfırlama bağlantısı gönderilsin mi?')) return;
    forgot.disabled = true;
    try {
      await api('password/forgot',{});
      status.textContent='Bağlantı Telegram’a gönderildi. 10 dakika içinde açın.';
    } finally { forgot.disabled = false; }
  })},'Şifremi unuttum');
  app.replaceChildren(h('div',{class:'center auth'},h('img',{src:ROOT+'icon-192.png',width:88,height:88,alt:''}),
    h('h1',{},'Ailemiz'),status,
    ask && h('form',{class:'auth-form',onsubmit:act(async e => {
      e.preventDefault(); enter.disabled=true;
      try { await api('password/login',{account:account.value,password:input.value}); location.replace(ROOT); }
      finally { enter.disabled=false; }
    })},title,account,input,enter,forgot,mode),
    ask && h('p',{class:'muted'},'Aile üyeleri kişisel davet bağlantısıyla veya Baba’nın belirlediği kullanıcı adı ve şifreyle giriş yapabilir.')));
}
addEventListener('hashchange', () => { if (location.hash.startsWith('#sifre=')) location.reload(); });
async function boot() {
  const reset = /^#sifre=([\w-]{43})$/.exec(location.hash);
  if (reset) {
    history.replaceState(null,'',ROOT);
    app.replaceChildren(h('div',{class:'center auth'},h('h1',{},'Ailemiz'),passwordForm(reset[1],()=>location.replace(ROOT))));
    return;
  }
  if (!$('link[rel=manifest]')) document.head.append(h('link',{rel:'manifest',href:ROOT+'manifest.json'}));
  try {
    if (invite) { await api('login',{invite}); invite=''; history.replaceState(null,'',ROOT); }
    await load();
  } catch (e) {
    if (e.code === 401) {
      if (invite) history.replaceState(null,'',ROOT);
      return stop(invite ? e.message : '', true);
    }
    stop(e.message); return setTimeout(boot, 4000);
  }
  // Native Android uygulamasından gelen FCM token'ını kullanıcıya bağla; arama bildiriminden
  // gelindiyse ilgili aramayı otomatik aç.
  try {
    const qp = new URLSearchParams(location.search);
    const ft = qp.get('fcm'); if (ft) api('fcm', { token: ft }).catch(() => {});
    const an = qp.get('answer'); if (an) autoAnswer = an;
  } catch (e) { /* yok say */ }
  history.replaceState({ n: 'home' }, '', ROOT);
  connect();
  if ('serviceWorker' in navigator) { try { sw = await navigator.serviceWorker.register(ROOT+'sw.js'); await subscribe(); } catch (e) { console.error(e); } }
}

// ---------- Aile araçları ve cihaz tercihleri ----------
Object.assign(I,{
  house:'<path d="M3 11 12 3l9 8v10h-6v-7H9v7H3Z"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 11h18M8 16h3"/>',
  shop:'<path d="M2 4h3l3 12h11l3-9H6M10 20h.1M18 20h.1"/>',
  chart:'<path d="M4 3v17h17M9 16V9m5 7V5m5 11v-4"/>',
  pin:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  chat:'<path d="M4 18v3l5-3h8a5 5 0 0 0 5-5V8a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v5q0 3 2 5Z"/><path d="M7 9h10m-10 4h6"/>',
  search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  clip:'<path d="m8 13 7-7a3 3 0 0 1 4 4L9 20a5 5 0 0 1-7-7L13 2M6 15l8-8"/>',
  display:'<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  sos:'<path d="M11 4 2 20h20L13 4q-1-2-2 0Zm1 5v5m0 3h.01"/>',
  speaker:'<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>'
});
const button=(label,fn,cls='btn line',ic)=>h('button',{type:'button',class:cls,onclick:act(fn)},ic?svg(ic):null,label);
const field=(name,type='text',value='')=>h('input',{class:'field',type,value,'aria-label':name,placeholder:name,maxLength:120});
const hint=t=>h('p',{class:'muted'},t);
const bytes=n=>n>=1073741824?(n/1073741824).toFixed(1)+' GB':n>=1048576?(n/1048576).toFixed(1)+' MB':Math.ceil(n/1024)+' KB';
const stamp=t=>t?new Date(t).toLocaleString('tr-TR',{dateStyle:'medium',timeStyle:'short'}):'Önceki oturum';
const tool=(name,data)=>api('family/'+name,data);
const tones={bir:'Tek vuruş',iki:'Çift vuruş',ince:'İnce zil',derin:'Kalın zil',off:'Sessiz'};
let prefs={}, preferencesKey='', replyTo=null, editId=0, typingLast=0, typingTimer, activeShare, locationWatch, locationTimer, locationGeneration=0;
let meeting=null, roster={users:[]}, meetingPending=false;
function applyPrefs() {
  const e=document.documentElement;
  e.classList.toggle('night',!!prefs.night); e.classList.toggle('easy',!!prefs.easy);
  e.dataset.wall=prefs.wall || 'plain'; e.dataset.size=prefs.size || 'large';
  $('meta[name=theme-color]').content=prefs.night?'#10262c':'#FFF6E9';
}
function initPrefs() {
  const k=ROOT+'aile-'+me.id;
  if (preferencesKey===k) return;
  preferencesKey=k;
  try { prefs=JSON.parse(localStorage.getItem(k)||'{}'); } catch {prefs={};}
  applyPrefs();
}
function pref(key,value) {
  prefs[key]=value; applyPrefs();
  try {localStorage.setItem(preferencesKey,JSON.stringify(prefs));} catch {toast('Tercih yalnız bu sekmede geçerli');}
}
function sound(key,ring=false) {
  if (key==='off' || !ac || ac.state!=='running') return;
  const f=({ince:1050,derin:385})[key]||710;
  const count=key==='iki'?2:1;
  for(let n=0;n<count;n++) tone(f,n*.23,ring?.21:.16,ring?.25:.12);
}
function options(label,entries,current,change) {
  const select=h('select',{class:'field','aria-label':label,onchange:()=>change(select.value)},
    Object.entries(entries).map(([value,name])=>h('option',{value,selected:value===current},name)));
  return h('label',{class:'choice'},label,select);
}
function modal(title,render) {
  const box=h('div',{class:'sheet',role:'dialog','aria-label':title,'aria-modal':'true'});
  const close=()=>{box.remove();requestAnimationFrame(markRead);};
  const content=h('div',{class:'sheetbox'},h('div',{class:'between'},h('h2',{},title),button('Kapat',close,'textBtn')));
  content.append(...render(close).filter(Boolean)); box.append(content);
  box.onclick=e=>{if(e.target===box)close();};
  document.body.append(box);
  return box;
}
function nav() {
  const links=[['home','chat','Sohbetler'],['family','people','Ailem'],['history','phone','Aramalar'],['prefs','gear','Ayarlar']];
  return h('nav',{class:'tabs','aria-label':'Ana menü'},links.map(([id,ic,label])=>button(label,()=>{
    if (screen.n!=='hub' && id!=='home') go('hub',id);
    else {
      const state=id==='home'?{n:'home'}:{n:'hub',id};
      history.replaceState(state,''); show(state);
    }
  },(id==='home'&&screen.n==='home'||screen.id===id)?'here':'',ic)));
}
function settings() {
  const toggle=(label,k)=>h('label',{class:'between switch'},label,h('input',{type:'checkbox',checked:!!prefs[k],onchange:e=>pref(k,e.target.checked)}));
  return h('div',{class:'stack'},
    h('div',{class:'panel'},h('h2',{},'Görünüm'),toggle('Gece modu','night'),toggle('Sade görünüm','easy'),
      options('Yazı boyutu',{normal:'Normal',large:'Büyük',xl:'Çok büyük'},prefs.size||'large',v=>pref('size',v)),
      options('Sohbet duvar kâğıdı',{plain:'Düz',dots:'Puantiyeli',leaf:'Adaçayı',sky:'Gökyüzü'},prefs.wall||'plain',v=>pref('wall',v))),
    h('div',{class:'panel'},h('h2',{},'Sesler'),
      options('Gelen arama zili',{classic:'Klasik',...tones},prefs.ring||'classic',v=>{pref('ring',v);sound(v,true);}),
      hint('Uygulama açıkken çalacak mesaj seslerini kişi başına seçin. Arka planda telefonunuzun bildirim ayarları geçerlidir.'),
      [group,...people].map(p=>options(p.name,tones,prefs['tone'+p.id]||'bir',v=>{pref('tone'+p.id,v);sound(v);}))),
    button(me.admin?'Aileyi yönet':'Profil fotoğrafım',()=>go(me.admin?'admin':'card',me.id),'btn'),
    me.admin?button('Cihazlar ve depolama',()=>go('hub','devices')):null,
    button('Bu cihazdan çıkış yap',async()=>{
      if(!confirm('Bu cihazdaki oturum kapatılsın mı?'))return;
      await api('logout',{});location.replace(ROOT);
    }));
}
function quickActions() {
  return h('div',{class:'quick'},
    button('Eve vardım',()=>broadcast('arrived'),'arrive','house'),
    button('Acil yardım',()=>broadcast('sos'),'danger','sos'));
}
async function broadcast(action) {
  if (action==='sos' && !confirm('Aile üyelerine ve bağlı Telegram hesabına acil yardım isteği gönderilsin mi? Bu düğme acil servisleri aramaz.')) return;
  const m=await tool('broadcast',{action}); push(m);
  toast(action==='sos'?'Yardım isteği aile grubuna gönderildi.':'Eve vardığınız aile grubuna yazıldı.');
}
function urgent(d) {
  if (d.uid===me.id || Date.now()-d.at>600000) return;
  sound('iki',true);
  modal('Acil yardım isteği',close=>[h('b',{},nameOf(d.uid)+' yardım istiyor.'),hint(stamp(d.at)),
    button('Hemen ara',()=>{close();if(person(d.uid))startCall(person(d.uid),false);},'btn hot','phone'),
    button('Sohbeti aç',()=>{close();go('chat',d.uid);})]);
}
function roomLabel() {return roster.id?'Görüşmeye katıl ('+roster.users.length+')':'Grup görüntülü arama';}
function roomButton() {return button(roomLabel(),enterMeeting,'btn roomInvite','video');}
function familyPage() {
  return h('div',{class:'stack'},roomButton(),
    h('div',{class:'tools'},[['album','photo','Aile albümü'],['event','calendar','Takvim'],['shop','shop','Alışveriş'],['poll','chart','Anketler'],['map','pin','Canlı konum'],['group','chat','Aile grubu']].map(([key,ic,text])=>
      button(text,()=>key==='group'?go('chat',GROUP):go('hub',key),'tool',ic))),quickActions());
}
function hub() {
  const titles={family:'Ailem',history:'Aramalar',prefs:'Ayarlar',album:'Aile albümü',shop:'Alışveriş listesi',event:'Aile takvimi',poll:'Anketler',map:'Canlı konum',devices:'Cihazlar ve depolama'};
  const id=screen.id, body=h('div',{class:'scroll hub'});
  app.replaceChildren(header(titles[id]||'Ailemiz'),body,nav());
  if (id==='family') body.append(familyPage());
  else if(id==='prefs') body.append(settings());
  else if(id==='devices') showDashboard(body);
  else if(id==='map') locationPanel(body);
  else if(id==='album' || id==='history') collection(body,id==='album'?'album':'calls');
  else boardPanel(body,id);
}
function reportError(el,e) { if(el.isConnected) el.replaceChildren(hint(e.message),button('Tekrar dene',hub)); }
async function showDashboard(body) {
  try {
    const d=await api('admin/dashboard');
    if (!body.isConnected) return;
    const p=h('progress',{max:d.total,value:d.total-d.free});
    body.replaceChildren(h('div',{class:'stack'},
      h('div',{class:'panel'},h('h2',{},'Depolama'),p,
        hint(bytes(d.free)+' boş / '+bytes(d.total)+' disk'),
        h('p',{},'Medya '+bytes(d.media)+' · Veriler '+bytes(d.files)),h('p',{},'Yedekler '+bytes(d.backups)),
        hint((d.backup.ok?'Son yedek · ':'Yedekleme hatası · ')+(d.backup.at?stamp(d.backup.at):'Hazırlanıyor')),
        hint('Telegram '+(d.telegram?'bağlı':'bağlı değil')),button('Yedeği indir',downloadBackup)),
      h('div',{class:'between'},h('h2',{},'Oturumlar'),button('Yenile',()=>showDashboard(body),'textBtn')),
      d.devices.map(x=>h('div',{class:'panel'},h('b',{},nameOf(x.uid)+' · '+x.label),
        hint((x.current?'Bu cihaz':x.online?'Bağlı':'Çevrimdışı')+' · '+stamp(x.created)),
        x.current?null:button('Oturumu kapat',async()=>{if(confirm(nameOf(x.uid)+' için bu oturum kapatılsın mı?')){await api('admin/revoke',{device:x.id});showDashboard(body);}},'textBtn redText'))),
      h('h2',{},'Başarısız girişler'),d.failures.length?d.failures.map(x=>h('div',{class:'panel'},h('b',{},x.account+' · '+x.label),hint(stamp(x.at)))):hint('Başarısız giriş yok.')));
  } catch(e) {reportError(body,e);}
}
function memberPassword(p) {
  modal('Üye şifresi',close=>{
    const login=field('Kullanıcı adı','text',p.login||''), pass=passwordInput('Yeni üye şifresi'), again=passwordInput('Üye şifresini tekrarlayın');
    return [hint(p.name+' için 3–32 karakterlik kullanıcı adı ve en az 8 karakterli şifre belirleyin. Eski daveti ve oturumları kapanır.'),
      login,pass,again,button('Kaydet',async()=>{
        if(pass.value!==again.value) throw new Error('Şifreler aynı değil.');
        await api('admin/member-password',{id:p.id,login:login.value,password:pass.value}); close(); await load();toast('Üye şifresi kaydedildi.');
      },'btn')];
  });
}

// ---------- Ortak araçlar ----------
function calendarDay(item) {
  if (!item.annual) return item.date;
  const d=new Date(), yr=d.getFullYear(), md=item.date.slice(4);
  const today=new Date(yr,d.getMonth(),d.getDate());
  let y=yr;
  while (new Date(y+md+'T12:00:00')<today || new Date(y+md+'T12:00:00').getMonth()+1!==Number(md.slice(1,3))) y++;
  return y+md;
}
function boardPanel(body,kind) {
  const title=field(({shop:'Alınacak ürün',event:'Etkinlik adı',poll:'Anket sorusu'})[kind]);
  const now=new Date(), date=field('Etkinlik tarihi','date',new Date(now-now.getTimezoneOffset()*60000).toISOString().slice(0,10));
  const time=field('Saat (isteğe bağlı)','time'), annual=h('input',{type:'checkbox'});
  const choices=h('textarea',{class:'field',placeholder:'Her satıra bir seçenek yazın','aria-label':'Anket seçenekleri',rows:3});
  const list=h('div',{class:'stack',id:'sharedRows'}), submit=h('button',{class:'btn'},({shop:'Listeye ekle',poll:'Oylamayı başlat',event:'Takvime ekle'})[kind]);
  const form=h('form',{class:'panel',onsubmit:act(async e=>{
    e.preventDefault(); submit.disabled=true;
    try {
      await tool('board',{action:'add',kind,title:title.value,date:date.value,time:time.value,annual:annual.checked,options:choices.value.split('\n').map(x=>x.trim()).filter(Boolean)});
      title.value='';choices.value='';refreshBoard();
    } finally { submit.disabled=false; }
  })},title,kind==='event'?[h('label',{},'Tarih',date),h('label',{},'Saat',time),h('label',{class:'switch'},annual,' Her yıl tekrarla')]:null,
    kind==='poll'?[choices,hint('Herkes bir seçeneğe oy verebilir. Aynı seçeneğe tekrar dokunarak oyunuzu geri alabilirsiniz.')]:null,submit);
  body.append(form,list); refreshBoard();
}
async function refreshBoard() {
  const el=$('#sharedRows'); if (!el) return;
  const kind=screen.id;
  try {
    const rows=(await tool('board')).filter(r=>r.kind===kind); if(!el.isConnected)return;
    if(kind==='event') rows.sort((a,b)=>(calendarDay(a)+a.time).localeCompare(calendarDay(b)+b.time));
    if(kind==='shop') rows.sort((a,b)=>Number(!!a.bought)-Number(!!b.bought));
    if(!rows.length) return el.replaceChildren(hint('Henüz bir kayıt yok.'));
    el.replaceChildren(...rows.map(r=>{
      const change=async(action,values={})=>{await tool('board',{id:r.id,action,...values});refreshBoard();};
      const own=r.owner===me.id || me.admin, canEdit=own || kind==='shop';
      const total=Object.keys(r.votes||{}).length;
      return h('div',{class:'panel'},
        kind==='shop'?h('label',{class:'switch'},h('input',{type:'checkbox',checked:!!r.bought,onchange:act(e=>change('buy',{value:e.target.checked}))}),
          h(r.bought?'del':'strong',{},r.title)):h('b',{},r.title),
        kind==='event'?h('p',{},new Date(calendarDay(r)+'T12:00:00').toLocaleDateString('tr-TR',{dateStyle:'long'})+' '+r.time+(r.annual?' · Her yıl':'')):null,
        kind==='poll'?r.options.map((v,i)=>h('button',{class:'vote'+(r.votes[me.id]===i?' chosen':''),disabled:!!r.closed,onclick:act(()=>change('vote',{value:i}))},
          h('span',{},v),h('b',{},String(Object.values(r.votes).filter(val=>val===i).length)))):null,
        hint((kind==='poll'?(r.closed?'Kapandı · ':'')+total+' oy · ':'')+(r.bought?nameOf(r.bought)+' aldı':nameOf(r.owner)+' ekledi')),
        canEdit?h('div',{class:'rowBtns'},
          kind==='poll'&&!r.closed?button('Oylamayı bitir',()=>change('close'),'textBtn'):null,
          button('Düzenle',()=>{const title=prompt('Başlık',r.title);if(title)return change('rename',{title});},'textBtn'),
          button('Sil',()=>{if(confirm('Bu kayıt aile listesinden silinsin mi?'))return change('delete');},'textBtn redText')):null);
    }));
  } catch(e) {reportError(el,e);}
}

function clearWatch() {
  locationGeneration++;
  clearTimeout(locationTimer);
  if (locationWatch!=null) navigator.geolocation?.clearWatch(locationWatch);
  locationWatch=null;activeShare=null;
}
async function stopLocation() {
  const share=activeShare?.share;
  clearWatch();
  await tool('location',{action:'stop',share}); refreshLocations();
}
function startLocation(minutes) {
  if (!navigator.geolocation) throw new Error('Bu tarayıcı konumu desteklemiyor.');
  if (!confirm('Konumunuz '+minutes+' dakika boyunca bütün aile üyelerine gösterilsin mi? İstediğiniz an durdurabilirsiniz.')) return;
  clearWatch();
  const generation=locationGeneration;
  let last=0, pending=false;
  toast('Konum bekleniyor…');
  locationWatch=navigator.geolocation.watchPosition(async pos=>{
    if (generation!==locationGeneration || pending || Date.now()-last<4000) return;
    pending=true;
    try {
      const result=await tool('location',{action:activeShare?'move':'start',share:activeShare?.share,minutes,lat:pos.coords.latitude,lng:pos.coords.longitude});
      if (generation!==locationGeneration) {
        if(me)tool('location',{action:'stop',share:result.share}).catch(()=>{});
        return;
      }
      activeShare=result;last=Date.now();clearTimeout(locationTimer);
      locationTimer=setTimeout(clearWatch,Math.max(0,result.until-Date.now()));
      refreshLocations();
    } catch(e) {clearWatch();toast(e.message);}
    finally {pending=false;}
  },()=>{stopLocation().catch(()=>{});toast('Konum alınamadı. Konum iznini kontrol edin.');},{maximumAge:0,timeout:25000,enableHighAccuracy:true});
}
function locationPanel(body) {
  const mins=h('select',{class:'field','aria-label':'Paylaşım süresi'},[15,30,60].map(m=>h('option',{value:String(m)},m+' dakika')));
  body.append(h('div',{class:'panel'},hint('Yalnız aile üyeleri görebilir. Uygulama arka planda kalırsa konum güncellenmeyebilir. Son konum, süre bitince veya paylaşım durdurulunca kaldırılır.'),
    mins,button('Konumumu paylaş',()=>startLocation(+mins.value),'btn','pin'),button('Paylaşımı durdur',stopLocation,'textBtn redText')),
    h('div',{class:'stack',id:'locations'}));
  refreshLocations();
}
async function refreshLocations() {
  const list=$('#locations');if (!list)return;
  try {
    const rows=await tool('locations');
    if (!list.isConnected) return;
    list.replaceChildren(...rows.map(l=>h('div',{class:'panel'},h('b',{},nameOf(l.uid)),hint('Güncelleme '+hm(l.at)+' · Bitiş '+hm(l.until)),
      h('a',{class:'btn line',target:'_blank',rel:'noopener noreferrer',href:'https://www.openstreetmap.org/?mlat='+l.lat+'&mlon='+l.lng+'#map=16/'+l.lat+'/'+l.lng},'Haritada aç ↗'))));
    if(!rows.length) list.append(hint('Şu anda konum paylaşan yok.'));
  } catch(e){list.replaceChildren(hint(e.message));}
}
setInterval(()=>{if($('#locations'))refreshLocations();},15000);

// ---------- Sohbet işlemleri ----------
function description(m) {
  if (!m) return '';
  if (['text','sos','arrived'].includes(m.kind)) return m.body;
  return ({photo:'Fotoğraf',file:m.name||'Dosya',video:'Video',voice:'Sesli mesaj',deleted:'Mesaj silindi',meeting:'Grup görüşmesi',missed:'Cevapsız arama',call:'Görüşme',callme:'Beni arayın'})[m.kind] || '';
}
function composeState(m,editing=false) {
  editId=editing?m.id:0; replyTo=editing?null:m;
  const bar=$('.composeState'), area=$('.write textarea');
  if (!bar || !area) return;
  bar.hidden=!m;
  bar.replaceChildren();
  if (!m)return;
  bar.append(h('span',{},h('b',{},editing?'Düzenleniyor':nameOf(m.from)),h('small',{},description(m).slice(0,100))),
    button('İptal',()=>{if(editId){area.value='';area.dispatchEvent(new Event('input'));}composeState(null);},'textBtn'));
  if (editing) {area.value=m.body;area.dispatchEvent(new Event('input'));}
  area.focus();
}
function handleChange(m) {
  const other=m.to===GROUP||m.from===me.id ? m.to:m.from;
  const p=person(other); if(p?.last?.id===m.id)p.last=m;
  if (screen.n==='chat' && screen.id===other) {
    const i=msgs.findIndex(x=>x.id===m.id);
    if(i>=0)msgs[i]=m;
    if(syncChat) syncChat.changes.set(m.id,m);
    for(const x of msgs) if(x.reply===m.id && x.quote)x.quote.body=m.kind==='text'?m.body.slice(0,130):'';
    if (replyTo?.id===m.id) composeState(m);
    drawLog();
  }
  if (screen.n==='home') home();
}
function messageMenu(m) {
  modal('Mesaj seçenekleri',close=>{
    const change=async data=>{close();handleChange(await tool('update',{id:m.id,...data}));};
    const own=m.from===me.id;
    return [h('div',{class:'emojis'},['👍','❤️','😂','😮','😢','🙏','👏'].map(emoji=>
      button(emoji,()=>change({action:'react',emoji}),m.reactions?.[me.id]===emoji?'chosen':''))),
      m.reactions && hint(Object.entries(m.reactions).map(([id,icon])=>icon+' '+nameOf(id)).join(' · ')),
      button('Yanıtla',()=>{close();composeState(m);},'btn'),
      own && m.kind==='text' && button('Düzenle',()=>{close();composeState(m,true);}),
      button(m.pinned?'Sabitlemeyi kaldır':'Sabitle',()=>change({action:'pin',value:!m.pinned})),
      own&&['text','photo','video','file','voice'].includes(m.kind)&&button('Herkesten sil',async()=>{
        if (!confirm('Bu mesaj herkesten silinsin mi?'))return;
        close();await api('delete',{id:m.id});onDelete(m.id);
      },'btn hot')];
  });
}
function quoteEl(q) {
  return q ? button(nameOf(q.from)+' · '+description(q).slice(0,100),()=>jumpTo(q.id),'quote') : null;
}
function attachment(m) {
  const url=ROOT+'api/attachment/'+m.body;
  return m.kind==='video'?h('video',{src:url,controls:true,playsInline:true,preload:'metadata',onloadedmetadata:stick}):
    h('a',{class:'fileLink',href:url,download:m.name},svg('clip'),h('span',{},m.name,h('small',{},bytes(m.size))));
}
async function sendAttachment(f,to) {
  if (!f)return;
  if(f.size>50*1024*1024)throw new Error('En fazla 50 MB gönderebilirsiniz.');
  const reply=screen.n==='chat'?replyTo?.id:0;
  toast('Dosya gönderiliyor…');
  const m=await api('attachment?to='+to+'&name='+encodeURIComponent(f.name)+'&video='+(f.type.startsWith('video/')?1:0)+'&reply='+(reply||0),f,true);
  push(m); if(reply && replyTo?.id===reply)composeState(null);
  toast('Gönderildi');
}
async function jumpTo(id) {
  const current=screen;
  while(screen===current && msgs.length && msgs[0].id>id && !msgs.done) {
    const before=msgs[0].id;
    const part=await api('messages?with='+screen.id+'&before='+before);
    if (screen!==current || before!==msgs[0]?.id)return;
    msgs=part.concat(msgs);msgs.done=part.length<50;
  }
  if (screen!==current)return;
  atEnd=false;drawLog();
  const el=$('[data-mid="'+id+'"]'); if(!el)return toast('Mesaj bulunamadı.');
  el.scrollIntoView({block:'center'});el.classList.add('glow');setTimeout(()=>el.classList.remove('glow'),2000);
}
function findMessages() {
  modal('Sohbette ara',close=>{
    const input=field('Aranacak kelime','search'),results=h('div',{class:'results'});
    let version=0;
    async function run(pins,before,more) {
      if(!pins&&!input.value.trim())return toast('Aranacak kelimeyi yazın.');
      const v=++version;
      const rows=await tool('find?filter='+(pins?'pins':'text')+'&with='+screen.id+'&q='+encodeURIComponent(input.value.trim())+(before?'&before='+before:''));
      if(v!==version || !results.isConnected)return;
      if(!more)results.replaceChildren();else more.remove();
      if(!rows.length)results.append(hint(pins?'Sabitlenmiş mesaj yok.':'Mesaj bulunamadı.'));
      for(const m of rows)results.append(button(nameOf(m.from)+' · '+stamp(m.at)+'\n'+description(m).slice(0,150),()=>{close();return jumpTo(m.id);},'result'));
      if(rows.length===60)results.append(button('Daha eski sonuçlar',ev=>run(pins,rows.at(-1).id,ev.currentTarget)));
    }
    return [h('form',{onsubmit:act(e=>{e.preventDefault();return run(false);})},input,h('button',{class:'btn'},'Ara')),
      button('Sabitlenmiş mesajlar',()=>run(true)),results];
  });
}
function typing(mode,to=screen.id) {
  if (!me || !to || (mode && mode!=='voice' && Date.now()-typingLast<1400))return;
  typingLast=mode?Date.now():0;
  tool('typing',{to,mode}).catch(()=>{});
}
function showTyping(d) {
  if(d.uid===me.id || screen.n!=='chat' || screen.id!==(d.to===GROUP?GROUP:d.uid) || Date.now()-d.at>6000)return;
  const line=$('.st'),p=person(screen.id); if(!line||!p)return;
  clearTimeout(typingTimer);
  line.textContent=d.mode?(p.group?nameOf(d.uid)+' ':'')+(d.mode==='voice'?'Ses kaydediyor…':'Yazıyor…'):statusText(p);
  typingTimer=setTimeout(()=>{if(line.isConnected)line.textContent=statusText(p);},5000);
}
async function collection(body,filter,before) {
  const album=filter==='album';
  if (!before) {
    const pick=h('input',{type:'file',hidden:true,accept:'image/*,video/mp4,video/webm,video/quicktime',onchange:act(async()=>{
      const f=pick.files[0];pick.value='';if(!f)return;
      if (f.type.startsWith('image/')) push(await api('photo?to=aile',await shrink(f,1600),true)); else await sendAttachment(f,GROUP);
      if (body.isConnected) collection(body,filter);
    })});
    body.replaceChildren(...(album?[hint('Yalnızca aile grubuna gönderilen fotoğraf ve videolar burada görünür.'),pick,button('Gruba fotoğraf veya video ekle',()=>pick.click(),'btn','photo')]:[roomButton()]),h('div',{class:album?'collection album':'collection stack'}));
  }
  const list=body.querySelector('.collection');
  try {
    const batch=await tool('find?filter='+filter+(before?'&before='+before:''));
    if(!list?.isConnected)return;
    list.querySelector('.loadMore')?.remove();
    if(!before && !batch.length)list.append(hint(album?'Henüz fotoğraf veya video yok.':'Görüşme geçmişi boş.'));
    for(const m of batch) {
      if (album) {
        const photo=m.kind==='photo';
        list.append(h('figure',{},photo?h('button',{onclick:()=>modal(nameOf(m.from),()=>[h('img',{class:'preview',src:ROOT+'api/photo/'+m.body,alt:'Fotoğraf'})])},
          h('img',{loading:'lazy',src:ROOT+'api/photo/'+m.body,alt:'Fotoğraf'})):attachment(m),
          h('figcaption',{},nameOf(m.from)+' · '+new Date(m.at).toLocaleDateString('tr-TR'))));
      } else {
        const incoming=m.from!==me.id, id=m.kind==='meeting'?GROUP:incoming?m.from:m.to;
        const label=m.kind==='meeting'?'Grup görüşmesi':m.kind==='missed'?(incoming?'Cevapsız':'Yanıtlanmadı'):incoming?'Gelen':'Giden';
        list.append(h('button',{class:'row',disabled:!person(id),onclick:()=>go('chat',id)},svg(m.kind==='meeting'?'video':'phone'),
          h('div',{class:'who'},h('b',{},nameOf(id)),h('small',{},label+(m.kind==='missed'?'':' · '+ms(+m.body))+' · '+stamp(m.at)))));
      }
    }
    if(batch.length===60)list.append(button('Daha eskiler',()=>collection(body,filter,batch.at(-1).id),'btn line loadMore'));
  } catch(e){reportError(list,e);}
}

// Paylaşım için aynı görüntü kanalındaki kamerayı geçici olarak değiştir.
function displayStop(c) {
  c.display?.getTracks().forEach(t=>t.stop());
  c.display=null;
}
function refreshVideo(c) {
  if(c===call)drawCall();
  else if(c===meeting) {
    c.mine.srcObject=c.display||c.local;
    drawControls(c);
  }
}
async function shareDisplay(c) {
  if (c.switching || c.flipping) return;
  c.switching=true;
  const previous=c.display;
  const camera=c.local.getVideoTracks()[0];
  let chosen;
  try {
    if(!previous)chosen=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
    if (c!==call && c!==meeting) {chosen?.getTracks().forEach(t=>t.stop());return;}
    c.display=chosen||null;
    const track=chosen?chosen.getVideoTracks()[0]:camera;
    const peers=c.peers?[...c.peers.values()].map(v=>v.pc):[c.pc];
    await Promise.all(peers.map(pc=>pc?.getSenders().find(s=>s.track?.kind==='video')?.replaceTrack(track)));
    if(chosen)track.onended=()=>{if(c.display===chosen)shareDisplay(c).catch(e=>toast(e.message));};
  } catch(e) {
    displayStop(c);
    const peers=c.peers?[...c.peers.values()].map(v=>v.pc):[c.pc];
    await Promise.allSettled(peers.map(pc=>pc?.getSenders().find(s=>s.track?.kind==='video')?.replaceTrack(camera)));
    if(e.name!=='NotAllowedError')throw new Error('Ekran paylaşılamadı. Kamera görüntüsüne dönüldü.');
  } finally {
    previous?.getTracks().forEach(t=>t.stop());
    c.switching=false;
    refreshVideo(c);
  }
}
const roomApi=(action,c,extra)=>tool('room',{action,cid,id:c.id,...extra});
function drawControls(c) {
  const a=c.local.getAudioTracks()[0],v=c.local.getVideoTracks()[0];
  const toggle=(track,title,ic)=>button(title+(track.enabled?' kapat':' aç'),()=>{track.enabled=!track.enabled;drawControls(c);},track.enabled?'':'off',ic);
  c.actions.replaceChildren(...[a&&toggle(a,'Sesi','mic'),
    nativeAudio&&button('Hoparlör',()=>{setSpeaker(c,!c.speaker);drawControls(c);},c.speaker?'off':'','speaker'),
    v&&!c.display&&toggle(v,'Kamerayı','video'),
    v&&navigator.mediaDevices.getDisplayMedia&&button(c.display?'Paylaşımı bitir':'Ekran paylaş',()=>shareDisplay(c),'','display'),
    button('Ayrıl',()=>leaveMeeting(c),'red','end')].filter(Boolean));
}
function meetingTile(c,uid) {
  const mine=uid===me.id;
  const video=h('video',{muted:mine,autoplay:true,playsInline:true});
  if(mine)video.setAttribute('muted','');
  const label=h('span',{},nameOf(uid));
  const tile=h('div',{class:'meetingTile'},video,label);
  c.grid.append(tile);
  return {tile,label,video};
}
function removePeer(c,id) {
  const entry=c.peers.get(id); if(!entry)return;
  c.peers.delete(id);clearTimeout(entry.timer);entry.pc.close();entry.tile.remove();
}
function makePeer(c,id) {
  const pc=new RTCPeerConnection({iceServers:c.ice});
  const e={...meetingTile(c,id),pc,q:Promise.resolve(),candidates:[]};
  c.peers.set(id,e);
  const send=signal=>roomApi('signal',c,{to:id,signal});
  const leader=me.id<id;
  e.queue=fn=>{e.q=e.q.then(()=>{if(c.peers.get(id)===e)return fn();}).catch(()=>{
    if(c.peers.get(id)===e)e.label.textContent=nameOf(id)+' · Bağlanamadı';
  });};
  const offer=restart=>e.queue(async()=>{
    if(pc.signalingState!=='stable')return;
    await pc.setLocalDescription(await pc.createOffer({iceRestart:restart}));
    await send({sdp:pc.localDescription});
  });
  for (const t of c.local.getTracks()) {
    const track=t.kind==='video' && c.display ? c.display.getVideoTracks()[0]:t;
    pc.addTrack(track,c.local);
  }
  if(leader&&!c.local.getVideoTracks().length)pc.addTransceiver('video',{direction:'recvonly'});
  pc.ontrack=ev=>{
    if(e.video.srcObject===ev.streams[0])return;
    e.video.srcObject=ev.streams[0];
    e.video.play().catch(()=>{e.video.controls=true;});
  };
  pc.onicecandidate=ev=>{if(ev.candidate)send({cand:ev.candidate}).catch(()=>{});};
  pc.onconnectionstatechange=()=>{
    if(c.peers.get(id)!==e)return;
    const s=pc.connectionState;
    clearTimeout(e.timer);
    e.label.textContent=nameOf(id)+(s==='connected'?'':' · Bağlanıyor…');
    if(leader && ['failed','disconnected'].includes(s))e.timer=setTimeout(()=>offer(true),4000);
  };
  e.receive=s=>e.queue(async()=>{
    if(s.sdp) {
      await pc.setRemoteDescription(s.sdp);
      while(e.candidates.length)await pc.addIceCandidate(e.candidates.shift());
      if(s.sdp.type==='offer') {
        await pc.setLocalDescription(await pc.createAnswer());
        await send({sdp:pc.localDescription});
      }
    } else if(s.cand) {
      if(pc.remoteDescription)await pc.addIceCandidate(s.cand);
      else e.candidates.push(s.cand);
    }
  });
  if(leader)offer(false);
}
function updateRoster(d) {
  if(!me)return;
  const prev=roster;
  roster=d;
  if(screen.n==='home' && !!prev.id!==!!roster.id)home();
  document.querySelectorAll('.roomInvite').forEach(b=>b.replaceChildren(svg('video'),roomLabel()));
  const c=meeting;
  if(!c) {
    if(d.id && prev.id!==d.id && !d.users.includes(me.id)) toast('Aile görüşmesi başladı. Ailem sekmesinden katılabilirsiniz.');
    return;
  }
  if(!d.users.includes(me.id) || (c.id && d.id!==c.id)) {
    if(c.joined)leaveMeeting(c,false);
    return;
  }
  c.id=d.id; c.joined=true;
  for(const id of c.peers.keys())if(!d.users.includes(id))removePeer(c,id);
  for(const id of d.users)if(id!==me.id&&!c.peers.has(id))makePeer(c,id);
  c.title.textContent=d.users.length>1?'Aile görüşmesi · '+d.users.length+' kişi':'Aile üyeleri bekleniyor…';
}
async function enterMeeting() {
  if(call || meeting || meetingPending)throw new Error('Önce görüşmeyi bitirin.');
  meetingPending=true; finishRec(false);player.pause();
  const c={id:roster.id,peers:new Map(),grid:h('div',{class:'meetingGrid'}),title:h('b'),actions:h('div',{class:'meetingActions'})};
  const self=me;
  try {
    c.local=await media(true); c.ice=await api('ice');
    if(me!==self || call) return stopLocal(c);
    meeting=c;
    c.speaker=true; callAudio.start(true); // grup görüşmesi görüntülü: hoparlör
    c.mine=meetingTile(c,me.id).video;c.mine.srcObject=c.local;
    drawControls(c);
    c.title.textContent='Katılıyorsunuz…';
    const el=$('#meeting');
    el.replaceChildren(c.title,c.grid,c.actions);el.hidden=false;
    const r=await roomApi('join',c);
    if(meeting!==c) {c.id=r.id;roomApi('leave',c).catch(()=>{});return;}
    if(!c.joined)updateRoster(r);
    keepAwake();
  } catch(e) {
    if(meeting===c)leaveMeeting(c);else stopLocal(c);
    throw e;
  } finally {meetingPending=false;}
}
function leaveMeeting(c,notify=true) {
  if(!c || meeting!==c)return;
  meeting=null; callAudio.stop();
  if(notify&&c.id)roomApi('leave',c).catch(()=>{});
  for(const id of c.peers.keys())removePeer(c,id);
  stopLocal(c);displayStop(c);
  const el=$('#meeting');el.replaceChildren();el.hidden=true;
  if(wake){wake.release().catch(()=>{});wake=null;}
  requestAnimationFrame(markRead);
}

boot();
})();
