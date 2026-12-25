// Network first. Offline fallback is explicit, type-correct and bounded.
const CACHE = 'puls-v28';
const SHELL = ['./', 'index.html', 'holiday.css', 'holiday.js', 'theme.js', 'theme.css', 'manifest-winter.webmanifest', 'manifest-med.webmanifest', 'icons/med-64.png', 'icons/med-180.png', 'icons/med-192.png', 'icons/med-512.png', 'icons/med-maskable-512.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/winter-64.png', 'icons/winter-180.png', 'icons/winter-192.png', 'icons/winter-512.png', 'icons/winter-maskable-512.png', 'icons/apple-touch-icon.png', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'data.json', 'status.json'];
const scope = new URL(self.registration.scope);
const canonical = u => new URL(u, scope).href;
const KEYS = new Set(SHELL.map(canonical));
self.addEventListener('install', e => {
  // Missing optional resources must not prevent a repaired worker activating.
  e.waitUntil(caches.open(CACHE).then(async c => {
    await Promise.allSettled(SHELL.map(async path => {
      const key = canonical(path), res = await fetch(key, {cache:'reload'});
      if(res.ok) await c.put(key,res);
    }));
    await self.skipWaiting();
  }));
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('puls-') && k!==CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', e => {
  const req=e.request, url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname)) return;
  // Ignore cache-busting query strings, but never confuse JSON and HTML.
  url.search='';url.hash='';
  const key=url.href;
  const isJson=key===canonical('data.json')||key===canonical('status.json');
  const known=KEYS.has(key)||req.mode==='navigate';
  if(!known) return;
  e.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),8000);
    try {
      const response=await fetch(req,{cache:'no-store',signal:controller.signal});
      if(!response.ok) throw Error('HTTP '+response.status);
      if(isJson && !(response.headers.get('content-type')||'').includes('json')) throw Error('Expected JSON');
      // Don't store broken JSON even if a CDN serves HTTP 200.
      if(isJson){const data=await response.clone().json();if(!data||typeof data!=='object'||(key===canonical('data.json')&&(!data.groups||!Object.keys(data.groups).length))||(key===canonical('status.json')&&!data.checked&&!data.last_success)) throw Error('Invalid JSON');}
      if(KEYS.has(key)) await cache.put(key,response.clone()).catch(()=>{});
      return response;
    } catch (error) {
      const stored=await cache.match(key) || (req.mode==='navigate' ? await cache.match(canonical('./')) || await cache.match(canonical('index.html')) : null);
      if(!stored) return new Response(isJson?'{}':'Offline',{status:503,headers:{'Content-Type':isJson?'application/json':'text/plain'}});
      if(!isJson) return stored;
      const headers=new Headers(stored.headers);headers.set('X-Puls-Cache','fallback');
      return new Response(stored.body,{status:stored.status,statusText:stored.statusText,headers});
    } finally {clearTimeout(timeout)}
  })());
});
