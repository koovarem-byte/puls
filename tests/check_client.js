/* No browser or network required: exercise the exact shipped client functions. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('index.html','utf8');
const section=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
const data=JSON.parse(fs.readFileSync('data.json','utf8'));
let sourceData=data, fail=false, cached=false, status={checked:data.updated,state:'ok',last_success:data.updated};
let saved={}, rendered=0;
const sandbox={window:{}, localStorage:{getItem:k=>saved[k]||null,setItem:(k,v)=>saved[k]=v}, AbortController, setTimeout, clearTimeout, console,
  fetch:async p=>{if(fail)throw Error('offline');return new Response(JSON.stringify(p.startsWith('data.json')?sourceData:status),{headers:{'X-Puls-Cache':cached?'fallback':''}})},
  document:{querySelectorAll:()=>[]}, renderAll:()=>rendered++, renderToday(){},renderWeek(){},renderBells(){},renderFooter(){},openGroups(){}};
vm.createContext(sandbox);
vm.runInContext(section('let DATA =','/* ===== Даты ===== */')+'\nlet group="401Б";\n'+section('async function refreshSchedule(){','async function boot(){'),sandbox);
(async()=>{
  const run=expr=>vm.runInContext(expr,sandbox);
  assert(run('usableData('+JSON.stringify(data)+')'));
  assert(!run('usableData({updated:"2026-12-25 13:30",groups:{}})'));
  assert(!run('usableData({updated:"2026-12-25 13:30",groups:{"401Б":{"2026-12-25":[{a:99,s:"bad"}]}}})'));
  run('DATA={groups:{}};booted=true');
  await run('refreshSchedule()');
  assert.equal(run('DATA.updated'),data.updated);assert.equal(run('group'),'401Б');assert(rendered>=1);
  const next=structuredClone(data);next.updated='2099-12-25 13:30';next.groups['401Б']['2026-12-25']=[{a:1,s:'New test lesson'}];sourceData=next;
  await run('refreshSchedule()');assert.equal(run('DATA.groups["401Б"]["2026-12-25"][0].s'),'New test lesson');
  sourceData=data;cached=true;await run('refreshSchedule()');assert.equal(run('DATA.updated'),next.updated);assert.match(run('healthMessage()'),/последняя доступная версия/);
  fail=true;await run('refreshSchedule()');assert.equal(run('DATA.updated'),next.updated);assert.match(run('healthMessage()'),/последняя доступная версия/);
  console.log('Клиент: обновление, невалидные данные, кэш, откат, офлайн — OK');
})().catch(err=>{console.error(err);process.exitCode=1});
