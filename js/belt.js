/* Treadmill mode (report «Belt Mode»): a full screen over the app with the speed to set now, the rep, the time left and
   a tone 10 s before every change, so the belt has time. Only for a run whose intervals read clearly from the plan
   (js/endure.js segments); nothing of the session is changed. The clock runs on Date.now(), so it is right after an app
   switch or a reload; the screen stays on (wake lock, js/app.js). Speeds are typed in once (state.belt.speeds), every
   run is kept (state.belt.log['date|slot'] = {id, reps:[km/h per hard rep], of, feel, at}); the next run starts from
   js/endure.js nextSpeed. Both merge field by field like every object of the state (js/sync.js). The running clock is
   local to this device (key .beltrun, not synced): nothing of it is data until the run ends. */
(function(){
'use strict';
const LD=window.LD,E=window.LDEndure;
if(!LD||!E)return;
const esc=LD.esc,RUN=LD.KEY+'.beltrun',$=id=>document.getElementById(id);
const r1=v=>(Math.round(v*10)/10).toFixed(1);
let run=null,view=null,iv=null,stopArm=0;
function keep(){try{if(run)localStorage.setItem(RUN,JSON.stringify(run));else localStorage.removeItem(RUN);}catch(e){}}
const belt=()=>{const s=LD.state;if(!s.belt||typeof s.belt!=='object'||Array.isArray(s.belt))s.belt={};return s.belt;};
const speeds=()=>{const s=((LD.state.belt||{}).speeds)||{};return {easy:E.speedOk(s.easy),hard:E.speedOk(s.hard),jog:E.speedOk(s.jog)};};
const haveSpeeds=()=>{const s=speeds();return !!(s.easy&&s.hard&&s.jog);};
const planText=p=>Array.isArray(p.steps)&&p.steps.length?p.steps.join(', '):String(p.d||'');
const isRunP=p=>!!p&&p.k==='c'&&!!window.LDPlan&&window.LDPlan.sport(p.id,p)==='run';
function segsOf(p){return isRunP(p)?E.segments(planText(p)):null;}
/* the last saved run of this session before day d (else of any treadmill run) and what it suggests */
function lastLog(d,id){
  const L=(LD.state.belt||{}).log||{},ds=Object.keys(L).filter(x=>x.slice(0,10)<d&&L[x]&&Array.isArray(L[x].reps)&&L[x].reps.length).sort();
  const same=ds.filter(x=>L[x].id===id),k=(same.length?same:ds).pop();
  return k?Object.assign({d:k.slice(0,10)},L[k]):null;
}
function suggest(d,id){const l=lastLog(d,id),n=l&&E.nextSpeed(l);return n?Object.assign(n,{d:l.d}):null;}
const FEEL={more:'you had more',right:'it was just right',much:'it was too much'};
function sugText(s){
  if(!s)return '';
  const r=s.lo===s.hi?r1(s.lo):r1(s.lo)+'–'+r1(s.hi);
  return 'Last time '+s.n+' × '+r+(s.held?'':' ('+s.n+' of '+s.of+' reps)')+(s.feel?', '+FEEL[s.feel]:'')+'. '+(s.why==='same'?'Stay at ':'Try ')+r1(s.kmh)+'.';
}
/* under today's open run: only when its intervals read clearly and no mode (Easy / Short / On the road) changes it */
function offer(d,sl,mode,done){
  if(d!==LD.T()||done||mode||!sl||!segsOf(sl.p))return '';
  const s=suggest(d,sl.p.id);
  return '<div class="os-belt"><button class="btn ghost" data-a="beltOpen" data-d="'+d+'" data-k="'+esc(String(sl.key))+'">Start on treadmill</button>'+(s?'<small>'+esc(sugText(s))+'</small>':'')+'</div>';
}

/* ---------- the clock ---------- */
const elapsed=()=>run?Math.max(0,((run.pause||Date.now())-run.t0-run.off)/1000):0;
const KW={easy:'Easy',hard:'Hard',jog:'Jog',cool:'Cool-down'};
function partName(s,i){return s.k==='hard'?'Hard · Rep '+s.rep+' of '+s.of:s.k==='jog'?'Jog · after rep '+s.rep:s.k==='easy'&&i===0?'Warm-up':KW[s.k];}
const spOf=s=>run.sp[E.SPEED_OF[s.k]];
/* finished hard reps get the speed they ended with */
function logReps(at){let ch=false;run.segs.forEach((s,i)=>{if(s.k==='hard'&&i<at.i&&run.reps[s.rep-1]==null){run.reps[s.rep-1]=run.sp.hard;ch=true;}});return ch;}
function ping(n){try{if(LD.beep)LD.beep();if(navigator.vibrate)navigator.vibrate(n>1?[200,100,200]:[150]);}catch(e){}}
function tick(){
  if(!run||run.end)return;
  const at=E.beltAt(run.segs,elapsed());
  let ch=logReps(at);
  if(at.done){finish();return;}
  /* 10 s before a change one tone (only on time: back in the app later, no late tone) */
  if(!run.pause&&at.i<run.segs.length-1&&at.left<=10&&at.left>7&&run.warn!==at.i){run.warn=at.i;ch=true;ping(2);}
  if(run.cur!==at.i){const was=run.cur;run.cur=at.i;ch=true;if(was!=null&&at.seg.sec-at.left<3)ping(1);if(view==='run'){draw();if(ch)keep();return;}}
  if(ch)keep();
  const l=$('bl-left'),b=$('bl-bar');
  if(l)l.textContent=LD.fmtT(Math.ceil(at.left));
  if(b)b.style.width=Math.min(100,elapsed()/E.beltTotal(run.segs)*100).toFixed(1)+'%';
}
function loop(on){clearInterval(iv);iv=on?setInterval(tick,250):null;}

/* ---------- the screen ---------- */
function el(){let e=$('belt');if(!e){e=document.createElement('div');e.id='belt';e.className='belt';e.setAttribute('role','dialog');e.setAttribute('aria-label','Treadmill');document.body.appendChild(e);}return e;}
function close(){view=null;loop(false);const e=$('belt');if(e){e.className='belt';e.innerHTML='';}try{document.body.classList.remove('belt-on');}catch(x){}if(LD.wakeSync)LD.wakeSync();}
function show(){const e=el();e.className='belt show';try{document.body.classList.add('belt-on');}catch(x){}}
function partsLine(segs,sp){
  const out=[];let i=0;
  while(i<segs.length){const s=segs[i];
    if(s.k==='hard'){const j=segs[i+1]&&segs[i+1].k==='jog'?segs[i+1]:null;out.push(s.of+' × '+Math.round(s.sec/60*10)/10+' min hard '+r1(sp.hard)+(j?' / '+Math.round(j.sec/60*10)/10+' min jog '+r1(sp.jog):''));i+=s.of*(j?2:1);continue;}
    out.push(Math.round(s.sec/60)+' min '+(s.k==='cool'?'cool-down':'easy')+' '+r1(sp[E.SPEED_OF[s.k]]));i++;}
  return out.join(' · ');
}
function draw(){
  const e=el();show();
  if(view==='setup'){const s=speeds(),f=(k,lab)=>'<label class="bl-in"><span>'+lab+'</span><input class="in" id="bl-'+k+'" inputmode="decimal" value="'+(s[k]!=null?r1(s[k]):'')+'" placeholder="km/h" aria-label="'+lab+' speed in km/h"></label>';
    e.innerHTML='<div class="bl-box"><div class="bl-h">Set your speeds once</div><p class="bl-sub">The speeds you set on your usual treadmill, in km/h. Hard is only the start: after each run the app suggests the next one.</p>'
      +f('easy','Easy')+f('hard','Hard')+f('jog','Jog')+'<div class="bl-row"><button class="btn" data-a="beltSave">Save</button><button class="btn ghost" data-a="beltClose">Cancel</button></div></div>';return;}
  if(view==='ready'){const R=run.pre,s=R.sug;
    e.innerHTML='<div class="bl-box"><div class="bl-h">'+esc(R.name)+' · '+Math.round(E.beltTotal(R.segs)/60)+' min</div><p class="bl-sub">'+esc(partsLine(R.segs,R.sp))+'</p>'
      +(s?'<p class="bl-sub"><b>'+esc(sugText(s))+'</b></p>':'')+'<p class="bl-sub">A tone 10 s before every change. Keep the app open: the screen stays on.</p>'
      +'<div class="bl-row"><button class="btn os-go" data-a="beltGo">Start</button><button class="btn ghost" data-a="beltSpeeds">Speeds</button><button class="btn ghost" data-a="beltClose">Close</button></div></div>';return;}
  if(view==='end'){const n=run.reps.filter(v=>v!=null).length,hs=run.reps.filter(v=>v!=null),lo=hs.length?Math.min.apply(null,hs):null,hi=hs.length?Math.max.apply(null,hs):null;
    e.innerHTML='<div class="bl-box"><div class="bl-h">'+(n?'Done · '+n+' of '+run.of+' reps at '+(lo===hi?r1(lo):r1(lo)+'–'+r1(hi)):'Stopped before the first rep')+'</div>'
      +(n?'<p class="bl-sub">How was the last rep?</p><div class="bl-row bl-feel"><button class="btn" data-a="beltFeel" data-v="more">Had more</button><button class="btn" data-a="beltFeel" data-v="right">Just right</button><button class="btn" data-a="beltFeel" data-v="much">Too much</button></div><button class="os-link" data-a="beltFeel" data-v="">Save without an answer</button>'
        :'<p class="bl-sub">Nothing to save.</p><div class="bl-row"><button class="btn" data-a="beltFeel" data-v="">Close</button></div>')+'</div>';return;}
  /* running */
  const at=E.beltAt(run.segs,elapsed());if(at.done){finish();return;}
  const s=at.seg,nx=run.segs[at.i+1];
  e.innerHTML='<div class="bl-run"><div class="bl-top"><span>'+esc(run.name)+'</span><button class="os-link" data-a="beltStop">'+(Date.now()-stopArm<3000?'Tap again to stop':'Stop')+'</button></div>'
    +'<div class="bl-what">'+esc(partName(s,at.i))+'</div>'
    +'<div class="bl-kmh"><b>'+r1(spOf(s))+'</b><small>km/h</small></div>'
    +'<div class="bl-left" id="bl-left" role="timer">'+LD.fmtT(Math.ceil(at.left))+'</div>'
    +'<div class="bl-next">'+(nx?'Next: '+esc((nx.k==='hard'?'hard · rep '+nx.rep:KW[nx.k].toLowerCase())+' '+r1(spOf(nx))):'Last part')+'</div>'
    +'<div class="bl-adj"><button class="btn ghost" data-a="beltAdj" data-v="-0.2" aria-label="0.2 km/h slower">−0.2</button><button class="btn ghost" data-a="beltAdj" data-v="0.2" aria-label="0.2 km/h faster">+0.2</button></div>'
    +'<div class="bl-track"><i id="bl-bar" style="width:'+Math.min(100,elapsed()/E.beltTotal(run.segs)*100).toFixed(1)+'%"></i></div>'
    +'<div class="bl-row"><button class="btn ghost" data-a="beltPause">'+(run.pause?'Resume':'Pause')+'</button></div>'
    +(run.pause?'<p class="bl-sub">Paused. The clock waits.</p>':'')+'</div>';
}
function finish(){if(!run)return;logReps(E.beltAt(run.segs,elapsed()));run.end=Date.now();view='end';keep();loop(false);if(LD.wakeSync)LD.wakeSync();draw();}
/* the run goes into the log (only with a finished rep); the clock of this device is cleared */
function save(feel){
  const n=run?run.reps.filter(v=>v!=null).length:0;let msg='Closed';
  if(run&&n){const B=belt();B.log=B.log&&typeof B.log==='object'&&!Array.isArray(B.log)?B.log:{};
    const e={id:run.id,reps:run.reps.filter(v=>v!=null),of:run.of,at:new Date(run.end||Date.now()).toISOString()};if(feel)e.feel=feel;
    B.log[run.d+'|'+run.k]=e;LD.save(); /* one entry per day and session (morning / evening), like fb */const s=E.nextSpeed(e);msg='Saved'+(s?'. Next time: '+(s.why==='same'?'stay at ':'try ')+r1(s.kmh)+' km/h':'');}
  run=null;keep();close();LD.toast(msg);LD.render();
}
/* back in the app or after a reload: a run of an earlier session (over 4 h) is saved as it is, a current one goes on */
function resume(){
  let o=null;try{o=JSON.parse(localStorage.getItem(RUN)||'null');}catch(e){}
  if(!o||!o.t0||!Array.isArray(o.segs))return;
  run=o;
  if(!run.end&&Date.now()-run.t0>4*3600e3){finish();save(null);return;}
  view=run.end?'end':'run';draw();if(!run.end)loop(true);
  if(LD.wakeSync)LD.wakeSync();
}

Object.assign(LD.ACT,{
  beltOpen:el2=>{
    const d=el2.dataset.d,k=el2.dataset.k;if(run&&!run.end){view='run';draw();loop(true);return;}
    const sl=window.LDOS&&window.LDOS.slots(d).find(x=>String(x.key)===k),segs=sl&&segsOf(sl.p);
    if(!segs){LD.toast('No treadmill mode for this session');return;}
    if(LD.audioWake)LD.audioWake(); /* a tap: iOS only plays a tone after one */
    const s=suggest(d,sl.p.id),sp=speeds();
    run={pre:{d:d,k:k,id:sl.p.id,name:LD.planName(sl.p),segs:segs,sug:s,sp:Object.assign({},sp,{hard:s?s.kmh:sp.hard})}};
    view=haveSpeeds()?'ready':'setup';draw();
  },
  beltSpeeds:()=>{view='setup';draw();},
  beltSave:()=>{
    const v={};let bad=false;['easy','hard','jog'].forEach(k=>{const e=$('bl-'+k),n=e?E.speedOk(e.value):null;if(n==null)bad=true;v[k]=n;});
    if(bad){LD.toast('Speeds between 3 and 25 km/h, please');return;}
    const B=belt();B.speeds=Object.assign({},B.speeds||{},v);LD.save();
    if(run&&run.pre){const s=run.pre.sug;run.pre.sp=Object.assign({},v,{hard:s?s.kmh:v.hard});view='ready';draw();}else close();
  },
  beltGo:()=>{
    if(!run||!run.pre)return;const R=run.pre;if(LD.audioWake)LD.audioWake();
    run={d:R.d,k:R.k,id:R.id,name:R.name,segs:R.segs,of:(R.segs.find(s=>s.k==='hard')||{}).of||0,sp:R.sp,reps:[],t0:Date.now(),off:0,pause:null,cur:null,warn:null};
    keep();view='run';draw();loop(true);if(LD.wakeSync)LD.wakeSync();
  },
  beltAdj:el2=>{
    if(!run||run.end)return;const at=E.beltAt(run.segs,elapsed());if(at.done)return;
    const k=E.SPEED_OF[at.seg.k],v=E.speedOk(run.sp[k]+(+el2.dataset.v));if(v==null)return;
    run.sp[k]=v;keep();draw();
  },
  beltPause:()=>{
    if(!run||run.end)return;
    if(run.pause){run.off+=Date.now()-run.pause;run.pause=null;if(LD.audioWake)LD.audioWake();}else run.pause=Date.now();
    keep();draw();
  },
  beltStop:()=>{if(!run||run.end)return;if(Date.now()-stopArm<3000){stopArm=0;finish();return;}stopArm=Date.now();draw();},
  beltFeel:el2=>{const v=el2.dataset.v;save(FEEL[v]?v:null);},
  beltClose:()=>{if(run&&run.t0&&!run.end){view='run';draw();return;}if(run&&!run.t0)run=null;close();}
});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&run&&run.t0&&!run.end){if(LD.audioWake)LD.audioWake();tick();}});

window.LDBelt={offer:offer,segsOf:segsOf,suggest:suggest,sugText:sugText,resume:resume,tick:tick,
  on:()=>!!(run&&run.t0&&!run.end),cur:()=>run,view:()=>view};
resume();
})();
