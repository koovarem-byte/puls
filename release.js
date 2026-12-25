/* Release checks are separate from schedule synchronization. */
(function(){
  'use strict';
  if(window.PULS_DATA)return;
  const meta=document.querySelector('meta[name="puls-release"]');
  if(!meta)return;
  const current=meta.content, status=document.getElementById('releaseStatus'),button=document.getElementById('appUpdate');
  let registration=null,busy=false,pending=null,reloading=false,lastCheck=0;
  const valid=v=>typeof v==='string'&&/^\d{10}$/.test(v);
  const draftOpen=()=>document.querySelector('.sheet.on,dialog[open]')||document.getElementById('qSend')?.disabled;
  const display=msg=>{if(status)status.textContent=msg;};
  function hardReload(version,manual=false){
    if(reloading)return false;
    if(draftOpen()&&!manual){pending=version;display('Обновление готово. Закрой окно, чтобы применить.');return false;}
    if(!manual){
      try{const x=JSON.parse(sessionStorage.getItem('puls.release.reload')||'null');if(x?.version===version&&Date.now()-x.at<90000)return false;
        sessionStorage.setItem('puls.release.reload',JSON.stringify({version,at:Date.now()}));}catch(e){}
    }
    const url=new URL(location.href);url.searchParams.set('v',version||current);url.searchParams.set('r',String(Date.now()));
    reloading=true;display('Обновляем Пульс…');location.replace(url.href);return true;
  }
  function announce(version){
    if(valid(version)&&version>current){pending=version;hardReload(version);}
  }
  async function check(manual=false){
    if(busy||reloading)return;
    if(!manual&&Date.now()-lastCheck<15000)return;
    busy=true;lastCheck=Date.now();
    if(button&&manual){button.disabled=true;display('Проверяем версию…');}
    try{if(registration)registration.update().catch(()=>{});
      const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),6000);
      try{
        const r=await fetch('release.json?r='+Date.now(),{cache:'no-store',signal:ctl.signal});
        if(!r.ok)throw Error('Release unavailable');
        const info=await r.json();if(!valid(info.version))throw Error('Invalid release');
        if(info.version>current){pending=info.version;hardReload(info.version,manual);}
        else if(manual)hardReload(current,true);
      }finally{clearTimeout(timeout);}
    }catch(e){if(manual){display('Не удалось проверить версию. Попробуй при подключении к сети.');}}
    finally{busy=false;if(button)button.disabled=false;}
  }
  if(button)button.addEventListener('click',()=>check(true));
  if('serviceWorker' in navigator&&location.protocol==='https:'){
    navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='PULS_RELEASE')announce(e.data.version);});
    navigator.serviceWorker.addEventListener('controllerchange',()=>{lastCheck=0;check();});
    navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(r=>{registration=r;r.update().catch(()=>{});}).catch(()=>{});
  }
  function foreground(){if(!document.hidden){if(pending)hardReload(pending);check();}}
  document.addEventListener('visibilitychange',foreground);
  window.addEventListener('pageshow',foreground);window.addEventListener('focus',foreground);window.addEventListener('online',foreground);
  setInterval(()=>{if(!document.hidden){if(pending)hardReload(pending);check();}},60000);
  // A received release waits until a modal/draft is no longer active.
  setInterval(()=>{if(pending&&!document.hidden&&!draftOpen())hardReload(pending);},3000);
  check();
})();
