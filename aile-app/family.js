'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

module.exports = function family(ctx) {
  const {store, clients, Err, emit, emitAll, sendTo, emitMessage, user, state, busy, notify, addMessage, deliver, alert, photos} = ctx;
  const db = store.db, group = 'aile';
  const random = () => crypto.randomBytes(12).toString('base64url');
  const demand = (yes,msg='Geçersiz işlem',status=400) => { if (!yes) throw new Err(status,msg); };
  function clean(text,max=200) {
    demand(typeof text==='string' && text.trim() && text.trim().length<=max,'Metni kontrol edin');
    return text.trim();
  }
  function accessible(m,id) { return m && (m.to===group || m.to===id || m.from===id); }
  function same(m,from,to) { return m && (to===group ? m.to===group : (m.from===from && m.to===to)||(m.from===to && m.to===from)); }
  function expand(m) {
    if (m?.reply) {
      const old=store.get(m.reply);
      if (same(old,m.from,m.to)) m.quote={id:old.id,from:old.from,kind:old.kind,body:old.kind==='text' ? old.body.slice(0,130) : ''};
    }
    return m;
  }
  function quote(id,from,to) {
    if (!id) return {};
    const old=store.get(id);
    demand(same(old,from,to) && old.kind!=='deleted','Yanıtlanan mesaj bulunamadı');
    return {reply:id};
  }
  function update(me,b) {
    const m=store.get(b.id);
    demand(accessible(m,me.id) && m.kind!=='deleted','Mesaj bulunamadı',404);
    const change={};
    if (b.action==='edit') {
      demand(m.from===me.id && m.kind==='text','Yalnızca kendi yazınızı değiştirebilirsiniz',403);
      m.body=clean(b.text,4000); change.edited=Date.now();
    } else if (b.action==='pin') {
      change.pinned=!!b.value;
    } else {
      demand(b.action==='react' && ['👍','❤️','😂','😮','😢','🙏','👏'].includes(b.emoji));
      const r={...m.reactions};
      if (r[me.id]===b.emoji) delete r[me.id]; else r[me.id]=b.emoji;
      change.reactions=r;
    }
    const changed=expand(store.update(m,change));
    emitMessage(m,'updated',changed);
    return changed;
  }

  function attach(req,res,me,id) {
    const m=store.attachment(id);
    demand(/^[\w-]{22}$/.test(id) && accessible(m,me.id),'Dosya bulunamadı',404);
    const file=path.join(photos,id), size=fs.statSync(file).size;
    const video=m.kind==='video';
    const headers={'Content-Type':video ? m.mime : 'application/octet-stream',
      'Cache-Control':'private, no-store','Accept-Ranges':'bytes',
      'Content-Disposition':(video?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(m.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16))};
    const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let start=0,end=size-1;
    if (range) {
      start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]));
      if (range[1] && range[2]) end=Math.min(end,Number(range[2]));
      if (start>end) { res.writeHead(416,{'Content-Range':'bytes */'+size}); res.end(); return; }
      headers['Content-Range']='bytes '+start+'-'+end+'/'+size;
    }
    headers['Content-Length']=end-start+1;
    res.writeHead(range?206:200,headers);
    const stream=fs.createReadStream(file,{start,end});
    stream.on('error',()=>res.destroy()); res.on('close',()=>stream.destroy()); stream.pipe(res);
  }
  function upload(me,to,buf,q) {
    demand(buf.length,'Boş dosya gönderilemez');
    const name=clean(q.get('name'),180).replace(/[\x00-\x1f\\/]/g,'_');
    const mime=buf.toString('latin1',4,8)==='ftyp' ? 'video/mp4' : buf.subarray(0,4).toString('hex')==='1a45dfa3' ? 'video/webm' : '';
    const video=q.get('video')==='1';
    demand(!video || mime,'MP4, MOV veya WebM videosu seçin');
    const meta={name,size:buf.length,mime:video ? mime : 'application/octet-stream',...quote(Number(q.get('reply')),me.id,to.id)};
    return deliver(me,to,video?'video':'file',ctx.saveMedia(buf),video?'Video gönderdi':'Dosya gönderdi',meta);
  }

  const rows=db.prepare('SELECT * FROM family ORDER BY id DESC');
  const one=db.prepare('SELECT * FROM family WHERE id=?');
  const board=()=>rows.all().map(({info,...m})=>({...m,...JSON.parse(info)}));
  function writeBoard(me,b) {
    const {action,kind}=b;
    if (action==='add') {
      demand(['shop','event','poll'].includes(kind));
      const data={title:clean(b.title,120),at:Date.now()};
      if (kind==='event') {
        demand(/^\d{4}-\d\d-\d\d$/.test(b.date) && new Date(b.date+'T12:00:00Z').toJSON()?.slice(0,10)===b.date);
        demand(!b.time || /^([01]\d|2[0-3]):[0-5]\d$/.test(b.time));
        Object.assign(data,{date:b.date,time:b.time||'',annual:!!b.annual});
      }
      if (kind==='poll') {
        demand(Array.isArray(b.options) && b.options.length>=2 && b.options.length<=8,'2 ile 8 arasında seçenek ekleyin');
        data.options=[...new Set(b.options.map(s=>clean(s,70)))]; data.votes={};
        demand(data.options.length>=2,'Farklı seçenekler ekleyin');
      }
      db.prepare('INSERT INTO family(kind,owner,info) VALUES(?,?,?)').run(kind,me.id,JSON.stringify(data));
    } else {
      demand(Number.isSafeInteger(b.id));
      const row=one.get(b.id); demand(row,'Kayıt bulunamadı',404);
      const info=JSON.parse(row.info), owner=row.owner===me.id || me.admin;
      if (action==='delete') {
        demand(owner || row.kind==='shop','Yetkiniz yok',403);
        db.prepare('DELETE FROM family WHERE id=?').run(b.id);
      } else {
        if (action==='buy' && row.kind==='shop') info.bought=b.value ? me.id : null;
        else if (action==='vote' && row.kind==='poll' && !info.closed) {
          demand(Number.isInteger(b.value) && typeof info.options[b.value]==='string');
          if (info.votes[me.id]===b.value) delete info.votes[me.id]; else info.votes[me.id]=b.value;
        } else if (action==='close' && row.kind==='poll' && owner) info.closed=true;
        else if (action==='rename' && (owner || row.kind==='shop')) info.title=clean(b.title,120);
        else throw new Err(403,'Bu işlem yapılamıyor');
        db.prepare('UPDATE family SET info=? WHERE id=?').run(JSON.stringify(info),b.id);
      }
    }
    emitAll('board',{}); return {ok:true};
  }

  // Konumlar diske veya tekrar gönderilen olaylara yazılmaz.
  const locations=new Map(), limits=new Map();
  function location(me,b,key) {
    const now=Date.now(), prev=locations.get(me.id);
    if (b.action==='stop') {
      if (prev && (!b.share || b.share===prev.share)) locations.delete(me.id);
    } else {
      demand(Number.isFinite(b.lat) && Number.isFinite(b.lng) && Math.abs(b.lat)<=90 && Math.abs(b.lng)<=180);
      const start=b.action==='start';
      if (start) demand([15,30,60].includes(b.minutes));
      else demand(b.action==='move' && prev && prev.key===key && prev.share===b.share && prev.until>now,'Konum paylaşımı sona erdi',410);
      const share=start ? random() : prev.share;
      locations.set(me.id,{uid:me.id,lat:b.lat,lng:b.lng,at:now,until:start?now+b.minutes*60000:prev.until,key,share});
    }
    emitAll('location',{});
    const own=locations.get(me.id);
    return {share:own?.share,until:own?.until};
  }
  function clearLocations() {
    for (const [uid,l] of locations) {
      if (l.until<=Date.now() || state().sessions[l.key]!==uid) {
        locations.delete(uid); emitAll('location',{});
      }
    }
  }
  function broadcast(me,action) {
    demand(['sos','arrived'].includes(action));
    const key=me.id+action;
    demand((limits.get(key)||0)<Date.now(),'Biraz önce haber verdiniz',429);
    limits.set(key,Date.now()+30000);
    const sos=action==='sos', body=sos?'Acil yardım istiyorum. Lütfen hemen beni arayın!':'Eve vardım.';
    const m=addMessage(me.id,group,action,body);
    state().users.filter(u=>u.id!==me.id).forEach(u=>{
      if (sos || !ctx.online(u.id)) notify(u.id,{title:me.name,body,tag:action+me.id},sos?600:3600);
    });
    if (sos) { emitAll('urgent',{uid:me.id,at:m.at}); alert(me.name+' aileden acil yardım istedi. Lütfen hemen arayın.'); }
    return m;
  }

  // Aynı anda aile başına bir görüntülü oda. Her cihazın bağlantısı kendi oturumuna bağlı.
  const seats=new Map();
  let roomId=null, start=0, host=null;
  const roster=()=>({id:roomId,users:[...seats.keys()],start});
  function leave(uid) {
    if (!seats.delete(uid)) return;
    if (!seats.size) {
      roomId=null;
      try { addMessage(host,group,'meeting',String(Math.round((Date.now()-start)/1000))); }
      catch { console.error('Grup görüşmesi geçmişe eklenemedi'); }
      host=null;start=0;
    }
    emitAll('roster',roster());
  }
  function room(me,b,key) {
    const c=clients.get(b.cid), mine=seats.get(me.id);
    demand(c && c.uid===me.id && c.key===key,'Canlı bağlantı bekleniyor',409);
    if (b.action==='join') {
      demand(!mine || mine===b.cid,'Başka bir cihazdan katıldınız',409);
      demand(!busy(me.id) || mine,'Önce görüşmeyi bitirin',409);
      demand(!b.id || b.id===roomId,'Görüşme sona erdi',409);
      if (!roomId) {
        roomId=random(); start=Date.now(); host=me.id;
        state().users.filter(u=>u.id!==me.id && !ctx.online(u.id)).forEach(u=>notify(u.id,{title:me.name,body:'Aile görüntülü görüşmesi başladı',tag:'room'},60));
      }
      seats.set(me.id,b.cid); emitAll('roster',roster());
    } else {
      demand(roomId && b.id===roomId && mine===b.cid,'Görüşme kapandı',409);
      if (b.action==='leave') leave(me.id);
      else {
        demand(b.action==='signal' && b.to!==me.id && b.signal && typeof b.signal==='object');
        const target=clients.get(seats.get(b.to));
        demand(target,'Kişi görüşmeden ayrıldı',404);
        sendTo(target,'room-signal',{id:roomId,from:me.id,signal:b.signal});
      }
    }
    return roster();
  }
  function prune() {
    clearLocations();
    for (const [uid,cid] of seats) {
      const c=clients.get(cid);
      if (!c || (!c.res && Date.now()-c.gone>30000) || state().sessions[c.key]!==uid) leave(uid);
    }
  }
  setInterval(prune,4000).unref();
  function get(route,q,me) {
    if (route==='board') return board();
    if (route==='room') return roster();
    if (route==='locations') { clearLocations(); return [...locations.values()].map(({key,share,...x})=>x); }
    if (route==='find') {
      const id=q.get('with'), filter=q.get('filter');
      if (!['album','calls'].includes(filter)) demand(id===group || !!user(id));
      const before=Number(q.get('before')||Number.MAX_SAFE_INTEGER); demand(Number.isSafeInteger(before));
      return store.matches(me.id,id,filter,(q.get('q')||'').slice(0,100),before).map(expand);
    }
    throw new Err(404,'Bulunamadı');
  }
  function post(route,me,b,key) {
    if (route==='board') return writeBoard(me,b);
    if (route==='update') return update(me,b);
    if (route==='location') return location(me,b,key);
    if (route==='broadcast') return broadcast(me,b.action);
    if (route==='room') return room(me,b,key);
    if (route==='typing') {
      demand(b.to===group || user(b.to));
      const status={uid:me.id,to:b.to,mode:['voice','text'].includes(b.mode)?b.mode:'',at:Date.now()};
      if (b.to===group) emitAll('typing',status); else emit(b.to,'typing',status);
      return {ok:true};
    }
    throw new Err(404,'Bulunamadı');
  }
  return {get,post,attach,upload,expand,quote,prune,inside:id=>seats.has(id)};
};
