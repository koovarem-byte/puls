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

// Festive feature: Moscow midnight, last scheduled bell, subgroup and data coverage.
const holiday=require('../holiday.js');
const msk=s=>Date.parse(s+'+03:00');
assert.equal(holiday.season(msk('2026-12-19T23:59:59')).active,false);
assert.equal(holiday.season(msk('2026-12-20T00:00:00')).active,true);
assert.equal(holiday.season(msk('2026-12-31T23:59:59')).remaining,1);
assert.deepEqual(holiday.countdown(90061),{days:1,hours:'01',minutes:'01',seconds:'01'});
const midnight=holiday.season(msk('2027-01-01T00:00:00'));
assert.equal(midnight.celebrating,true);assert.equal(midnight.targetYear,2027);assert.equal(midnight.remaining,0);assert.equal(midnight.semesterYear,2026);
assert.equal(holiday.season(msk('2027-01-09T00:00:00')).active,false);
const sample={groups:{'401Б':{'2026-08-31':[{a:1,s:'Outside'}],'2026-09-01':[{a:0,s:'Class'},{a:1,b:2,s:'Анатомия',g:'1'},{a:1,s:'Биология',g:'2'},{a:3,s:'Анатомия'}],'2026-12-25':[{a:1,b:3,s:'Хирургия',g:'1'},{a:1,s:'Хирургия',g:'2'}],'2026-12-26':[],'2027-01-02':[{a:1,s:'Outside'}]}}};
assert.equal(holiday.giftState(msk('2026-12-25T13:54:59'),sample,'401Б','1').open,false);
assert.equal(holiday.giftState(msk('2026-12-25T13:55:00'),sample,'401Б','1').kind,'done');
assert.equal(holiday.giftState(msk('2026-12-25T10:05:00'),sample,'401Б','2').open,true);
assert.equal(holiday.giftState(msk('2026-12-26T08:00:00'),sample,'401Б','').kind,'free');
assert.equal(holiday.giftState(msk('2026-12-27T18:00:00'),sample,'401Б','').kind,'unknown');
assert.equal(holiday.giftState(msk('2026-12-27T19:30:00'),sample,'401Б','').kind,'evening');
assert.equal(holiday.giftState(msk('2026-12-25T16:00:00'),sample,null,'').kind,'choose');
assert.equal(holiday.giftState(msk('2027-01-01T00:00:00'),sample,null,'').kind,'newyear');
const report=holiday.report(sample,'401Б','',2026);
assert.deepEqual([report.studyDays,report.pairs,report.classHours,report.subjects,report.last],[2,6,1,3,'2026-12-26']);
assert.equal(holiday.report(sample,'401Б','2',2026).pairs,3);
assert.equal(holiday.report(sample,'unknown','',2026),null);
console.log('Новый год: границы сезона, полночь МСК, подарок, подгруппы и итоги — OK');

// Seasonal defaults and opt-out are reversible and never alter the classic preference.
const theme=require('../theme.js');
const prefs=new Map([['theme','purple']]);
const store={getItem:k=>prefs.get(k)||null,setItem:(k,v)=>prefs.set(k,v)};
const before=msk('2026-12-19T23:59:59'),during=msk('2026-12-20T00:00:00'),after=msk('2027-01-09T00:00:00');
assert.equal(theme.current(store,before),'purple');
prefs.set('puls.theme.season.2027','med'); // old seasonal choice must not suppress the final rollout
assert.equal(theme.current(store,during),'winter');
assert.equal(theme.choose(store,'med',during),'med');assert.equal(theme.current(store,during),'med');
assert.equal(theme.choose(store,'winter',during),'winter');assert.equal(theme.current(store,after),'med');
assert.equal(theme.current(store,msk('2027-12-20T00:00:00')),'winter');
assert.equal(theme.seasonKey(msk('2027-01-08T23:59:59')),theme.seasonKey(during));
assert.equal(theme.branding('med').icon,'icons/med-64.png');
assert.equal(theme.branding('purple').icon,'icons/icon.svg');assert.equal(theme.branding('purple').manifest,'manifest-blue.webmanifest');
assert.equal(theme.branding('winter').icon,'icons/winter-64.png');
for(const v of ['med','purple','winter'])assert(theme.branding(v).manifest.endsWith('.webmanifest'));
assert.equal(theme.current(null,during),'winter');
console.log('Темы: сезон, выбор, возврат к классике, иконка — OK');

// One claim per browser and New Year season, including old records across dates/groups.
const claims=new Map(),storage={getItem:k=>claims.get(k)||null,setItem:(k,v)=>claims.set(k,v)};
const first=holiday.claimGift(storage,2027,2,()=>0.5);
assert.equal(first.fresh,true);assert.equal(first.gift.index,5);
const second=holiday.claimGift(storage,2027,0,()=>0);
assert.equal(second.fresh,false);assert.deepEqual(second.gift,first.gift);
assert.deepEqual(holiday.readGift(storage,2027),first.gift);
assert.equal(holiday.readGift(storage,2028),null);
assert.equal(holiday.claimGift(storage,2028,1,()=>0).fresh,true);
claims.set('puls.holiday.gift.2026',JSON.stringify({date:'2025-12-25',group:'401Б',sub:'',index:4}));
assert.equal(holiday.claimGift(storage,2026,1,()=>0).gift.index,4);
assert.equal(holiday.claimGift(storage,2026,1,()=>0).fresh,false);
console.log('Подарок: один на сезон, повторный вход, старые записи и новый сезон — OK');

// Self-contained shell and manifest compatibility preserve existing shortcuts.
const release=JSON.parse(fs.readFileSync('release.json','utf8')).version;
assert(html.includes('<meta name="puls-release" content="'+release+'">'));
for(const [path,tag] of [['theme.js','script'],['holiday.js','script'],['release.js','script'],['theme.css','style'],['holiday.css','style']]){
  assert(html.includes('<!-- INLINE:'+path+' -->\n<'+tag+'>\n'+fs.readFileSync(path,'utf8').trimEnd()+'\n</'+tag+'>'));
}
for(const path of ['manifest.webmanifest','manifest-blue.webmanifest','manifest-med.webmanifest','manifest-winter.webmanifest']){
  const m=JSON.parse(fs.readFileSync(path,'utf8'));assert.equal(m.id,'./');assert.equal(m.start_url,'./');assert.equal(m.scope,'./');
}
console.log('Релиз: цельная HTML-оболочка, отдельные манифесты с прежней идентичностью — OK');
