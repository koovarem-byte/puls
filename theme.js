/* Theme selection and seasonal brand assets. Independent of schedule data. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root&&root.document)root.PulsTheme=api;
})(typeof window==='object'?window:null,function(){
  'use strict';
  const names={med:'Красная',purple:'Сине-фиолетовая',winter:'Новогодняя'};
  const colors={med:'#e11d2e',purple:'#07051a',winter:'#0b2b24'};
  const valid=x=>Object.hasOwn(names,x);
  function seasonKey(ms){
    const d=new Date(ms+10800000),m=d.getUTCMonth()+1,day=d.getUTCDate(),y=d.getUTCFullYear();
    return m===12&&day>=20?'puls.theme.season.'+(y+1)+'.r3':m===1&&day<=8?'puls.theme.season.'+y+'.r3':null;
  }
  const get=(s,k)=>{try{return s.getItem(k)}catch(e){return null}};
  const set=(s,k,v)=>{try{s.setItem(k,v)}catch(e){}};
  function current(s,ms=Date.now()){
    const k=seasonKey(ms),base=get(s,'theme'),saved=k&&get(s,k);
    return k?(valid(saved)?saved:'winter'):(valid(base)?base:'med');
  }
  function choose(s,v,ms=Date.now()){
    if(!valid(v))return current(s,ms);
    const k=seasonKey(ms);
    if(k)set(s,k,v);
    if(!k||v!=='winter')set(s,'theme',v);
    return v;
  }
  const ASSETS={
    med:{icon:'icons/med-64.png',type:'image/png',apple:'icons/med-180.png',brand:'icons/med-192.png',manifest:'manifest-med.webmanifest'},
    purple:{icon:'icons/icon.svg',type:'image/svg+xml',apple:'icons/apple-touch-icon.png',brand:'icons/icon.svg',manifest:'manifest-blue.webmanifest'},
    winter:{icon:'icons/winter-64.png',type:'image/png',apple:'icons/winter-180.png',brand:'icons/winter-192.png',manifest:'manifest-winter.webmanifest'}
  };
  function branding(v){return ASSETS[valid(v)?v:'med'];}
  function paint(v){
    const art=branding(v),body=document.body,html=document.documentElement;
    for(const node of [body,html])if(node){node.classList.toggle('med',v==='med');node.classList.toggle('winter',v==='winter');node.classList.remove('season-icon');node.classList.add('themed-icon');}
    document.querySelector('meta[name="theme-color"]').content=colors[v]||colors.med;
    const icon=document.querySelector('link[rel="icon"]'),apple=document.querySelector('link[rel="apple-touch-icon"]'),manifest=document.querySelector('link[rel="manifest"]');
    const attr=(node,key,value)=>{if(node&&node.getAttribute(key)!==value)node.setAttribute(key,value)};
    attr(icon,'href',art.icon);attr(icon,'type',art.type);
    attr(apple,'href',art.apple);attr(manifest,'href',art.manifest);
    document.querySelectorAll('.puls-app-icon').forEach(img=>attr(img,'src',art.brand));
  }
  function init({read,change}){
    const btn=document.getElementById('themeBtn'),dialog=document.getElementById('themeDialog');
    if(!btn||!dialog)return false;
    const storage=(()=>{try{return window.localStorage}catch(e){return null}})();
    let key=seasonKey(Date.now());
    function update(){
      const v=read();
      paint(v);btn.textContent=v==='winter'?'🎄':v==='purple'?'💜':'🩺';
      btn.title='Тема: '+names[v];btn.setAttribute('aria-label','Выбрать тему — '+names[v]);
      dialog.querySelectorAll('[data-theme]').forEach(n=>n.setAttribute('aria-pressed',String(n.dataset.theme===v)));
    }
    function close(){if(dialog.open)dialog.close();}
    btn.onclick=()=>{update();if(!dialog.open){dialog.showModal();dialog.querySelector('[aria-pressed="true"]')?.focus();}};
    dialog.querySelector('.theme-close').onclick=close;
    dialog.addEventListener('click',e=>{if(e.target===dialog){close();return;}const opt=e.target.closest('[data-theme]');if(!opt)return;change(choose(storage,opt.dataset.theme));update();close();});
    dialog.addEventListener('close',()=>btn.focus());
    function tick(){const k=seasonKey(Date.now());if(k!==key){key=k;change(current(storage));update();}}
    setInterval(tick,60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});update();
    return true;
  }
  return {seasonKey,current,choose,branding,paint,init};
});
