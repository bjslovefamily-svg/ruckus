// Keeps a copy of the app so pass-the-phone games work offline. Change the name when the file list changes.
const NAME='ruckus-8',FILES=['/','/manifest.json','/figtree.woff2','/figtree-ext.woff2','/qrcode.min.js','/icon-192.png?v=3'];
self.addEventListener('install',e=>e.waitUntil(caches.open(NAME).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==NAME).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/')||u.pathname.endsWith('.apk'))return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok&&!u.search){const k=r.clone();e.waitUntil(caches.open(NAME).then(c=>c.put(e.request,k)))}return r}).catch(async()=>await caches.match(e.request)||(e.request.mode==='navigate'&&await caches.match('/'))||Response.error()));
});
