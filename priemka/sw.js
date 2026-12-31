const C='priemka-v14',F=['./','index.html','zamer-import.js','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(F)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('priemka-')&&x!==C).map(x=>caches.delete(x)))));self.clients.claim()});
// Cache-first only as a timeout escape for our own already-cached app navigation.
const NAV_LIMIT=4000;
async function boundedNavigation(request){
 const cache=await caches.open(C);
 const cached=await cache.match(request,{ignoreSearch:true})||await cache.match('index.html');
 if(!cached)return fetch(request); // No offline shell: do not fake a successful navigation.
 const controller=new AbortController();
 let timer;
 // Fetch the static same-origin document independently of the navigation's cancellation.
 // Keep redirects and error statuses visible; never cache an unexpected document.
 const network=fetch(request.url,{credentials:'same-origin',cache:'no-cache',signal:controller.signal,headers:{Accept:'text/html,application/xhtml+xml'}}).then(async r=>{
  if(!r.ok||r.redirected||!(r.headers.get('content-type')||'').includes('text/html'))return r;
  const bytes=await r.arrayBuffer();
  const headers=new Headers(r.headers);headers.delete('content-encoding');headers.delete('content-length');
  const complete=new Response(bytes,{status:r.status,statusText:r.statusText,headers});
  if(!new URL(request.url).search)await cache.put(request,complete.clone()).catch(()=>{});
  return complete;
 }).catch(()=>cached);
 const deadline=new Promise(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(cached)},NAV_LIMIT)});
 try{return await Promise.race([network,deadline]);}finally{clearTimeout(timer);}
}
self.addEventListener('fetch',e=>{if(e.request.method!=='GET')return;const u=new URL(e.request.url);if(u.pathname.endsWith('norms.json'))return;
 const scope=new URL(self.registration.scope);
 if(e.request.mode==='navigate'&&u.origin===scope.origin&&(u.pathname===scope.pathname||u.pathname===scope.pathname+'index.html')){e.respondWith(boundedNavigation(e.request));return;}
 e.respondWith(fetch(e.request).then(r=>{if(r.ok&&u.origin===location.origin){const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match('index.html'))))});
