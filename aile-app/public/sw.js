self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
const root = () => self.registration.scope;
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch (x) { /* boş */ }
  const call = d.kind === 'call';
  const opts = {
    body: d.body || '', tag: d.tag, renotify: !!d.tag,
    icon: root() + 'icon-192.png', badge: root() + 'icon-192.png',
    requireInteraction: call || d.tag === 'call' || (d.tag && d.tag.startsWith('sos')),
    vibrate: call ? [500, 300, 500, 300, 500, 300, 500] : [400, 200, 400, 200, 400],
    silent: false, data: d
  };
  if (call) opts.actions = [{ action: 'ac', title: 'Aç' }, { action: 'red', title: 'Reddet' }];
  e.waitUntil(self.registration.showNotification(d.title || 'Ailemiz', opts));
});
self.addEventListener('notificationclick', e => {
  const d = e.notification.data || {};
  e.notification.close();
  if (e.action === 'red' && d.call) {
    e.waitUntil(fetch(root() + 'api/call/' + d.call + '/end', { method: 'POST', headers: { 'X-Aile': '1', 'Content-Type': 'application/json' }, credentials: 'include', body: '{}' }).catch(() => {}));
    return;
  }
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    const w = l.find(w => w.url.startsWith(root()));
    return w ? w.focus() : self.clients.openWindow(root());
  }));
});
