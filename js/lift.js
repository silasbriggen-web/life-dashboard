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
function diffLines(state,x,fmtD){
  fmtD=fmtD||(d=>d);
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
    x.bench[id].forEach(n=>{const e=es.find(q=>q.date===n.date);L.push('Test '+id+' '+fmtD(n.date)+': '+n.v+(e&&e.v!==n.v?' (was '+e.v+')':e?' (same)':''));});
  });
  if(x.weights){
    const ds=Object.keys(x.weights).sort(),cur=(state&&state.weights)||{};
    const nw=ds.filter(d=>cur[d]==null).length,kept=ds.filter(d=>cur[d]!=null&&cur[d]!==x.weights[d]).length;
    L.push('Body weight: '+nw+' new'+(kept?', '+kept+' kept as they are (already entered)':''));
  }
  if(x.notes)L.push('Day notes: '+Object.keys(x.notes).length);
  return L;
}

const api={normEx:normEx,parseTemplates:parseTemplates,parseSessions:parseSessions,parseData:parseData,hasData:hasData,applyData:applyData,diffLines:diffLines,mergeTemplates:mergeTemplates,normSet:normSet};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
root.LDLift=Object.assign(root.LDLift||{},api);
})(typeof window!=='undefined'?window:globalThis);
