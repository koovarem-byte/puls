// Verified release shell; never replace the last usable offline copy with an old or broken build.
const RELEASE='2026122503';
const CACHE='puls-v29-'+RELEASE;
const ASSETS=['holiday.css','holiday.js','theme.js','theme.css','release.js','manifest-winter.webmanifest','manifest-blue.webmanifest','manifest-med.webmanifest','manifest.webmanifest','icons/med-64.png','icons/med-180.png','icons/med-192.png','icons/med-512.png','icons/med-maskable-512.png','icons/icon-512.png','icons/icon-maskable-512.png','icons/winter-64.png','icons/winter-180.png','icons/winter-192.png','icons/winter-512.png','icons/winter-maskable-512.png','icons/apple-touch-icon.png','icons/icon.svg','icons/icon-192.png','data.json','status.json'];
const scope=new URL(self.registration.scope);
const canonical=u=>new URL(u,scope).href;
const ROOT=canonical('./'),INDEX=canonical('index.html');
const KEYS=new Set(ASSETS.map(canonical));
const isData=key=>key===canonical('data.json')||key===canonical('status.json');
const shellVersion=async response=>{if(!response.ok||!(response.headers.get('content-type')||'').includes('html'))return '';const html=await response.clone().text();return html.match(/<meta name="puls-release" content="(\d{10})">/)?.[1]||'';};
async function validData(key,res){
  if(!res.ok||!(res.headers.get('content-type')||'').includes('json'))return false;
  try{const d=await res.clone().json();return !!(d&&typeof d==='object'&&(key===canonical('data.json')?d.groups&&Object.keys(d.groups).length:d.checked||d.last_success));}catch(e){return false;}
}
async function fresh(req,options={}){
  const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),8000);
  try{return await fetch(req,{cache:'no-store',signal:ctl.signal,...options});}finally{clearTimeout(timer);}
}
async function previous(key){
  const names=(await caches.keys()).filter(n=>n.startsWith('puls-')&&n!==CACHE).reverse();
  for(const name of names){const candidate=await (await caches.open(name)).match(key);if(candidate&&candidate.ok&&(!isData(key)||await validData(key,candidate)))return candidate;}
  return null;
}
self.addEventListener('install',e=>{
  e.waitUntil((async()=>{
    // If CDN deployment is still propagating, do not activate an incompatible worker.
    const response=await fresh(INDEX+'?v='+RELEASE);
    if(await shellVersion(response)!==RELEASE)throw Error('Release shell not propagated');
    const cache=await caches.open(CACHE);
    await cache.put(INDEX,response.clone());await cache.put(ROOT,response);
    await Promise.allSettled(ASSETS.map(async path=>{
      const key=canonical(path);
      try{const res=await fresh(key);if(!res.ok||isData(key)&&!await validData(key,res))throw Error('Invalid asset');await cache.put(key,res);}
      catch(e){const old=await previous(key);if(old)await cache.put(key,old);}
    }));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',e=>{
  e.waitUntil((async()=>{
    await self.clients.claim();
    for(const c of await self.clients.matchAll({type:'window',includeUncontrolled:true})){
      const u=new URL(c.url);if(u.origin===scope.origin&&(u.pathname===scope.pathname||u.pathname===new URL(INDEX).pathname))c.postMessage({type:'PULS_RELEASE',version:RELEASE});
    }
    // Preserve old caches until verified offline schedule and shell have been copied.
    const cache=await caches.open(CACHE);
    const data=await cache.match(canonical('data.json'));
    if(data&&await validData(canonical('data.json'),data)){
      for(const k of await caches.keys())if(k.startsWith('puls-')&&k!==CACHE)await caches.delete(k);
    }
  })());
});
self.addEventListener('fetch',e=>{
  const req=e.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
  url.search='';url.hash='';
  const key=url.href, navigation=req.mode==='navigate'&&(key===ROOT||key===INDEX);
  // Release metadata always goes to the network. Admin pages and API calls never
  // fall back to the main schedule or get cached as HTML.
  if(!navigation&&!KEYS.has(key))return;
  e.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    try{
      const response=await fresh(req);
      if(!response.ok)throw Error('HTTP '+response.status);
      if(navigation){
        const version=await shellVersion(response);
        if(version<RELEASE)throw Error('Stale shell');
        if(version===RELEASE){await cache.put(INDEX,response.clone());await cache.put(ROOT,response.clone());}
      }else{
        if(isData(key)&&!await validData(key,response))throw Error('Invalid JSON');
        await cache.put(key,response.clone()).catch(()=>{});
      }
      return response;
    }catch(e){
      const stored=await cache.match(navigation?INDEX:key)||(!navigation?await previous(key):null);
      if(!stored)return new Response(isData(key)?'{}':'Offline',{status:503,headers:{'Content-Type':isData(key)?'application/json':'text/plain'}});
      if(!isData(key))return stored;
      const headers=new Headers(stored.headers);headers.set('X-Puls-Cache','fallback');
      return new Response(stored.body,{status:stored.status,statusText:stored.statusText,headers});
    }
  })());
});
