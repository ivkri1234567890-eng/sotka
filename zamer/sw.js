const RELEASE = '3.8.9-web-20261222.10';
const scope = self.registration.scope;
const cachePrefix = 'zamer-media-export:' + scope + ':';
const cacheName = cachePrefix + RELEASE;
const shell = [
  './', 'index.html', 'three.min.js', 'jszip.min.js', 'media-zip.js', 'finger-sketch.js',
  'engineering.js', 'door-link.js', 'wall-thickness.js', 'voice-measure.js', 'eng-views.js', 'drawing-reader.js',
  'drawing-project.js', 'drawing-dialog.js', 'pro-pdf.js', 'pro-sheets.js', 'pro-docs.js',
  'assets/Roboto-Regular.ttf', 'pdf-local.js', 'pdf-worker.js',
  'ocr/tesseract.min.js', 'ocr/worker.min.js', 'ocr/tesseract-core-lstm.wasm.js', 'ocr/eng.traineddata.gz',
  'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', '../gate.js', '../hub.js'
];
const shellUrls = new Set(shell.map(path => new URL(path, scope).href));
const critical = new Set(['./','index.html','pro-sheets.js','pro-docs.js','engineering.js','eng-views.js','door-link.js','finger-sketch.js','voice-measure.js']);
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      // Verify release markers before activating; never install a mixed CDN release.
      const installed=await Promise.allSettled(shell.map(async path => {
        const bare = new URL(path, scope);
        const fresh = new URL(bare);
        if(critical.has(path)) fresh.searchParams.set('v', RELEASE);
        const res = await fetch(fresh.href, {cache: 'reload'});
        if(!res.ok) throw Error('HTTP '+res.status+' '+path);
        if(critical.has(path) && !(await res.clone().text()).includes(RELEASE)) throw Error('Old release '+path);
        await cache.put(bare.href, res.clone());
        if(fresh.href!==bare.href) await cache.put(fresh.href,res);
      }));
      const failed=installed.find(x=>x.status==='rejected');
      if(failed)throw failed.reason;
      await self.skipWaiting();
    } catch (e) {
      await caches.delete(cacheName);
      throw e;
    }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const canonical = new URL(scope).pathname === '/sotka/zamer/';
    const old = (await caches.keys()).filter(key =>
      (key.startsWith(cachePrefix) && key !== cacheName) ||
      (canonical && (key === 'zamer-v28' || key === 'zamer-media-export-v1')));
    await Promise.all(old.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if(event.data==='zamer-release' && event.ports[0])event.ports[0].postMessage(RELEASE);
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url), bare = new URL(url);
  bare.search = '';
  if (!shellUrls.has(bare.href)) return;
  // Versioned requests must never silently get a different cached release.
  event.respondWith(caches.open(cacheName).then(async cache => {
    if(request.mode==='navigate') return (await cache.match(bare.href)) || fetch(request);
    const cached = await cache.match(url.href);
    return cached || fetch(request);
  }));
});
