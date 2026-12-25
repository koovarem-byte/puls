const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('sw.js','utf8');
const release=JSON.parse(fs.readFileSync('release.json','utf8')).version;
const base='https://example.test/puls/',key=p=>new URL(p,base).href;
const response=(body,type='text/plain')=>new Response(body,{headers:{'Content-Type':type}});
const handlers={},maps=new Map(),notices=[];
let shell=release,offline=false,claimed=false,skipped=false,oldData=true;
const cacheFor=name=>{if(!maps.has(name))maps.set(name,new Map());const m=maps.get(name);return {match:async k=>m.get(k)?.clone(),put:async(k,v)=>m.set(k,v.clone())};};
const api={self:{registration:{scope:base},addEventListener:(event,fn)=>handlers[event]=fn,skipWaiting:async()=>{skipped=true},clients:{claim:async()=>{claimed=true},matchAll:async()=>[{url:base,postMessage:m=>notices.push(m)},{url:key('admin.html'),postMessage:()=>{throw Error('Do not notify admin')}}]}},
  URL,Response,Headers,AbortController,setTimeout,clearTimeout,console,
  caches:{open:async n=>cacheFor(n),keys:async()=>[...maps.keys()],delete:async n=>maps.delete(n)},
  fetch:async req=>{const u=new URL(typeof req==='string'?req:req.url);if(offline)throw Error('offline');if(u.pathname.endsWith('index.html')||u.pathname===new URL(base).pathname)return response('<meta name="puls-release" content="'+shell+'">','text/html');
  if(u.pathname.endsWith('data.json')){if(oldData)throw Error('source down');return response(JSON.stringify({groups:{A:{}}}),'application/json');}
  if(u.pathname.endsWith('status.json'))return response(JSON.stringify({checked:'now'}),'application/json');
  return response('asset');}};
vm.createContext(api);vm.runInContext(source,api);
function lifecycle(type){let pending;handlers[type]({waitUntil:p=>{pending=p}});return pending;}
function fetchEvent(path,mode='navigate'){let pending;handlers.fetch({request:{method:'GET',url:key(path),mode},respondWith:p=>{pending=p}});return pending;}
(async()=>{
 await cacheFor('puls-v28').put(key('data.json'),response(JSON.stringify({groups:{A:{}}}),'application/json'));
 shell='2026122502';await assert.rejects(lifecycle('install'),/not propagated/);assert(!skipped);
 shell=release;await lifecycle('install');assert(skipped);
 await lifecycle('activate');assert(claimed);assert.equal(notices.length,1);assert.equal(notices[0].version,release);
 assert(!maps.has('puls-v28')); // last good data was migrated to the verified release
 shell='2026122502';let r=await fetchEvent('./?r=123');assert((await r.text()).includes(release)); // stale CDN cannot downgrade
 offline=true;r=await fetchEvent('data.json','cors');assert.equal(r.headers.get('X-Puls-Cache'),'fallback');assert((await r.json()).groups.A);
 r=await fetchEvent('./');assert((await r.text()).includes(release));
 assert.equal(fetchEvent('admin.html'),undefined);assert.equal(fetchEvent('release.json','cors'),undefined);
 console.log('Service worker: stale release, old data migration, offline, manifest/update isolation — OK');
})().catch(err=>{console.error(err);process.exitCode=1;});
