// ArtenQuest Service Worker: macht die App installierbar und zeigt ohne Netz eine freundliche Seite.
// Bewusst ohne Zwischenspeicher fuer App-Dateien, damit Updates sofort ankommen.
const OFFLINE = `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ArtenQuest offline</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#13153a;color:#fff;font:18px system-ui,sans-serif;text-align:center;padding:24px">
<div><div style="font-size:56px">🌿</div><h1 style="font-size:26px">Gerade kein Internet</h1><p>ArtenQuest braucht eine Verbindung. Prüfe WLAN oder mobile Daten.</p>
<button onclick="location.reload()" style="font:700 18px system-ui;padding:12px 22px;border:0;border-radius:14px;background:#ffcf33;color:#2a1a00">Nochmal versuchen</button></div></body></html>`;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
