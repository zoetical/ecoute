// Minimal service worker: makes the site installable on Android Chrome (one-tap "install").
// Only page navigations pass through; video, API and data requests go straight to the network.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<p style="font:16px/1.6 system-ui;padding:60px 24px;text-align:center;color:#5a4836;background:#f1e8dc">网络断开了<br>连上网再打开 Écoute</p>',
    { headers: { 'content-type': 'text/html; charset=utf-8' } })));
});
