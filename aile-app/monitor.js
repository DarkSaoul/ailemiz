'use strict';
// Uygulamadan ayrı çalışan sağlık denetimi. Konuşmaları ve kullanıcı verilerini okumaz.
const path = require('node:path');
const {telegram} = require('./auth');
function checker(check, notify) {
  let misses=0, reported=false;
  return async ()=>{
    let ok=false;
    try { ok=await check(); } catch {}
    misses=ok?0:misses+1;
    const down=misses>=3;
    if (!ok && !down || reported===down) return;
    if (await notify(down?'Uygulama üç denetimdir yanıt vermiyor.':'Uygulama yeniden çalışıyor.')) reported=down;
  };
}
if(require.main===module) {
  const bot=telegram(process.env.DATA_DIR || path.join(__dirname,'data'));
  const site=process.env.ORIGIN?.replace(/\/$/,'');
  const endpoint=process.env.HEALTH_URL || 'http://127.0.0.1:'+(process.env.PORT||3917)+'/health';
  const check=checker(async()=>{
    const r=await fetch(endpoint,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
    return r.ok && (await r.json()).ok===1;
  },text=>bot.alert(text+'\n'+(site?site+'/':'Ev ağı')));
  async function run() {
    try { await check(); } catch { console.error('Sağlık uyarısı iletilemedi.'); }
    setTimeout(run,60000);
  }
  run();
}
module.exports={checker};
