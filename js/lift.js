/* Strength templates and data import as pure functions: no DOM, no app state of its own.
   Loaded before app.js (window.LDLift) and by the node tests (require).
   Templates live in the private app data as state.plan.templates:
     {KEY:{t,d,max,note,ex:[exercise],past:[exercise]}}
   exercise: {id,n,s,r:[min,max],rest,kg,note,g,opt,sg,low,bw,sec,wu,alt}
     id   stable id: the history of every logged set is stored under it
     n    name   s sets   r reps (or seconds with sec)   rest "90 s"/"2 min"
     kg   weight for the next session (a suggestion, the log still starts from the last time)
     g    superset group: exercises of one template with the same g alternate
     opt  1 = optional (isolation as a buffer when time runs short)
     sg   swap group: exercises with the same sg can replace each other for one day
   past: exercises that were logged for the template earlier but are not in the plan any more (history stays readable). */
(function(root){
'use strict';
const isDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const cp=o=>o==null?o:JSON.parse(JSON.stringify(o));
const key=k=>String(k).toUpperCase().replace(/[^A-Z0-9_]/g,'');
const num=v=>{if(v==null||v==='')return null;const n=typeof v==='number'?v:parseFloat(String(v).replace(',','.'));return isFinite(n)?n:null;};
const slug=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'').slice(0,10)||'ex'+Math.random().toString(36).slice(2,6);

/* ---------- exercises and templates ---------- */
function normEx(e,warn,where){
  if(!e||typeof e!=='object'){return null;}
  const n=String(e.n||e.name||'').slice(0,80),id=String(e.id||'').replace(/[^A-Za-z0-9_]/g,'').slice(0,16)||slug(n);
  if(!n&&!e.id){warn.push((where||'Exercise')+' skipped (no name)');return null;}
  let r=e.r!=null?e.r:e.reps;
  r=Array.isArray(r)?r.map(num).filter(v=>v!=null):(num(r)!=null?[num(r)]:[8]);
  if(!r.length)r=[8];if(r.length<2)r=[r[0],r[0]];
  const x={id:id,n:n||id,s:Math.max(1,Math.min(10,parseInt(e.s!=null?e.s:e.sets,10)||3)),r:[Math.min(r[0],r[1]),Math.max(r[0],r[1])],rest:String(e.rest||e.pause||'90 s').slice(0,12)};
  const kg=num(e.kg);if(kg!=null)x.kg=kg;
  if(e.note)x.note=String(e.note).slice(0,200);
  const g=e.g!=null?e.g:e.group;if(g)x.g=String(g).slice(0,12);
  if(e.opt)x.opt=1;if(e.sg)x.sg=String(e.sg).slice(0,16);
  if(e.low)x.low=1;if(e.bw)x.bw=1;if(e.sec)x.sec=1;if(e.wu==='bar'||e.wu==='db')x.wu=e.wu;
  if(Array.isArray(e.alt)){const a=e.alt.map(q=>normEx(q,warn,n+' alternative')).filter(Boolean);if(a.length)x.alt=a;}
  return x;
}
function parseTemplates(o,warn){
  const out={};
  Object.keys(o||{}).forEach(k=>{
    const v=o[k]||{},id=key(k);
    if(!id||!Array.isArray(v.ex)||!v.ex.length){warn.push('Template '+k+' skipped (no exercises)');return;}
    const seen={},ex=[];
    v.ex.forEach(e=>{const x=normEx(e,warn,'Template '+id);if(x&&!seen[x.id]){seen[x.id]=1;ex.push(x);}});
    if(!ex.length){warn.push('Template '+k+' skipped (no valid exercises)');return;}
    const t={t:String(v.t||v.n||id).slice(0,80),d:String(v.d||'').slice(0,400),ex:ex};
    if(num(v.max)>0)t.max=Math.round(num(v.max));
    if(v.old)t.old=1; /* history only: the exercises of earlier sessions, no plan session is created */
    if(v.note)t.note=String(v.note).slice(0,300);
    const past=(Array.isArray(v.past)?v.past:[]).map(e=>normEx(e,warn,'Template '+id+' past')).filter(p=>p&&!seen[p.id]);
    if(past.length)t.past=past;
    out[id]=t;
  });
  return out;
}

/* ---------- logged sessions, tests, weights, notes ---------- */
/* a set as [kg,reps] or [kg,reps,rir] or {kg,reps,rir} */
function normSet(s){
  let kg,reps,rir;
  if(Array.isArray(s)){kg=num(s[0]);reps=num(s[1]);rir=num(s[2]);}
  else if(s&&typeof s==='object'){kg=num(s.kg);reps=num(s.reps);rir=num(s.rir);}
  else return null;
  if(reps==null)return null;
  const o={kg:kg,reps:reps};if(rir!=null)o.rir=rir;return o;
}
function parseSessions(a,warn){
  const out=[];
  (a||[]).forEach((z,i)=>{
    if(!z||!isDate(z.date)||!z.type){warn.push('Session '+(i+1)+' skipped (needs date and type)');return;}
    const s={date:z.date,type:key(z.type),sets:{}};
    Object.keys(z.sets||{}).forEach(id=>{const L=(z.sets[id]||[]).map(normSet);if(L.length&&L.every(x=>x))s.sets[id]=L;else if(L.length)warn.push(z.date+' '+id+': some sets skipped');});
    ['min','feel','energy'].forEach(f=>{const v=num(z[f]);if(v!=null)s[f]=v;});
    if(z.note)s.note=String(z.note).slice(0,300);
    out.push(s);
  });
  return out;
}
function parseData(o){
  const warn=[],x={warn:warn};
  if(o.templates&&typeof o.templates==='object'&&!Array.isArray(o.templates))x.templates=parseTemplates(o.templates,warn);
  if(Array.isArray(o.sessions))x.sessions=parseSessions(o.sessions,warn);
  if(o.bench&&typeof o.bench==='object'){
    x.bench={};
    Object.keys(o.bench).forEach(id=>{
      const L=(Array.isArray(o.bench[id])?o.bench[id]:[]).filter(e=>e&&isDate(e.date)&&num(e.v)!=null).map(e=>{const r={date:e.date,v:num(e.v)};if(e.note)r.note=String(e.note).slice(0,200);return r;});
      if(L.length)x.bench[id]=L;else warn.push('Tests '+id+' skipped');
    });
  }
  if(o.weights&&typeof o.weights==='object'){x.weights={};Object.keys(o.weights).forEach(d=>{const v=num(o.weights[d]);if(isDate(d)&&v!=null&&v>20&&v<300)x.weights[d]=v;else warn.push('Weight '+d+' skipped');});}
  if(o.notes&&typeof o.notes==='object'){x.notes={};Object.keys(o.notes).forEach(d=>{if(isDate(d)&&o.notes[d])x.notes[d]=String(o.notes[d]).slice(0,500);});}
  return x;
}
const hasData=x=>!!(x&&(x.templates||x.sessions||x.bench||x.weights||x.notes));

/* ---------- apply to a state ---------- */
function mergeTemplates(plan,T){
  delete plan.auto; /* a plan with own templates is no longer the untouched default */
  plan.templates=plan.templates&&typeof plan.templates==='object'?plan.templates:{};
  plan.sessions=plan.sessions&&typeof plan.sessions==='object'?plan.sessions:{};
  Object.keys(T||{}).forEach(k=>{
    plan.templates[k]=cp(T[k]);
    if(T[k].old)return;
    if(!plan.sessions[k]){plan.sessions[k]={t:'Strength · '+T[k].t,d:T[k].d||'',k:'s',tm:k,tags:['legs','upper']};if(T[k].max)plan.sessions[k].min=T[k].max;}
    else if(T[k].max&&plan.sessions[k].k==='s')plan.sessions[k].min=T[k].max;
  });
}
const sessionKey=z=>z.date+'|'+z.type;
/* same date + same template = replace; exercises the file does not mention stay as they were */
function mergeSessions(state,L){
  const idx={};state.sessions=state.sessions||[];
  state.sessions.forEach(z=>{if(z.type!=='cardio')idx[sessionKey(z)]=z;});
  let added=0,replaced=0;
  L.forEach(n=>{
    const o=idx[sessionKey(n)];
    if(o){
      o.sets=Object.assign({},o.sets||{},cp(n.sets));
      ['min','feel','energy'].forEach(f=>{if(n[f]!=null)o[f]=n[f];});
      if(n.note!=null)o.note=n.note;
      replaced++;
    }else{
      const z={id:'imp-'+n.date+'-'+n.type,date:n.date,type:n.type,sets:cp(n.sets),note:n.note||''};
      ['min','feel','energy'].forEach(f=>{if(n[f]!=null)z[f]=n[f];});
      state.sessions.push(z);idx[sessionKey(z)]=z;added++;
    }
  });
  return {added:added,replaced:replaced};
}
function applyData(state,x){
  const r={templates:0,added:0,replaced:0,tests:0,weights:0,weightsKept:0,notes:0};
  if(x.templates){state.plan=state.plan||{};mergeTemplates(state.plan,x.templates);r.templates=Object.keys(x.templates).length;}
  if(x.sessions){const m=mergeSessions(state,x.sessions);r.added=m.added;r.replaced=m.replaced;}
  if(x.bench){
    state.bench=state.bench||{};
    Object.keys(x.bench).forEach(id=>{
      const es=state.bench[id]=state.bench[id]||[];
      x.bench[id].forEach(n=>{const e=es.find(q=>q.date===n.date);if(e){e.v=n.v;if(n.note)e.note=n.note;}else es.push(cp(n));r.tests++;});
      es.sort((a,b)=>a.date<b.date?-1:1);
    });
  }
  if(x.weights){state.weights=state.weights||{};Object.keys(x.weights).forEach(d=>{const cur=state.weights[d];if(cur==null){state.weights[d]=x.weights[d];r.weights++;}else if(cur!==x.weights[d])r.weightsKept++;});}
  if(x.notes){
    state.days=state.days||{};
    Object.keys(x.notes).forEach(d=>{
      const day=state.days[d]=state.days[d]||{},cur=String(day.note||'');
      if(!cur){day.note=x.notes[d];r.notes++;}
      else if(cur.indexOf(x.notes[d])<0){day.note=cur+' · '+x.notes[d];r.notes++;}
    });
  }
  return r;
}
/* readable preview lines for the Check step; state is not changed */
function diffLines(state,x,fmtD,bench){
  fmtD=fmtD||(d=>d);
  /* bench(id) → {n:'Back squat 5RM', f:v=>'100 kg'}: plain names and units instead of test codes */
  const B=id=>(bench&&bench(id))||{n:id,f:v=>String(v)};
  const L=[],plan=(state&&state.plan)||{},ct=plan.templates||{};
  Object.keys(x.templates||{}).forEach(k=>{
    const n=x.templates[k];
    L.push((ct[k]?'Template '+k+' replaced: ':'New template '+k+': ')+n.t+' · '+n.ex.length+' exercises'+(n.max?' · max '+n.max+' min':''));
  });
  if(x.sessions){
    const have={};((state&&state.sessions)||[]).forEach(z=>{if(z.type!=='cardio')have[sessionKey(z)]=1;});
    const rep=x.sessions.filter(z=>have[sessionKey(z)]).length;
    L.push('Strength sessions: '+(x.sessions.length-rep)+' new'+(rep?', '+rep+' replaced (same date and template)':''));
  }
  Object.keys(x.bench||{}).forEach(id=>{
    const es=((state&&state.bench)||{})[id]||[];
    const b=B(id);
    x.bench[id].forEach(n=>{const e=es.find(q=>q.date===n.date);L.push(b.n+' · '+fmtD(n.date)+': '+b.f(n.v)+(e&&e.v!==n.v?' (was '+b.f(e.v)+')':e?' (same)':''));});
  });
  if(x.weights){
    const ds=Object.keys(x.weights).sort(),cur=(state&&state.weights)||{};
    const nw=ds.filter(d=>cur[d]==null).length,kept=ds.filter(d=>cur[d]!=null&&cur[d]!==x.weights[d]).length;
    L.push('Body weight: '+nw+' new'+(kept?', '+kept+' kept as they are (already entered)':''));
  }
  if(x.notes)L.push('Day notes: '+Object.keys(x.notes).length);
  return L;
}

/* ---------- the gym log: pure helpers ---------- */
const r2=n=>Math.round(n*100)/100;
/* «90 s», «2–3 min», also with decimals from an imported plan: «1.5 min» / «1,5 min» = 90 s (not 5 min) */
function restSec(ex){const m=String((ex&&ex.rest)||'').replace(/(\d),(\d)/g,'$1.$2').match(/(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?\s*(min|s)/);if(!m)return 90;const a=+m[1],b=m[2]?+m[2]:a;return Math.round((a+b)/2*(m[3]==='min'?60:1));}
/* body-weight lifts (pull-ups, dips …): per session the best reps and the most added weight, by date */
function bwSeries(sessions,exId){
  const by={};
  (sessions||[]).forEach(z=>{if(!z||z.type==='cardio')return;((z.sets||{})[exId]||[]).forEach(x=>{if(!x||x.reps==null)return;
    const o=by[z.date]||(by[z.date]={d:z.date,reps:0,kg:0,top:null});const kg=x.kg>0?+x.kg:0;
    if(x.reps>o.reps)o.reps=x.reps;if(kg>o.kg)o.kg=kg;
    if(!o.top||kg>o.top.kg||(kg===o.top.kg&&x.reps>o.top.reps))o.top={kg:kg,reps:x.reps};});});
  return Object.keys(by).sort().map(k=>by[k]);
}
/* the last session with logged sets of an exercise before a date, of the same template first, else of any template:
   {date, sets} or null */
function lastOf(sessions,exId,tm,before){
  const has=z=>z&&z.type!=='cardio'&&z.date<before&&((z.sets||{})[exId]||[]).some(x=>x&&x.reps!=null);
  const pick=a=>a.sort((a1,b1)=>a1.date<b1.date?1:-1)[0];
  const L=(sessions||[]).filter(has),z=pick(L.filter(q=>q.type===tm))||pick(L.slice());
  return z?{date:z.date,sets:z.sets[exId].filter(x=>x&&x.reps!=null)}:null;
}
/* last logged sets of an exercise before a date (see lastOf) */
function lastSetsOf(sessions,exId,tm,before){const z=lastOf(sessions,exId,tm,before);return z?z.sets:[];}
/* what a set is filled with before you log it: last time's set (same number, else the last one); the template weight when it is higher */
function suggest(ex,last,i){
  const l=last&&last.length?last[Math.min(i,last.length-1)]:null;
  let kg=l&&l.kg!=null?l.kg:null;
  if(ex.kg!=null&&(kg==null||ex.kg>kg))kg=ex.kg;
  return {kg:kg,reps:l&&l.reps!=null?l.reps:(ex.r?ex.r[0]:8)};
}
/* + / − buttons: 2.5 kg or 1 rep (5 s for timed sets); never below 0. st = the exercise's own step (Settings of the
   exercise in the log, state.liftStep): kg for weights, seconds for timed sets */
function stepVal(v,d){return Math.max(0,r2((v==null?0:v)+d));}
const okStep=st=>typeof st==='number'&&isFinite(st)&&st>0&&st<=50;
const stepOf=(ex,field,st)=>field==='kg'?(okStep(st)&&!(ex&&ex.sec)?st:2.5):(ex&&ex.sec?(okStep(st)?st:5):1);
/* the step a suggestion moves by: the own one, else as before (5 kg for leg lifts, 2.5 kg, 5 s for timed sets) */
const advStep=(ex,st)=>okStep(st)?st:ex&&ex.sec?5:ex&&ex.low?5:2.5;
/* Next weight (or seconds for timed sets) for an exercise, from its last session. Never applied by itself: the log
   shows it with its reason and one tap puts it into the open sets.
   last = {date, sets:[{kg,reps,rir}]} (lastOf); ctx = {date, step, mode:'easy'|'short'|'travel'|null, deload, pain, red}
     pain: a pain or «ill» entry today or after the last session; red: today's traffic light is red.
   Returns null without enough data, else {dir:'up'|'same'|'down', field:'kg'|'reps', v, reps (up: start at the bottom
   of the range, else null), why:'3×10 at RIR 2 last time', step}.
   Order: the last session decides (reps against the range, RIR, missed sets); then the day can only make it lighter:
   red light, deload week (about −10 %), Easy and a break of more than 2 weeks go down one step, pain and «Short»
   allow no increase. Up and down land on multiples of the step (loadable); «same» keeps last time's weight. */
function advise(ex,last,ctx){
  ctx=ctx||{};
  const sets=last&&Array.isArray(last.sets)?last.sets.filter(x=>x&&typeof x.reps==='number'&&isFinite(x.reps)):[];
  if(!ex||!ex.r||!sets.length)return null;
  const sec=!!ex.sec,field=sec?'reps':'kg',step=advStep(ex,ctx.step),lo=ex.r[0],hi=ex.r[1],n=sets.length,want=ex.s||n;
  const kgs=sets.map(x=>typeof x.kg==='number'&&isFinite(x.kg)?x.kg:null);
  if(!sec&&!ex.bw&&kgs.every(v=>v==null))return null; /* weights never logged: nothing to build on */
  /* different weights per set (top set and lighter ones, a pyramid): one value for all open sets would be too heavy,
     so no advice; every set keeps its own last weight (suggest) */
  if(!sec){const k=ex.bw?kgs.map(v=>v||0):kgs.filter(v=>v!=null);if(k.some(v=>v!==k[0]))return null;} /* body-weight lifts: no kg = 0 added */
  const base=sec?Math.max.apply(null,sets.map(x=>x.reps)):Math.max.apply(null,kgs.map(v=>v||0));
  const reps=sets.map(x=>x.reps),rirs=sets.map(x=>x.rir).filter(v=>typeof v==='number'),minRir=rirs.length===n?Math.min.apply(null,rirs):null;
  const u=sec?' s':'',same=reps.every(v=>v===reps[0]);
  const txt=(same?n+'×'+reps[0]+u:reps.join(', ')+(sec?' s':' reps'))+(minRir!=null?' at RIR '+(minRir>=3?'3+':minRir):'')+' last time';
  /* 1. the last session */
  let dir,why=txt;
  const below=reps.filter(v=>v<lo).length;
  if(below*2>n){dir='down';why=txt+', under '+lo+u;}
  else if(n<want){dir='same';why=n+' of '+want+' sets last time';}
  else if(reps.every(v=>v>=hi)){if(minRir===0){dir='same';why=txt+': hold it once more';}else dir='up';}
  else if(minRir!=null&&minRir>=3&&!below)dir='up';
  else{dir='same';why=txt+', aim for '+hi+u;}
  /* 2. the day: only ever lighter */
  const gap=isDate(ctx.date)&&isDate(last.date)?Math.round((Date.parse(ctx.date)-Date.parse(last.date))/864e5):0;
  let cut=0; /* 1 = one step down, 2 = about −10 % */
  if(ctx.red){dir='down';why='Red light today';cut=1;}
  else if(ctx.deload){dir='down';why='Deload week';cut=2;}
  else if(ctx.mode==='easy'||ctx.mode==='travel'){dir='down';why='Easy day';cut=1;}
  else if(gap>14){dir='down';why='Last time '+Math.round(gap/7)+' weeks ago';cut=1;}
  else if(dir==='up'&&noUpWhy(ctx)){dir='same';why=noUpWhy(ctx);}
  /* 3. the value */
  let v=base;
  if(dir!=='same'){
    v=onGrid(base,dir,step,cut);
    if(sec&&dir==='down'&&v<step)v=Math.min(base,step);
    if(dir==='down'&&v>=base){dir='same';v=base;}
  }
  return {dir:dir,field:field,v:v,reps:dir==='up'&&!sec?lo:null,why:why,step:step};
}
/* the one rule set for every suggestion (advise() between sessions, liveSets() between sets): the day never allows
   an increase with pain, a red light, «Short», «Easy», «On the road» or in a deload week. The reason, or null. */
function noUpWhy(ctx){
  ctx=ctx||{};
  if(ctx.pain)return 'Pain noted: no increase';
  if(ctx.red)return 'Red light today: no increase';
  if(ctx.deload)return 'Deload week: no increase';
  if(ctx.mode==='easy'||ctx.mode==='travel')return 'Easy day: no increase';
  if(ctx.mode==='short')return 'Short day: no increase';
  return null;
}
/* one step up or down on the step grid (loadable weights); cut 2 = about −10 % (at least one step); never below 0 */
function onGrid(base,dir,step,cut){
  const eps=1e-9;
  if(dir==='up')return r2((Math.floor(base/step+eps)+1)*step);
  const t=cut===2?base-Math.max(step,base*0.1):base-step;
  return Math.max(0,r2(Math.min(Math.round(t/step)*step,Math.ceil(base/step-eps)*step-step)));
}
/* What every set of an exercise shows today, in one place (gym log rows, + / −, ✓ and «Use» read it):
     logged  a set ticked today: as logged
     own     typed, + / −, «Use», «Keep» or a set taken back: always wins, never changed by the app
     carry   «Say it once»: an open set without its own value takes the change of the nearest earlier set that has one
             (logged or own) against that set's own start value; per set, so a pyramid 70/75/80 with +5 becomes
             75/80/85, and a new exercise without history takes the typed weight itself
     live    the first open set after a logged one: one step up when that set reached the top of the range with 2 or
             more reps left, one step down when it fell short of the range (0–1 left, or no RIR); never up on a day of
             noUpWhy(ctx). keep = the value without the step («Keep»)
     base    last time's set of the same number (suggest)
   cur = today's sets of the exercise, drafts[i] = {kg,reps,rir} not logged yet, lastS = last time's sets,
   ctx = {step, pain, red, mode, deload}. Timed sets (sec) get no carry and no live step. Pure: changes nothing. */
function liveSets(ex,cur,drafts,lastS,ctx){
  ctx=ctx||{};cur=cur||[];drafts=drafts||[];
  const out=[],n=(ex&&ex.s)||0,sec=!!(ex&&ex.sec),isN=v=>typeof v==='number'&&isFinite(v);
  for(let i=0;i<n;i++){
    const v=cur[i]||{},dr=drafts[i]||{},b=suggest(ex,lastS,i);
    if(v.reps!=null){out.push({kg:sec?null:v.kg,reps:v.reps,rir:v.rir,src:'logged',base:b.kg});continue;}
    const o={kg:b.kg,reps:dr.reps!=null?dr.reps:b.reps,rir:dr.rir,src:'base',base:b.kg};
    if(!sec&&isN(dr.kg)){o.kg=dr.kg;o.src='own';}
    else if(!sec&&isN(v.kg)){o.kg=v.kg;o.src='own';}
    else if(!sec){
      for(let k=i-1;k>=0;k--){const p=out[k];if(!(p.src==='logged'||p.src==='own')||!isN(p.kg))continue;
        const kg=!isN(p.base)||!isN(b.kg)?p.kg:Math.max(0,r2(b.kg+p.kg-p.base));
        if(kg!==b.kg){o.kg=kg;o.src='carry';o.from=k;o.d=isN(p.base)&&isN(b.kg)?r2(p.kg-p.base):null;}
        break;}
    }
    out.push(o);
  }
  /* the live step: only the first open set, right after a logged one */
  const j=out.findIndex(o=>o.src!=='logged');
  if(sec||!ex.r||j<1||out[j].src==='own')return out;
  const p=out[j-1],o=out[j],lo=ex.r[0],hi=ex.r[1],kg=isN(o.kg)?o.kg:(ex.bw?0:null);
  if(kg==null||!isN(p.reps))return out;
  let dir=null,why='';
  if(p.reps<lo&&(p.rir==null||p.rir<=1)){dir='down';why='set '+j+' fell short of '+lo+' reps';}
  else if(p.reps>=hi&&p.rir!=null&&p.rir>=2&&!noUpWhy(ctx)){dir='up';why='set '+j+' had room ('+p.reps+' reps, '+(p.rir>=3?'3+':p.rir)+' left)';}
  if(!dir)return out;
  const nv=onGrid(kg,dir,advStep(ex,ctx.step),1);
  if(nv===kg||(dir==='down'&&nv>kg))return out;
  out[j]=Object.assign({},o,{kg:nv,src:'live',dir:dir,why:why,keep:kg});
  return out;
}
/* where to go back to after a reload: the next open set after the exercise logged last (in list order; a superset
   goes on with the partner that has fewer sets), else the first open set at all. {id,i} or null */
function resumeAt(list,z){
  list=list||[];
  const d=e=>doneSets(z,e.id),open=e=>d(e)<e.s;
  let k=-1;list.forEach((e,q)=>{if(d(e))k=q;});
  let ex=null;
  if(k>=0){
    const g=list[k].g,grp=g?list.filter(e=>e.g===g&&open(e)):[];
    if(grp.length)ex=grp.reduce((a,e)=>d(e)<d(a)?e:a,grp[0]);
    else ex=open(list[k])?list[k]:list.slice(k+1).find(open)||null;
  }
  ex=ex||list.find(open)||null;
  if(!ex)return null;
  const s=(z&&z.sets&&z.sets[ex.id])||[];
  let i=0;while(i<ex.s&&s[i]&&s[i].reps!=null)i++;
  return {id:ex.id,i:i};
}
/* the template's exercises with today's swaps applied: swap = {originalId: otherId} */
function effectiveList(list,swap,all){
  return (list||[]).map(ex=>{
    const o=swap&&swap[ex.id],a=o&&all&&all[o];
    return a?Object.assign({},a,{g:ex.g,opt:ex.opt,swapOf:ex.id}):ex;
  });
}
/* who can replace an exercise today (machine taken): its own alternatives, then every known exercise of the same swap group */
function candidates(ex,list,all){
  const out=[],seen={};(list||[]).forEach(q=>{seen[q.id]=1;});seen[ex.id]=1;
  const add=a=>{if(a&&a.id&&!seen[a.id]){seen[a.id]=1;out.push(a);}};
  (ex.alt||[]).forEach(add);
  if(ex.sg)Object.keys(all||{}).sort().forEach(k=>{if(all[k].sg===ex.sg)add(all[k]);});
  return out;
}
/* is this exercise the last one of its superset group (or not in one)? Only then the rest timer starts */
function isGroupLast(list,i){
  const g=list[i]&&list[i].g;if(!g)return true;
  for(let j=i+1;j<list.length;j++)if(list[j].g===g)return false;
  return true;
}
/* rest after this set? Also when the later partners of the superset have no open sets left (50 agents #11) */
function restAfter(list,i,open){
  if(isGroupLast(list,i))return true;
  const g=list[i].g;
  for(let j=i+1;j<list.length;j++)if(list[j].g===g&&open(list[j]))return false;
  return true;
}
const doneSets=(z,id)=>((z&&z.sets&&z.sets[id])||[]).filter(x=>x&&x.reps!=null).length;
function volume(z){
  let kgs=0,sets=0;
  Object.keys((z&&z.sets)||{}).forEach(id=>(z.sets[id]||[]).forEach(x=>{if(x&&x.reps!=null){sets++;if(x.kg>0&&!x.sec)kgs+=x.kg*x.reps;}}));
  return {sets:sets,volume:Math.round(kgs)};
}
/* time budget: minutes used since the first set, left until the template's max, and the estimate for the sets still open */
function budget(z,list,max,now){
  const used=z&&z.start?Math.max(0,Math.round((now-z.start)/60000)):0;
  let main=0,opt=0;
  /* in a superset only the group's last exercise rests; the others count their 45 s of work */
  (list||[]).forEach((ex,i)=>{const open=Math.max(0,ex.s-doneSets(z,ex.id)),m=open*((isGroupLast(list,i)?restSec(ex):0)+45)/60;if(ex.opt)opt+=m;else main+=m;});
  return {used:used,left:max?max-used:null,main:Math.round(main),opt:Math.round(opt),started:!!(z&&z.start)};
}
/* the budget line in words: the optional sets come on top of the main sets, so the second figure is the total */
function budgetText(b,max){
  const all=b.opt?' · all incl. optional ≈ '+(b.main+b.opt)+' min':'';
  if(!b.started)return {head:max+' min',bad:false,rest:' budget · main sets ≈ '+b.main+' min'+all};
  const over=b.left<0,tight=b.main>b.left;
  return {head:over?(-b.left)+' min over':b.left+' min left',bad:over||tight,rest:' of '+max+' · main sets ≈ '+b.main+' min'+all+(tight&&b.opt?' · skip the optional ones':'')};
}
/* Finish with few sets logged asks once: fewer than half of the main sets (optional exercises do not count) */
function finishCheck(z,list){
  let total=0,logged=0;
  (list||[]).forEach(ex=>{const d=doneSets(z,ex.id);logged+=d;if(!ex.opt)total+=ex.s;});
  return {logged:logged,total:total,ask:total>0&&logged<total/2};
}
/* Spec 4 «Short»: the first 3 exercises (optional ones not counted), 2 working sets each; a superset that starts among
   them stays whole. Sets already logged always stay (a kept exercise keeps at least its logged sets, another one with
   logged sets stays in the list).
   Returns {list, rest}: rest = the exercises left for «Not today». Other modes: the list as it is. */
function modeList(list,mode,z){
  list=list||[];if(mode!=='short')return {list:list,rest:[]};
  const keep=new Set();let n=0;
  list.forEach(ex=>{if(n>=3||ex.opt||keep.has(ex.id))return;n++;
    if(ex.g)list.forEach(e=>{if(e.g===ex.g)keep.add(e.id);});else keep.add(ex.id);});
  const out=[],rest=[];
  list.forEach(ex=>{const d=doneSets(z,ex.id);
    if(keep.has(ex.id))out.push(Object.assign({},ex,{s:Math.max(Math.min(ex.s,2),d)}));
    else if(d)out.push(ex); /* started anyway (or before «Short» was set): it stays with all its sets */
    else rest.push(ex);});
  return {list:out,rest:rest};
}
/* the note of the last session with a note for this exercise (by its own id: a swapped exercise shows its own) */
function lastNote(sessions,id,before){
  let best=null;
  (sessions||[]).forEach(z=>{const t=z&&z.xn&&z.xn[id];if(!t||!String(t).trim()||!(z.date<before))return;if(!best||z.date>best.date)best={date:z.date,text:String(t).trim()};});
  return best;
}
/* a short name for tight places (rest bar): without the part in brackets */
const shortName=n=>String(n||'').replace(/\s*\([^)]*\)\s*/g,' ').replace(/\s+/g,' ').trim()||String(n||'');

const api={bwSeries:bwSeries,modeList:modeList,lastNote:lastNote,restSec:restSec,lastOf:lastOf,lastSetsOf:lastSetsOf,suggest:suggest,advise:advise,noUpWhy:noUpWhy,onGrid:onGrid,liveSets:liveSets,resumeAt:resumeAt,advStep:advStep,stepVal:stepVal,stepOf:stepOf,effectiveList:effectiveList,candidates:candidates,isGroupLast:isGroupLast,restAfter:restAfter,doneSets:doneSets,volume:volume,budget:budget,budgetText:budgetText,finishCheck:finishCheck,shortName:shortName,normEx:normEx,parseTemplates:parseTemplates,parseSessions:parseSessions,parseData:parseData,hasData:hasData,applyData:applyData,diffLines:diffLines,mergeTemplates:mergeTemplates,normSet:normSet};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.LDLift=Object.assign(root.LDLift||{},api);
})(typeof window!=='undefined'?window:globalThis);
