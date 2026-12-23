/* Structured workouts for the watch and Zwift (Spec 3), as pure functions: no DOM, no app state.
   Loaded before plan.js (window.LDWorkout) and by the node tests (require).

   A cardio session of the plan can carry "wk", sent by Claude in the import block:
     [{"n":"Warm-up","min":15,"lo":50,"hi":65,"u":"ftp"}, {"rep":3,"steps":[{...},{...}]}, ...]
   n = name (shown in the app only), min = minutes, lo/hi = target range (hi optional), cad = cadence (optional),
   u = unit: ftp (% FTP), w (watts), lthr (% threshold heart rate), pace (% threshold pace).
   A target is never guessed from the description: a step without lo and u is an error, and nothing is sent.

   text(wk) writes the intervals.icu workout text («- 10m 88-93%», a repeat as «3x» with an empty line before and
   after, no repeat inside a repeat). buildDays(state, today) lists what the app hands to the server script
   garmin/push_workouts.py for the next 7 days (table planned_workouts). The script holds the API key, never the app. */
(function(root){
'use strict';
const UNITS={ftp:[30,200],w:[30,1500],lthr:[50,110],pace:[50,130]};
const UNIT_N={ftp:'% FTP',w:'W',lthr:'% LTHR',pace:'% threshold pace'};
const MAX_ITEMS=40,MAX_MIN=360;
const isObj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fin=v=>typeof v==='number'?isFinite(v):typeof v==='string'&&v.trim()!==''&&isFinite(+v);

/* one step → {step} or {err}; label = «step 2» / «step 2.1» */
function cleanStep(x,label){
  if(!isObj(x))return {err:label+' is not a step'};
  if(x.rep!=null||x.steps!=null)return {err:label+': a repeat inside a repeat is not possible'};
  /* min from Claude; sec in a list that was cleaned before (clean is idempotent) */
  const mins=x.min!=null&&x.min!==''?x.min:fin(x.sec)?+x.sec/60:null;
  if(!fin(mins)||+mins<=0)return {err:label+' has no duration'};
  const sec=Math.round(+mins*60/5)*5;
  if(sec<5||sec>MAX_MIN*60)return {err:label+': duration out of range'};
  if(x.lo==null||x.lo===''||x.u==null||x.u==='')return {err:label+' has no target'};
  const u=String(x.u).toLowerCase();
  if(!UNITS[u])return {err:label+': unknown target unit «'+String(x.u).slice(0,10)+'» (use ftp, w, lthr or pace)'};
  if(!fin(x.lo)||(x.hi!=null&&x.hi!==''&&!fin(x.hi)))return {err:label+' has no target'};
  const lo=Math.round(+x.lo),hi=x.hi==null||x.hi===''?lo:Math.round(+x.hi),r=UNITS[u];
  if(hi<lo)return {err:label+': target range is upside down ('+lo+' to '+hi+')'};
  if(lo<r[0]||hi>r[1])return {err:label+': target '+lo+(hi!==lo?'–'+hi:'')+' '+UNIT_N[u]+' is out of range'};
  const s={sec:sec,lo:lo,hi:hi,u:u};
  if(x.n!=null&&String(x.n).trim())s.n=String(x.n).trim().slice(0,40);
  if(x.cad!=null&&x.cad!==''){if(!fin(x.cad)||+x.cad<40||+x.cad>140)return {err:label+': cadence out of range'};s.cad=Math.round(+x.cad);}
  return {step:s};
}
/* the whole list → {wk} (normalised: seconds instead of minutes) or {err} with the first problem in plain words */
function clean(wk){
  if(!Array.isArray(wk)||!wk.length)return {err:'no workout steps'};
  if(wk.length>MAX_ITEMS)return {err:'too many steps (max '+MAX_ITEMS+')'};
  const out=[];
  for(let i=0;i<wk.length;i++){
    const x=wk[i],label='step '+(i+1);
    if(isObj(x)&&(x.rep!=null||x.steps!=null)){
      const n=+x.rep;
      if(!Number.isInteger(n)||n<2||n>30)return {err:label+': repeat count must be 2 to 30'};
      if(!Array.isArray(x.steps)||!x.steps.length)return {err:label+': repeat has no steps'};
      if(x.steps.length>10)return {err:label+': too many steps in the repeat (max 10)'};
      const st=[];
      for(let j=0;j<x.steps.length;j++){const r=cleanStep(x.steps[j],label+'.'+(j+1));if(r.err)return {err:r.err};st.push(r.step);}
      const rp={rep:n,steps:st};if(x.n!=null&&String(x.n).trim())rp.n=String(x.n).trim().slice(0,40);
      out.push(rp);
    }else{const r=cleanStep(x,label);if(r.err)return {err:r.err};out.push(r.step);}
  }
  if(seconds(out)>MAX_MIN*60)return {err:'longer than '+MAX_MIN/60+' hours'};
  return {wk:out};
}
/* the form kept in the plan (same as Claude's: min, not sec), or {err} */
function forPlan(wk){
  const c=clean(wk);if(c.err)return {err:c.err};
  const st=s=>{const o={};if(s.n)o.n=s.n;o.min=Math.round(s.sec/60*1000)/1000;o.lo=s.lo;if(s.hi!==s.lo)o.hi=s.hi;o.u=s.u;if(s.cad)o.cad=s.cad;return o;};
  return {wk:c.wk.map(x=>x.rep?Object.assign(x.n?{n:x.n}:{},{rep:x.rep,steps:x.steps.map(st)}):st(x))};
}
/* can this workout go out as this activity type? VirtualRide (Zwift + watch) or Run (watch) */
function check(wk,type){
  const c=clean(wk);if(c.err)return {ok:false,err:c.err};
  let err=null;
  c.wk.forEach((x,i)=>{(x.rep?x.steps.map((s,j)=>[s,'step '+(i+1)+'.'+(j+1)]):[[x,'step '+(i+1)]]).forEach(q=>{
    if(err)return;const u=q[0].u;
    if(type==='VirtualRide'&&u==='lthr')err=q[1]+' has a heart-rate target. Zwift cannot follow heart-rate targets: ask Claude for % FTP or watts';
    else if(type==='VirtualRide'&&u==='pace')err=q[1]+' has a pace target, which is for runs: ask Claude for % FTP or watts';
    else if(type==='Run'&&(u==='ftp'||u==='w'))err=q[1]+' has a power target: for runs ask Claude for pace or heart rate (lthr)';
  });});
  if(!err&&type!=='VirtualRide'&&type!=='Run')err='only rides and runs are sent';
  return err?{ok:false,err:err}:{ok:true,wk:c.wk};
}

/* ---------- intervals.icu workout text ---------- */
function dur(sec){
  if(sec%60===0)return (sec/60)+'m';
  if(sec<60)return sec+'s';
  return Math.floor(sec/60)+'m'+(sec%60)+'s';
}
function target(s){
  const r=s.lo===s.hi?String(s.lo):s.lo+'-'+s.hi;
  return s.u==='w'?r+'w':s.u==='lthr'?r+'% LTHR':s.u==='pace'?r+'% Pace':r+'%';
}
/* step names stay in the app: free text in a step line could be read as a target by intervals.icu */
const line=s=>'- '+dur(s.sec)+' '+target(s)+(s.cad?' '+s.cad+'rpm':'');
/* wk: the list from Claude or a cleaned one. Returns '' when it is not usable. */
function text(wk){
  const c=clean(wk);
  if(!c.wk)return '';
  const blocks=[];let cur=[];
  c.wk.forEach(x=>{
    if(x.rep){if(cur.length)blocks.push(cur.join('\n'));cur=[];blocks.push([x.rep+'x'].concat(x.steps.map(line)).join('\n'));}
    else cur.push(line(x));
  });
  if(cur.length)blocks.push(cur.join('\n'));
  return blocks.join('\n\n');
}
function seconds(wk){return (wk||[]).reduce((a,x)=>a+(x.rep?x.rep*x.steps.reduce((b,s)=>b+s.sec,0):x.sec||0),0);}
/* short summary for the import preview: «5 steps · 60 min» */
function summary(wk){
  const c=clean(wk);if(c.err)return 'not usable: '+c.err;
  const n=c.wk.reduce((a,x)=>a+(x.rep?x.steps.length:1),0);
  return n+' step'+(n>1?'s':'')+' · '+Math.round(seconds(c.wk)/60)+' min';
}
/* the steps as readable lines for the app: «3 × 10 min 88–93 % FTP» */
function lines(wk){
  const c=clean(wk);if(c.err)return [];
  const m=s=>(s.sec%60?Math.round(s.sec/6)/10:s.sec/60)+' min';
  const t=s=>(s.lo===s.hi?s.lo:s.lo+'–'+s.hi)+(s.u==='w'?' W':' '+UNIT_N[s.u])+(s.cad?' · '+s.cad+' rpm':'');
  const one=s=>(s.n?s.n+': ':'')+m(s)+' '+t(s);
  return c.wk.map(x=>x.rep?x.rep+' × ('+x.steps.map(one).join(' + ')+')':one(x));
}

/* ---------- what goes to the server ---------- */
function hash(str){let h=5381;for(let i=0;i<str.length;i++)h=((h<<5)+h+str.charCodeAt(i))|0;return (h>>>0).toString(16);}
const pad=n=>String(n).padStart(2,'0');
function addDays(s,n){const a=String(s).split('-').map(Number),d=new Date(a[0],a[1]-1,a[2]+n);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());}
const SKIP_MODES={easy:1,short:1,travel:1}; /* Easy, Short and On the road: the planned workout does not apply, it is removed */
/* settings.wko {ride, run}: off unless switched on in Settings */
function enabled(state){const w=state&&state.settings&&state.settings.wko;return {ride:!!(w&&w.ride),run:!!(w&&w.run)};}
/* state → {days:{'YYYY-MM-DD|main':{d,slot,type,name,desc,at,again,h}}, why:{key:reason}} for today and the next 6 days.
   why: sessions of a switched-on sport that are not sent, with the reason. P = LDPlan, S = sessions (optional). */
function buildDays(state,today,P,S){
  P=P||root.LDPlan||(typeof require==='function'?require('./plan.js'):null);
  const on=enabled(state),days={},why={};
  if(!P||!state||(!on.ride&&!on.run))return {days:days,why:why};
  S=S||P.sessionsOf(state.plan);
  for(let i=0;i<7;i++){
    const d=addDays(today,i),day=(state.days||{})[d]||{};
    P.dayPlan(state.plan,d,day,S).forEach(it=>{
      if(!it||it.skip||it.k!=='c'||!it.p||it.id==='NOPLAN')return;
      const sp=P.sport(it.id,it.p),type=sp==='bike'?'VirtualRide':sp==='run'?'Run':null;
      if(!type||(type==='VirtualRide'&&!on.ride)||(type==='Run'&&!on.run))return;
      const key=d+'|'+it.key;
      if(it.mode&&SKIP_MODES[it.mode])return;
      if(it.p.wk==null){why[key]='no workout steps from Claude yet';return;}
      const c=check(it.p.wk,type);
      if(!c.ok){why[key]=c.err;return;}
      const e={d:d,slot:it.key,type:type,name:String(P.shortTitle?P.shortTitle(it.p.t):it.p.t).slice(0,80),desc:text(c.wk)};
      if(it.at&&/^\d{2}:\d{2}$/.test(it.at))e.at=it.at;
      if(day.wkAgain)e.again=String(day.wkAgain);
      e.h=hash(JSON.stringify([e.d,e.slot,e.type,e.name,e.desc,e.at||'',e.again||'']));
      days[key]=e;
    });
  }
  return {days:days,why:why};
}
/* what the app says per session: never «on your watch», it cannot know that.
   entry: buildDays(...).days[key] (or undefined), why: buildDays(...).why[key], srv: {days, sent} read from the table */
function status(key,entry,why,srv){
  if(why)return {k:'no',t:'Not sent: '+why};
  if(!entry)return null;
  const sent=srv&&srv.sent&&srv.sent[key],up=srv&&srv.days&&srv.days[key];
  if(sent&&sent.h===entry.h&&sent.id&&!sent.err)return {k:'ok',t:'Sent to intervals.icu'};
  if(sent&&sent.h===entry.h&&sent.err)return {k:'err',t:'Not sent: '+sent.err};
  return {k:'wait',t:up&&up.h===entry.h?'Waiting for the next server run':'Waiting'};
}

const API={UNITS:UNITS,clean:clean,forPlan:forPlan,check:check,text:text,summary:summary,lines:lines,seconds:seconds,hash:hash,enabled:enabled,buildDays:buildDays,status:status};
root.LDWorkout=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window!=='undefined'?window:globalThis);
