/* Пульс: seasonal experience. All calculations are local and based on published data. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports) module.exports=api;
  if(root&&root.document) root.PulsHoliday=api;
})(typeof window==='object'?window:null,function(){
  'use strict';
  const MSK=3*60*60*1000;
  const END=[510,605,710,835,940,1065,1170]; // end of class hour, pairs 1–6
  const WISHES=[
    'Твой {год} — год уверенности',
    'Диагноз: хроническая удача',
    'В {год} всё срастётся',
    'Курс на пятёрки',
    'Рецепт на счастье',
    'Новая глава',
    'Суперсила разблокирована',
    'Всё по пульсу',
    'Счастливый билет'
  ];
  // Same key as the previous version, so an already opened gift is never reset.
  const giftKey=year=>`puls.holiday.gift.${year}`;
  function readGift(storage,year){
    try{
      const x=JSON.parse(storage.getItem(giftKey(year))||'null');
      if(x&&Number.isInteger(x.index)&&WISHES[x.index])return x;
    }catch(e){}
    return null;
  }
  function claimGift(storage,year,chosen,rng=Math.random){
    const existing=readGift(storage,year);
    if(existing)return {gift:existing,fresh:false};
    if(!Number.isInteger(chosen)||chosen<0||chosen>2)return null;
    const gift={year,index:(Math.floor(rng()*3)*3+chosen)%WISHES.length};
    try{storage.setItem(giftKey(year),JSON.stringify(gift));}catch(e){}
    const persisted=readGift(storage,year);
    // If another tab claimed first, use that result rather than another wish.
    return {gift:persisted||gift,fresh:!persisted||persisted.index===gift.index};
  }
  const pad=x=>String(x).padStart(2,'0');
  function moscow(ms){return new Date(ms+MSK)}
  function dayKey(ms){return moscow(ms).toISOString().slice(0,10)}
  function season(ms){
    const d=moscow(ms),year=d.getUTCFullYear(),month=d.getUTCMonth()+1,day=d.getUTCDate();
    const december=month===12&&day>=20, january=month===1&&day<=8;
    const targetYear=january?year:year+1;
    const target=Date.UTC(targetYear,0,1)-MSK;
    return {active:december||january, targetYear, semesterYear:targetYear-1,
      target,celebrating:january,remaining:Math.max(0,Math.ceil((target-ms)/1000)),date:dayKey(ms)};
  }
  function countdown(seconds){const n=Math.max(0,Math.floor(seconds));return {days:Math.floor(n/86400),hours:pad(Math.floor(n/3600)%24),minutes:pad(Math.floor(n/60)%60),seconds:pad(n%60)}}
  function matchesSub(lesson,sub){return !sub||!lesson.g||String(lesson.g)===String(sub)}
  function dayLessons(data,group,sub,date){const raw=data&&data.groups&&data.groups[group]&&data.groups[group][date];return Array.isArray(raw)?raw.filter(l=>l&&matchesSub(l,sub)):null}
  function lessonEnd(lesson){return END[lesson.b||lesson.a]||END[0]}
  function giftState(ms,data,group,sub,endOf=lessonEnd){
    const ctx=season(ms),d=moscow(ms),minute=d.getUTCHours()*60+d.getUTCMinutes();
    if(!ctx.active)return {kind:'inactive',open:false};
    if(ctx.celebrating)return {kind:'newyear',open:true};
    if(!group)return {kind:'choose',open:false};
    const list=dayLessons(data,group,sub,ctx.date);
    if(list===null){const end=19*60+30;return {kind:minute>=end?'evening':'unknown',open:minute>=end,end};}
    if(!list.length)return {kind:'free',open:true};
    const end=Math.max(...list.map(l=>endOf(l)).filter(Number.isFinite));
    return {kind:minute>=end?'done':'wait',open:minute>=end,end};
  }
  function report(data,group,sub,semesterYear){
    const days=data&&data.groups&&data.groups[group];
    if(!days)return null;
    const from=`${semesterYear}-09-01`,until=`${semesterYear}-12-31`;
    let studyDays=0,pairs=0,classHours=0,last=null;const subjects=new Map();
    for(const date of Object.keys(days).sort()){
      if(date<from||date>until||!Array.isArray(days[date]))continue;
      last=date;const lessons=days[date].filter(l=>l&&matchesSub(l,sub));const slots=new Set(),seenSubjects=new Set();let classHour=false;
      for(const l of lessons){
        if(!Number.isInteger(l.a)||l.a<0||l.a>6)continue;
        if(l.a===0){classHour=true;continue;}
        const end=Number.isInteger(l.b)&&l.b>=l.a&&l.b<=6?l.b:l.a;
        const title=typeof l.s==='string'?l.s.trim().replace(/\s+/g,' '):'';
        const key=title.toLocaleLowerCase('ru');
        for(let slot=l.a;slot<=end;slot++){
          slots.add(slot);
          if(title&&!seenSubjects.has(`${slot}|${key}`)){
            seenSubjects.add(`${slot}|${key}`);
            let item=subjects.get(key);if(!item){item={name:title,count:0};subjects.set(key,item);}item.count++;
          }
        }
      }
      if(slots.size||classHour)studyDays++;
      pairs+=slots.size;if(classHour)classHours++;
    }
    if(!last)return null;
    const top=Array.from(subjects.values()).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'ru'))[0]||null;
    return {group,sub,from,last,studyDays,pairs,classHours,subjects:subjects.size,top};
  }
  const formatDate=v=>v?`${v.slice(8,10)}.${v.slice(5,7)}.${v.slice(0,4)}`:'—';
  const timeLabel=m=>`${pad(Math.floor(m/60))}:${pad(m%60)}`;
  function init(adapter){
    const el=id=>document.getElementById(id);
    const card=el('nyHoliday'),stat=el('nyStat'),dialog=el('nyDialog');
    if(!card||!stat||!dialog)return false;
    const reduce=()=>window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t=()=>Date.now();
    let shownYear=null,lastSecond=null,lastState='',mode='',returnFocus=null,cachedReport=null,celebrated=false,openingTimer=null,scatterTimer=null,claiming=false;
    const storage=(()=>{try{return window.localStorage}catch(e){return null}})();
    const memory=new Map();
    function savedGift(ctx){
      return readGift(storage,ctx.targetYear)||memory.get(ctx.targetYear)||null;
    }
    function commitGift(ctx,chosen){
      const existing=savedGift(ctx);
      if(existing)return {gift:existing,fresh:false};
      const result=claimGift(storage,ctx.targetYear,chosen);
      if(result)memory.set(ctx.targetYear,result.gift);
      return result;
    }
    function giftMessage(ctx,state){
      switch(state.kind){
        case 'newyear':return 'Подарок открыт! Выбери коробку и забери пожелание на новый год.';
        case 'done':return 'По расписанию последняя пара на сегодня закончилась. Ты заслужил праздничный подарок!';
        case 'free':return 'В расписании на сегодня нет занятий. Подарок уже открыт.';
        case 'evening':return 'Вечерний подарок открыт. Расписание на сегодня не опубликовано.';
        case 'wait':return `После последней пары в ${timeLabel(state.end)} МСК откроется подарок.`;
        case 'unknown':return 'На сегодня нет данных. Вечерний подарок откроется в 19:30 МСК.';
        default:return 'Выбери группу, чтобы узнать, когда откроется подарок.';
      }
    }
    function scatter(){
      if(reduce())return;
      const target=el(dialog.open?'nyDialogConfetti':'nyConfetti');if(!target)return;
      target.replaceChildren();const colors=['#ffe2a0','#fff','#75dfc5','#f59c9d','#8bb7ff'];
      clearTimeout(scatterTimer);
      for(let i=0;i<54;i++){
        const p=document.createElement('i');const a=Math.PI*2*i/54,dist=100+Math.random()*180;
        p.style.setProperty('--dx',`${Math.cos(a)*dist}px`);p.style.setProperty('--dy',`${Math.sin(a)*dist}px`);
        p.style.setProperty('--spin',`${Math.round(Math.random()*720-360)}deg`);p.style.background=colors[i%colors.length];
        p.style.animationDelay=`${(i%5)*30}ms`;target.append(p);
      }
      scatterTimer=setTimeout(()=>target.replaceChildren(),2000);
    }
    function setText(id,value){const node=el(id);if(node&&node.textContent!==value)node.textContent=value;}
    function refresh(){
      const ms=t(),ctx=season(ms);
      card.hidden=!ctx.active;stat.classList.toggle('ny-active',ctx.active);
      if(!ctx.active){if(shownYear!==null){shownYear=null;lastState='';el('nyLabel').textContent='🎄 До Нового года';}return false;}
      if(shownYear!==ctx.targetYear){shownYear=ctx.targetYear;celebrated=false;lastSecond=null;lastState='';}
      const parts=countdown(ctx.remaining),key=`${ctx.targetYear}:${ctx.remaining}:${ctx.celebrating}`;
      if(lastSecond!==key){
        lastSecond=key;
        if(ctx.celebrating){setText('nyLabel','✦ С Новым годом!');setText('nyDays',String(ctx.targetYear));setText('nyHint','Новая глава начинается');el('nyBar').style.width='100%';}
        else{
          setText('nyLabel','🎄 До Нового года');setText('nyDays',`${parts.days} дн.`);setText('nyHint',`${parts.hours}:${parts.minutes}:${parts.seconds} · МСК`);
          const start=Date.UTC(ctx.semesterYear,11,20)-MSK;el('nyBar').style.width=`${Math.max(0,Math.min(100,(ms-start)/(ctx.target-start)*100)).toFixed(2)}%`;
        }
        if(ctx.celebrating){setText('nyHeadline',`С Новым ${ctx.targetYear}!`);setText('nySubtitle','Пусть этот год будет твоим.');}
        else {setText('nyHeadline','Новый год уже близко');setText('nySubtitle','Время выдохнуть, подвести итоги и загадать желание.');}
      }
      const group=adapter.group(),sub=adapter.sub(),data=adapter.data();const state=giftState(ms,data,group,sub,adapter.end);
      const already=savedGift(ctx);
      const sig=[ctx.date,group,sub,state.kind,state.end,already?already.index:'none'].join('|');
      if(sig!==lastState){lastState=sig;
        setText('nyGiftMessage',already?'Твой подарок уже открыт.':giftMessage(ctx,state));const gift=el('nyGiftButton');gift.disabled=!already&&!state.open&&state.kind!=='choose';
        gift.textContent=already?'Моё предсказание':state.kind==='choose'?'Выбрать группу':state.open?'Открыть подарок':'Подарок пока закрыт';
        gift.classList.toggle('ny-locked',!already&&!state.open&&state.kind!=='choose');
        el('nyReportButton').textContent=group?'Итоги группы':'Выбрать группу';
      }
      // Confetti exactly on crossing midnight, not repeated on every visit during January.
      if(ctx.celebrating&&!celebrated&&ms-ctx.target<120000){celebrated=true;scatter();}
      return true;
    }
    function open(which,trigger){mode=which;returnFocus=trigger;el('nyShareStatus').textContent='';el('nyShareText').hidden=true;el('nyShareText').value='';dialog.setAttribute('aria-label',which==='report'?'Итоги полугодия':'Новогоднее предсказание');el('nyReportPanel').hidden=which!=='report';el('nyGiftPanel').hidden=which!=='gift';
      if(typeof dialog.showModal==='function'){if(!dialog.open)dialog.showModal();}else dialog.setAttribute('open','');
      el('nyClose').focus();
    }
    function close(){if(typeof dialog.close==='function'&&dialog.open)dialog.close();else {dialog.removeAttribute('open');if(returnFocus)returnFocus.focus();}}
    dialog.addEventListener('close',()=>{clearTimeout(openingTimer);openingTimer=null;if(returnFocus&&returnFocus.isConnected)returnFocus.focus();mode='';});
    dialog.addEventListener('click',e=>{if(e.target===dialog)close()});
    el('nyClose').addEventListener('click',close);
    function openReport(){const group=adapter.group(),sub=adapter.sub();if(!group){adapter.openGroups();return;}
      const ctx=season(t());if(!ctx.active)return;
      const r=report(adapter.data(),group,sub,ctx.semesterYear);cachedReport=r;
      setText('nyReportGroup',`Группа ${group}${sub?' · '+sub+' подгр.':''}`);
      el('nyReportBody').hidden=!r;el('nyReportEmpty').hidden=!!r;el('nyShare').disabled=!r;
      if(r){setText('nyMetricDays',String(r.studyDays));setText('nyMetricPairs',String(r.pairs));setText('nyMetricSubjects',String(r.subjects));setText('nyMetricTop',r.top?r.top.name:'—');setText('nyReportRange',`По опубликованному расписанию с ${formatDate(r.from)} по ${formatDate(r.last)}. Это не учёт посещаемости.`);}
      open('report',el('nyReportButton'));
    }
    function showGift(x){
      el('nyGiftChoices').hidden=true;el('nyRevealStage').hidden=true;el('nyGiftHeading').hidden=true;el('nyGiftNote').hidden=true;el('nyWish').hidden=false;
      setText('nyWishTitle',WISHES[x.index].replace('{год}',String(season(t()).targetYear)));
    }
    function animateGift(x){
      clearTimeout(openingTimer);el('nyGiftChoices').hidden=true;el('nyWish').hidden=true;el('nyGiftHeading').hidden=false;el('nyGiftNote').hidden=false;
      if(reduce()){showGift(x);return;}
      el('nyRevealStage').hidden=false;el('nyOpeningBox').className='ny-mini ny-unbox '+ ['gift-red','gift-green','gift-blue'][x.index%3];
      setText('nyGiftNote','Открываем коробку…');
      openingTimer=setTimeout(()=>{openingTimer=null;if(!dialog.open)return;showGift(x);scatter();},1050);
    }
    function openGift(){const ms=t(),ctx=season(ms),group=adapter.group(),sub=adapter.sub(),state=giftState(ms,adapter.data(),group,sub,adapter.end);if(!ctx.active)return;
      const saved=savedGift(ctx);
      if(saved){showGift(saved);open('gift',el('nyGiftButton'));return;}
      if(state.kind==='choose'){adapter.openGroups();return;}if(!state.open){refresh();return;}
      clearTimeout(openingTimer);el('nyRevealStage').hidden=true;el('nyGiftHeading').hidden=false;el('nyGiftNote').hidden=false;
      setText('nyGiftNote','Выбери один подарок.');el('nyGiftChoices').hidden=false;el('nyWish').hidden=true;
      open('gift',el('nyGiftButton'));}
    card.addEventListener('click',e=>{if(e.target.closest('#nyGiftButton'))openGift();else if(e.target.closest('#nyReportButton'))openReport();});
    el('nyGiftChoices').addEventListener('click',async e=>{const btn=e.target.closest('[data-gift]');if(!btn||claiming)return;
      const ctx=season(t()),group=adapter.group(),sub=adapter.sub();if(!giftState(t(),adapter.data(),group,sub,adapter.end).open&&!savedGift(ctx))return;
      claiming=true;el('nyGiftChoices').querySelectorAll('button').forEach(b=>b.disabled=true);
      try{
        const chosen=Number(btn.dataset.gift);
        // Web Locks serializes first claims across tabs on supporting browsers.
        let result;
        if(navigator.locks&&navigator.locks.request){
          try{result=await navigator.locks.request(giftKey(ctx.targetYear),()=>commitGift(ctx,chosen));}catch(e){result=commitGift(ctx,chosen);}
        }else result=commitGift(ctx,chosen);
        if(!result)return;refresh();
        if(dialog.open&&mode==='gift'){if(result.fresh)animateGift(result.gift);else showGift(result.gift);}
      }finally{claiming=false;el('nyGiftChoices').querySelectorAll('button').forEach(b=>b.disabled=false);}
    });
    window.addEventListener('storage',e=>{const ctx=season(t());if(e.key!==giftKey(ctx.targetYear))return;refresh();const gift=savedGift(ctx);if(gift&&dialog.open&&mode==='gift'&&!openingTimer&&!claiming)showGift(gift);});
    el('nyShare').addEventListener('click',async()=>{const r=cachedReport;if(!r)return;const ctx=season(t());const message=`Мои итоги в Пульсе 🎄\nГруппа ${r.group}${r.sub?' · подгруппа '+r.sub:''}\n${r.studyDays} учебных дней · ${r.pairs} пар · ${r.subjects} предметов\n${r.top?'Чаще всего: '+r.top.name+'\n':''}По расписанию до ${formatDate(r.last)}.\nС Новым ${ctx.targetYear} годом!\nhttps://koovarem-byte.github.io/puls/`;
      try{if(navigator.share){await navigator.share({text:message});setText('nyShareStatus','Готово!');return;}}catch(e){if(e.name==='AbortError')return;}
      try{await navigator.clipboard.writeText(message);setText('nyShareStatus','Итоги скопированы.');}catch(e){el('nyShareText').hidden=false;el('nyShareText').value=message;el('nyShareText').focus();el('nyShareText').select();setText('nyShareStatus','Скопируй выделенный текст.');}});
    refresh();setInterval(()=>{if(!document.hidden)refresh()},1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
    return {refresh};
  }
  return {season,countdown,dayLessons,giftState,report,readGift,claimGift,init};
});
