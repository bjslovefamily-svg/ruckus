// Keeps a copy of the app so pass-the-phone games work offline. Change the name when the file list changes.
const NAME='ruckus-9',FILES=['/','/manifest.json','/figtree.woff2','/figtree-ext.woff2','/qrcode.min.js','/icon-192.png?v=3','/dice.webp'];
self.addEventListener('install',e=>e.waitUntil(caches.open(NAME).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(n=>n!==NAME).map(n=>caches.delete(n)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/')||u.pathname.endsWith('.apk'))return;
  const net=fetch(e.request).then(r=>{if(r.ok&&!u.search){const k=r.clone();e.waitUntil(caches.open(NAME).then(c=>c.put(e.request,k)))}return r}),saved=async()=>await caches.match(e.request)||(e.request.mode==='navigate'&&await caches.match('/'))||Response.error();
  /* with slow internet, or while the host wakes up, the saved home page opens after 3 seconds and the new one is kept for next time */
  const slow=e.request.mode==='navigate'&&u.pathname==='/'?new Promise(r=>setTimeout(async()=>{const c=await caches.match('/');if(c)r(c)},3e3)):new Promise(()=>{});
  e.waitUntil(net.catch(()=>{}));e.respondWith(Promise.race([net.catch(saved),slow]));
});
