'use strict';
// Firebase Cloud Messaging HTTP v1 gönderimi. Ek paket gerektirmez.
// Servis hesabı JSON'u FCM_SA ortam değişkenindeki yoldan okunur.
const fs = require('fs');
const https = require('https');
const crypto = require('crypto');

let sa = null;
try { if (process.env.FCM_SA) sa = JSON.parse(fs.readFileSync(process.env.FCM_SA, 'utf8')); }
catch (e) { console.error('FCM servis hesabı okunamadı:', e.message); }

const enabled = () => !!(sa && sa.client_email && sa.private_key && sa.project_id);
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let token = { value: '', exp: 0 };
function accessToken() {
  return new Promise((resolve, reject) => {
    if (token.value && Date.now() < token.exp - 60000) return resolve(token.value);
    const now = Math.floor(Date.now() / 1000);
    const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claim = b64u(JSON.stringify({
      iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600
    }));
    const sig = b64u(crypto.createSign('RSA-SHA256').update(head + '.' + claim).sign(sa.private_key));
    const body = 'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=' + head + '.' + claim + '.' + sig;
    const req = https.request('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) }
    }, r => {
      let d = ''; r.on('data', c => d += c); r.on('end', () => {
        try { const j = JSON.parse(d); if (j.access_token) { token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 }; resolve(token.value); } else reject(new Error(d)); }
        catch (e) { reject(e); }
      });
    });
    req.on('error', reject); req.end(body);
  });
}

// data: yalnızca string değerler. notif (isteğe bağlı): {title, body, channel} — verilirse
// FCM bir "notification" bloğu da gönderir; böylece uygulama KAPALI/arka planda olsa bile
// bildirimi sistem gösterir (veri yalnızca uygulama açıkken onMessageReceived'a ulaşır).
// Döner: HTTP kodu (404/410 => token geçersiz, silinmeli).
function send(fcmToken, data, notif) {
  return accessToken().then(at => new Promise(resolve => {
    const message = {
      token: fcmToken,
      data: data,
      android: { priority: 'high' }
    };
    if (notif) {
      message.notification = { title: notif.title, body: notif.body };
      message.android.notification = { channel_id: notif.channel || 'messages', sound: 'default' };
    }
    const payload = JSON.stringify({ message });
    const req = https.request('https://fcm.googleapis.com/v1/projects/' + sa.project_id + '/messages:send', {
      method: 'POST', timeout: 10000,
      headers: { Authorization: 'Bearer ' + at, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
    }, r => { r.resume(); resolve(r.statusCode); });
    req.on('error', () => resolve(0));
    req.on('timeout', () => req.destroy());
    req.end(payload);
  })).catch(() => 0);
}

module.exports = { enabled, send };
