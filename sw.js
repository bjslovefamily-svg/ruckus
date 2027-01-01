// Keeps a copy of the app so pass-the-phone games work offline.
self.addEventListener('install',e=>e.waitUntil(caches.open('r1').then(c=>c.addAll(['/','/icon.svg','/manifest.json'])).then(()=>self.skipWaiting())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/'))return;e.respondWith(fetch(e.request).then(r=>{const k=r.clone();if(r.ok&&!u.search)caches.open('r1').then(c=>c.put(e.request,k));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match('/'))))});
