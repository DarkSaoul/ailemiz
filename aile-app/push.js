'use strict';
// Web Push (RFC 8291 + VAPID). Ek paket gerektirmez.
const crypto = require('crypto');
const https = require('https');

const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();

function createVapid() {
  const k = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  return { publicKey: b64u(k.publicKey.slice(-65)), privatePem: k.privateKey };
}

function encrypt(plain, p256dh, auth, fixed) {
  const ua = unb64u(p256dh);
  const ecdh = crypto.createECDH('prime256v1');
  if (fixed) ecdh.setPrivateKey(fixed.priv); else ecdh.generateKeys();
  const as = ecdh.getPublicKey();
  const salt = fixed ? fixed.salt : crypto.randomBytes(16);
  const one = Buffer.from([1]);
  const prkKey = hmac(unb64u(auth), ecdh.computeSecret(ua));
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as, one]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), one])).slice(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), one])).slice(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(plain), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096, 0);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, body]);
}

function vapidHeader(endpoint, vapid, subject) {
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const pay = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  const sig = crypto.createSign('SHA256').update(head + '.' + pay).sign({ key: vapid.privatePem, dsaEncoding: 'ieee-p1363' });
  return 'vapid t=' + head + '.' + pay + '.' + b64u(sig) + ', k=' + vapid.publicKey;
}

// Yalnızca bilinen bildirim servislerine istek atılır.
const HOSTS = /(^|\.)(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
function validSub(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol === 'https:' && !u.port && HOSTS.test(u.hostname) &&
      unb64u(s.keys.p256dh).length === 65 && unb64u(s.keys.auth).length === 16;
  } catch (e) { return false; }
}

function send(sub, payload, vapid, subject, ttl) {
  return new Promise(resolve => {
    let body, req;
    try {
      body = encrypt(JSON.stringify(payload), sub.keys.p256dh, sub.keys.auth);
      req = https.request(sub.endpoint, {
        method: 'POST', timeout: 10000,
        headers: {
          Authorization: vapidHeader(sub.endpoint, vapid, subject), 'Content-Encoding': 'aes128gcm',
          'Content-Type': 'application/octet-stream', 'Content-Length': body.length, TTL: String(ttl), Urgency: 'high'
        }
      }, r => { r.resume(); resolve(r.statusCode); });
    } catch (e) { return resolve(0); }
    req.on('error', () => resolve(0));
    req.on('timeout', () => req.destroy());
    req.end(body);
  });
}
module.exports = { createVapid, encrypt, send, validSub, unb64u, b64u, vapidHeader };
