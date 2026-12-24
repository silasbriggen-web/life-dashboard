(function(){
'use strict';

/* ================= helpers ================= */
const KEY='silas.life.v1';
const START='2026-11-07';
const TRACK='2026-11-09'; // points, streaks and stats count from this day (fresh start)
const $=(s,r)=>(r||document).querySelector(s);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad=n=>String(n).padStart(2,'0');
const ds=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const pd=s=>{const a=s.split('-').map(Number);return new Date(a[0],a[1]-1,a[2]);};
const add=(s,n)=>{const d=pd(s);d.setDate(d.getDate()+n);return ds(d);};
const dow=s=>(pd(s).getDay()+6)%7;
const monday=s=>add(s,-dow(s));
const T=()=>ds(new Date());
const diff=(a,b)=>Math.round((pd(b)-pd(a))/864e5);
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAY=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const fmtD=s=>DAY[dow(s)]+' '+pd(s).getDate()+' '+MON[pd(s).getMonth()];
const fmtS=s=>pd(s).getDate()+' '+MON[pd(s).getMonth()];
function isoWeek(s){const d=pd(s);d.setDate(d.getDate()+3-((d.getDay()+6)%7));const w1=new Date(d.getFullYear(),0,4);return 1+Math.round(((d-w1)/864e5-3+((w1.getDay()+6)%7))/7);}
const pnum=v=>{if(v==null)return null;const t=String(v).trim().replace(',','.');if(t==='')return null;const n=parseFloat(t);return isNaN(n)?null:n;};
const r1=n=>Math.round(n*10)/10;
const fmtT=sec=>Math.floor(sec/60)+':'+pad(Math.round(sec%60));
const parseT=v=>{const m=String(v).trim().match(/^(\d{1,2}):(\d{2})$/);return m?(+m[1])*60+(+m[2]):null;};
const avg=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;

/* Session templates of the plan in use: the neutral default (js/plan.js) overlaid by state.plan.sessions.
   Filled by applyCustom() on load, after every sync and after every plan change. The plan itself is data (state.plan). */
const PT={};
const LP=window.LDPlan,LL=window.LDLift;
const EX={
 A:[
  {id:'sq',wu:'bar',n:'Back squat',s:4,r:[5,8],low:1,rest:'2–3 min'},
  {id:'bp',wu:'bar',n:'Bench press (barbell)',s:4,r:[6,8],rest:'2–3 min'},
  {id:'cr',n:'Chest-supported row',s:3,r:[8,12],rest:'90 s'},
  {id:'bss',n:'Bulgarian split squat (DB, per leg)',s:3,r:[8,10],low:1,rest:'90 s'},
  {id:'lr',n:'Lateral raise',s:3,r:[12,15],rest:'60 s'},
  {id:'hlr',n:'Hanging leg raise',s:3,r:[10,15],bw:1,rest:'60 s'}],
 B:[
  {id:'pu',n:'Pull-ups (added weight)',s:4,r:[5,8],bw:1,rest:'2–3 min'},
  {id:'idb',wu:'db',n:'Incline DB press (30°)',s:4,r:[8,10],rest:'2 min'},
  {id:'cab',n:'Seated cable row',s:3,r:[8,10],rest:'90 s'},
  {id:'sp',n:'Seated DB shoulder press',s:3,r:[8,10],rest:'90 s'},
  {id:'fp',n:'Face pulls',s:3,r:[12,15],rest:'60 s'},
  {id:'cp',n:'Curls + triceps pushdown (superset)',s:3,r:[10,12],rest:'60 s'}],
 C:[
  {id:'rdl',wu:'bar',n:'Romanian deadlift',s:4,r:[6,8],low:1,rest:'2–3 min'},
  {id:'lp',n:'Leg press',s:3,r:[10,12],low:1,rest:'2 min'},
  {id:'dip',n:'Dips (added weight)',s:3,r:[6,10],bw:1,rest:'2 min'},
  {id:'lat',n:'Close-grip lat pulldown',s:3,r:[10,12],rest:'90 s'},
  {id:'calf',n:'Standing calf raise',s:3,r:[12,15],low:1,rest:'60 s'},
  {id:'pal',n:'Pallof press / plank (seconds)',s:3,r:[30,45],sec:1,rest:'60 s'}]
};
const TNAME={A:'Squat + push',B:'Pull + upper body',C:'Hips + full body'};
const EXALL={};['A','B','C'].forEach(k=>EX[k].forEach(e=>{EXALL[e.id]=e;}));
const BM2EX={sq5:'sq',bp5:'bp',rdl8:'rdl',sp8:'sp',row10:'cab'};
const BM=[
 {id:'sq5',n:'Back squat 5RM',u:'kg',reps:5},
 {id:'bp5',n:'Bench press 5RM',u:'kg',reps:5},
 {id:'rdl8',n:'Romanian deadlift 8RM',u:'kg',reps:8},
 {id:'sp8',n:'DB shoulder press 8RM',u:'kg per hand',reps:8},
 {id:'row10',n:'Cable row 10RM',u:'kg',reps:10},
 {id:'pullups',n:'Pull-ups max',u:'reps'},
 {id:'pushups',n:'Push-ups max',u:'reps'},
 {id:'plank',n:'Plank',u:'m:ss',time:1}, /* stored in seconds like the 5 km time, shown as 5:00 */
 {id:'sj',n:'Standing jump',u:'cm'},
 {id:'ftp',n:'Zwift FTP',u:'W'},
 {id:'k5',n:'5 km time',u:'m:ss',time:1,low:1},
 {id:'vo2',n:'VO₂max (Garmin)',u:''},
 {id:'rhr',n:'Resting heart rate',u:'bpm',low:1}
];
const BMD={};BM.forEach(b=>{BMD[b.id]=b;});
const KINDS=['Zwift ride','Road ride','Run','Football training','Match','Swim','Walk / hike','Other'];
const PLAN_OPTS=['A','B','C','RIDE','RUN_E','RUN_I','ZW_SS','REST'];
/* ---------- plan + overrides (from your Claude project, see More → Claude) ----------
   state.plan (sessions, weekly rhythm, phases, test days) and state.custom (strength exercises, notes, goal, focus)
   live in your private data (synced), not in this public code. Applied on load and after every sync. */
const DEF={EX:JSON.parse(JSON.stringify(EX)),TNAME:Object.assign({},TNAME),PLAN_OPTS:PLAN_OPTS.slice()};
function applyCustom(){
  const st=(typeof state!=='undefined'&&state)||{},c=st.custom||{},ps=(st.plan&&st.plan.sessions)||{};
  const cp=o=>JSON.parse(JSON.stringify(o));
  Object.keys(PT).forEach(k=>delete PT[k]);
  const all=LP.sessionsOf(st.plan);
  Object.keys(all).forEach(k=>{PT[k]=all[k];});
  Object.keys(EX).forEach(k=>delete EX[k]);
  Object.keys(DEF.EX).forEach(k=>{EX[k]=cp(DEF.EX[k]);});
  Object.keys(c.exercises||{}).forEach(k=>{if(Array.isArray(c.exercises[k])&&c.exercises[k].length)EX[k]=cp(c.exercises[k]);});
  const tpl=(st.plan&&st.plan.templates)||{};
  Object.keys(tpl).forEach(k=>{if(tpl[k]&&Array.isArray(tpl[k].ex)&&tpl[k].ex.length)EX[k]=cp(tpl[k].ex);});
  Object.keys(TNAME).forEach(k=>delete TNAME[k]);Object.assign(TNAME,DEF.TNAME);
  Object.keys(EX).forEach(k=>{
    if(!TNAME[k]||ps[k])TNAME[k]=(PT[k]&&PT[k].t&&PT[k].t.indexOf(' · ')>0?PT[k].t.split(' · ').slice(1).join(' · '):'')||TNAME[k]||'Strength '+k;
    if(PT[k]&&PT[k].k==='s'&&!PT[k].tm)PT[k].tm=k;
  });
  Object.keys(EXALL).forEach(k=>delete EXALL[k]);
  /* every exercise that can appear in a logged session: built-in ones, past ones of the templates, then the plan (latest wins) */
  Object.keys(DEF.EX).forEach(k=>DEF.EX[k].forEach(e=>{EXALL[e.id]=cp(e);}));
  Object.keys(tpl).forEach(k=>((tpl[k]&&tpl[k].past)||[]).forEach(e=>{EXALL[e.id]=cp(e);}));
  Object.keys(EX).forEach(k=>EX[k].forEach(e=>{EXALL[e.id]=e;(e.alt||[]).forEach(a=>{if(!EXALL[a.id])EXALL[a.id]=cp(a);});}));
  PLAN_OPTS.length=0;DEF.PLAN_OPTS.concat(Object.keys(ps)).forEach(k=>{if(PT[k]&&PLAN_OPTS.indexOf(k)<0&&['PREP','TRIP','DELOAD'].indexOf(k)<0)PLAN_OPTS.push(k);});
}
/* the weekly rhythm for day s: the latest phase of state.plan covering s, else plan.week */
const weekFor=s=>LP.weekFor(state.plan,s);
const ICONS={
 today:'<circle cx="10" cy="10" r="8"/><path d="M6 10.2l2.7 2.8L14 7.2"/>',
 cal:'<rect x="3" y="4" width="14" height="13" rx="2"/><path d="M3 8.5h14M7 2.5v3M13 2.5v3"/>',
 train:'<path d="M2.5 10h15M5 6v8M15 6v8M3 8v4M17 8v4"/>',
 prog:'<path d="M2 15l5-5 3 3 7.5-8.5"/>',
 gear:'<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2M10 15.5v2M17.5 10h-2M4.5 10h-2M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4M15.3 15.3l-1.4-1.4M6.1 6.1L4.7 4.7"/>'
};

/* ================= state ================= */
let storageOK=true,storageFull=false;
/* how the saved state was found at start: 'ok', 'missing' (none) or 'broken' (unreadable; the raw text is kept
   under KEY+'.broken'). sync.js must not treat a fresh start as "this device deleted everything". */
let loaded='missing';
/* the text this window last read from or wrote to storage: if storage holds something else, another window saved */
let lastRaw=null;
function defaults(){return{
 v:1,
 settings:{theme:'auto',startWeight:null,wrMin:null,wrMax:null,wDismiss:null,lastExport:null,schedOpen:true,work:{on:false,start:'08:00',end:'17:00'}},
  days:{},weights:{},measures:[],
 bench:{},
 sessions:[],targets:{},liftStep:{},weeks:{},wreviews:{},
 gsrc:{},gdel:{},
 tomb:{} // ids of deleted sessions, so a sync merge does not bring them back
};}
function load(){
  try{localStorage.setItem(KEY+'.probe','1');localStorage.removeItem(KEY+'.probe');}catch(e){if(!isQuota(e)){storageOK=false;return null;}storageFull=true;}
  let s=null;
  try{s=localStorage.getItem(KEY);}catch(e){}
  if(!s)return null;
  try{const o=JSON.parse(s);if(o&&typeof o==='object'&&!Array.isArray(o)){loaded='ok';lastRaw=s;return o;}}catch(e){}
  // unreadable: keep the raw text (the newest one) before anything overwrites it
  loaded='broken';
  try{localStorage.setItem(KEY+'.broken',s);}catch(e){}
  return null;
}
const isQuota=e=>!!e&&(e.name==='QuotaExceededError'||e.name==='NS_ERROR_DOM_QUOTA_REACHED'||e.code===22||e.code===1014);
const hooks={save:[],reload:[],synced:[]};
function saveLocal(){
  let json=JSON.stringify(state);
  try{
    const cur=localStorage.getItem(KEY);
    if(cur!=null&&cur!==lastRaw&&cur!==json&&window.LDSync&&window.LDSync.mergeWindows){
      // another window (browser tab or installed app) saved since this one last looked: merge, never overwrite
      let other=null,anc;
      try{other=JSON.parse(cur);}catch(e){}
      try{anc=lastRaw?JSON.parse(lastRaw):undefined;}catch(e){}
      if(other&&typeof other==='object'){state=window.LDSync.mergeWindows(anc,other,state);migrate();json=JSON.stringify(state);}
    }
    localStorage.setItem(KEY,json);lastRaw=json;storageFull=false;
  }catch(e){if(isQuota(e))storageFull=true;else storageOK=false;}
}
function save(){clearTimeout(qt);qt=null;saveLocal();hooks.save.forEach(f=>{try{f();}catch(e){}});}
/* switching apps or closing: save only if something changed (an unchanged old window must not write its old state) */
function saveIfChanged(){if(qt||JSON.stringify(state)!==lastRaw)save();}
/* typing waits 250 ms before it is saved; sync.js calls this before it decides anything */
function flush(){if(qt)save();}
let state=load()||defaults();
function migrate(){
  const d=defaults();
  // wrong types (a broken backup or cloud copy) become the empty default, so no page crashes on them
  const isO=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  Object.keys(d).forEach(k=>{if(state[k]==null||(Array.isArray(d[k])?!Array.isArray(state[k]):isO(d[k])?!isO(state[k]):false))state[k]=d[k];});
  state.sessions=state.sessions.filter(z=>isO(z)&&z.id!=null&&typeof z.date==='string');
  state.sessions.forEach(z=>{if(z.type!=='cardio'&&!isO(z.sets))z.sets={};});
  Object.keys(state.days).forEach(k=>{if(!isO(state.days[k]))delete state.days[k];});
  Object.keys(state.bench).forEach(k=>{if(!Array.isArray(state.bench[k]))delete state.bench[k];else state.bench[k]=state.bench[k].filter(e=>isO(e)&&typeof e.date==='string');});
  ['settings'].forEach(k=>{Object.keys(d[k]).forEach(kk=>{if(state[k][kk]==null)state[k][kk]=d[k][kk];});});
  // weights an old version stored as text ("78,4", "78.4"): numbers again, so chart, average and export see them.
  // An empty text is no weigh-in; text that is no number at all stays as it was (correct it in the weigh-in list).
  Object.keys(state.weights).forEach(k=>{const v=state.weights[k];if(typeof v!=='string')return;const n=pnum(v);if(n!=null)state.weights[k]=r1(n);else if(!v.trim())delete state.weights[k];});
  freshStart();
  // areas that no longer exist in the app: drop them from saved states (training data stays)
  ['todos','events','hiddenFixed','reviews','supp','learn','money','countdowns','goals'].forEach(k=>{delete state[k];});
  ['revW','revM'].forEach(k=>{delete state.settings[k];});
  Object.keys(state.tomb||{}).forEach(k=>{if(state.tomb[k]<add(T(),-120))delete state.tomb[k];});
  joinDoubles();
  LP.migrateState(state); // the old built-in plan and custom.week/phases → state.plan (once; other data untouched)
  applyCustom();
}
/* the time of the deletion (not only the day): an item edited later on another device stays (js/sync.js merge) */
const tombstone=id=>{state.tomb=state.tomb||{};state.tomb[id]=new Date().toISOString();};
/* One-time fresh start: everything entered before TRACK goes (notes, sessions, tests, measurements),
   while values that Garmin or the scale filled in stay. Runs once per data set; the flag travels with the sync,
   so the other device does the same when it loads the old copy. */
function freshStart(){
  if(state.settings.fresh===TRACK)return;
  const g=state.gsrc||{};
  Object.keys(state.days).forEach(k=>{
    if(k>=TRACK)return;
    const sl=state.days[k]&&state.days[k].sleep;
    if(sl!=null&&g['days|'+k+'|sleep'])state.days[k]={sleep:sl};else delete state.days[k];
  });
  Object.keys(state.weights).forEach(k=>{if(k<TRACK&&!g['weights|'+k])delete state.weights[k];});
  state.sessions=state.sessions.filter(z=>z.date>=TRACK||z.gid);
  Object.keys(state.bench).forEach(id=>{state.bench[id]=(state.bench[id]||[]).filter(e=>e.date>=TRACK||e.g||/garmin/i.test(e.note||''));});
  state.measures=state.measures.filter(x=>x.date>=TRACK);
  Object.keys(state.weeks).forEach(k=>{if(k<TRACK)delete state.weeks[k];});
  state.settings.fresh=TRACK;
}
migrate();
let qt=null;
const queueSave=()=>{clearTimeout(qt);qt=setTimeout(save,250);};
const ui={tab:'today',date:T(),tmode:'day',armed:null,at:null,bopen:null,boxToday:T()};

function setPath(p,v){
  const ks=p.split('|');let o=state;
  for(let i=0;i<ks.length-1;i++){
    const k=ks[i];
    if(o[k]==null||typeof o[k]!=='object')o[k]=/^\d+$/.test(ks[i+1])?[]:{};
    o=o[k];
  }
  o[ks[ks.length-1]]=v;
}

/* ================= plan + scoring ================= */
/* test on that date → latest phase → plan.week (js/plan.js); the day's own choice (days[s].plan) wins */
const planAuto=s=>LP.planAuto(state.plan,s,PT);
const planFor=s=>LP.planFor(state.plan,s,state.days[s],PT);
/* today's strength session that has sets but no Finish yet */
function activeWorkout(){return state.sessions.find(z=>z.date===T()&&z.type!=='cardio'&&EX[z.type]&&!z.end&&sessHasData(z))||null;}
function sessHasData(z){
  if(z.type==='cardio')return true;
  return Object.keys(z.sets||{}).some(k=>(z.sets[k]||[]).some(x=>x&&x.reps!=null));
}
const weekDays=m=>[0,1,2,3,4,5,6].map(i=>add(m,i));
function wAvg(m){return avg(weekDays(m).map(s=>pnum(state.weights[s])).filter(v=>v!=null));}
function dayStat(m,f){return avg(weekDays(m).map(s=>((state.days[s]||{})[f])).filter(v=>v!=null));}
function lastSession(tm,before){
  return state.sessions.filter(z=>z.type===tm&&z.date<before&&sessHasData(z)).sort((a,b)=>a.date<b.date?1:-1)[0];
}
/* ---------- next weight (js/lift.js advise): shown with its reason, put into the open sets only by a tap ---------- */
/* the exercise's own step (kg, seconds for timed sets), chosen in the log; null = the default */
const ownStep=id=>{const v=(state.liftStep||{})[id];return typeof v==='number'&&v>0?v:null;};
/* ill or pain in the check-in (kept apart since the quiet morning: sick / pain = body area) or pain after a session */
const painOn=d=>{const fb=state.fb||{},ci=(state.checkins||{})[d];return !!(ci&&(ci.sick||ci.pain))||Object.keys(fb).some(k=>k.indexOf(d+'|')===0&&fb[k]&&(fb[k].pain||fb[k].area)&&!fb[k].cleared);}; /* «All good» before the next session ends it */
/* the day of a strength session for advise(): mode (Easy / Short), deload week, pain entry, today's red light */
function dayCtx(tm,s){
  const ph=LP.phaseAt(state.plan,s)||{},deload=weekDays(monday(s)).some(d=>(planFor(d)||{}).id==='DELOAD')||/deload/i.test(ph.name||'');
  let red=false;
  if(s===T()&&window.LDOS&&window.LDOS.assess){try{red=window.LDOS.assess(s).a==='red';}catch(e){}}
  return {date:s,mode:tm?modeOf(tm,s):null,deload:deload,pain:painOn(s),red:red};
}
/* advice for one exercise on day s; pain noted after its last session counts too (no increase) */
function adviceFor(ex,tm,s,dc){
  const last=LL.lastOf(state.sessions,ex.id,tm,s);
  return LL.advise(ex,last,Object.assign({date:s},dc||{},{step:ownStep(ex.id),pain:!!((dc&&dc.pain)||(last&&painOn(last.date)))}));
}
/* the step per exercise (what your gym can load): used by the advice and by + / − */
function stepSel(ex){
  const cur=LL.advStep(ex,ownStep(ex.id)),opts=ex.sec?[5,10,15,30]:[0.5,1,1.25,2,2.5,5,10];
  if(opts.indexOf(cur)<0)opts.push(cur);
  return '<label>Step <select class="sel ssel" data-chg="liftStep" data-ex="'+esc(ex.id)+'" aria-label="'+esc((ex.sec?'Seconds step, ':'Weight step, ')+ex.n)+'">'
    +opts.sort((a,b)=>a-b).map(v=>'<option value="'+v+'"'+(v===cur?' selected':'')+'>'+v+(ex.sec?' s':' kg')+'</option>').join('')+'</select></label>';
}
function advText(ex,a){
  const val=a.field==='kg'?(ex.bw?'+'+a.v+' kg':a.v+' kg'):a.v+' s';
  return (a.dir==='up'?'↑ Up to ':a.dir==='down'?'↓ Down to ':'Stay at ')+val+(a.reps!=null?' × '+a.reps:'')+' · '+a.why;
}
/* rir: also the reps in reserve, e.g. "20×10 (RIR 2)" (for Claude) */
function setsTxt(ex,sets,rir){
  const kgT=kg=>ex.bw?(kg?'BW+'+kg:'BW'):(kg!=null?kg:0);
  return (sets||[]).filter(x=>x&&x.reps!=null).map(x=>(ex.sec?x.reps+'s':(kgT(x.kg)+'×'+x.reps))+(rir&&x.rir!=null?' (RIR '+x.rir+')':'')).join(', ');
}

/* the exercises of a template, plus ones a logged session has data for that the template does not list (any more) */
function exOf(tm,z){
  const L=(EX[tm]||[]).slice();
  if(z)Object.keys(z.sets||{}).forEach(id=>{if(!L.some(e=>e.id===id)&&EXALL[id]&&(z.sets[id]||[]).some(x=>x&&x.reps!=null))L.push(EXALL[id]);});
  return L;
}
/* when the last backup file was made; after 30 days in the warning colour (50 agents #29, #43) */
function lastBackupHtml(){
  const d=state.settings.lastExport,old=!d||diff(d,T())>30;
  return '<p class="sm'+(old?'':' muted')+'"'+(old?' style="color:var(--warn)"':'')+'>Last backup file: '+(d?esc(fmtS(d))+(diff(d,T())>0?' ('+diff(d,T())+' days ago)':' (today)'):'never')+'</p>';
}
function armBtn(key,act,attrs,label){
  const on=ui.armed===key;
  return '<button class="ib '+(on?'warn':'')+'" data-a="'+act+'" '+attrs+' aria-label="Delete">'+(on?'Sure?':'×')+'</button>';
}
function arm(key){
  if(ui.armed===key){ui.armed=null;clearTimeout(ui.at);return true;}
  ui.armed=key;clearTimeout(ui.at);
  ui.at=setTimeout(()=>{ui.armed=null;render();},3000);
  render();return false;
}
/* act = {a:'osUndo', l:'Undo'}: a button inside the toast (so it never covers the page's own Undo) */
function toast(msg,act){
  const t=$('#toast');t.textContent=msg;
  if(act){const b=document.createElement('button');b.className='toast-a';b.dataset.a=act.a;b.textContent=act.l;t.appendChild(b);}
  t.classList.toggle('act',!!act);t.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('show','act'),act?5000:4000);
}
function storageBanner(){
  if(!storageOK)return '<section class="card warn"><b>Storage is blocked in this browser.</b><p class="muted">Your entries only live until you close the page. Use More → Export backup often, or open the dashboard in your normal browser.</p></section>';
  if(storageFull)return '<section class="card warn" role="alert"><b>Storage on this device is full.</b><p class="muted">Your latest entries could not be saved here. Export a backup now (Settings → Backup), then delete spare copies there or free space in the browser.</p></section>';
  if(loaded==='broken')return '<section class="card warn" role="alert"><b>The saved data on this device could not be read.</b><p class="muted">The app started empty and takes your data from the cloud when you are signed in. The unreadable text is kept on this device (key '+esc(KEY)+'.broken); a backup file can be restored in Settings → Backup.</p></section>';
  return '';
}

/* ================= TODAY ================= */
function testsHtml(p,s){
  return '<div class="tests">'+p.tests.filter(id=>BMD[id]).map(id=>{ /* an unknown test id (old import) is skipped, not a crash */
    const b=BMD[id],e=(state.bench[id]||[]).find(x=>x.date===s);
    const v=e?(b.time?fmtT(e.v):e.v):'';
    return '<label class="trow"><span>'+esc(b.n)+'<small>'+esc(b.u)+'</small></span><input class="in" inputmode="'+(b.time?'text':'decimal')+'" placeholder="'+(b.time?'m:ss':(b.u||'value'))+'" data-chg="testin" data-id="'+id+'" data-date="'+s+'" value="'+esc(v)+'"></label>';
  }).join('')+'</div>';
}
function buildCheckin(m){
  const days=weekDays(m),e=days[6],L=[];
  L.push('Check-in week '+isoWeek(m)+' ('+fmtS(m)+' – '+fmtS(e)+' '+pd(e).getFullYear()+')');
  const ss=state.sessions.filter(z=>z.type!=='cardio'&&days.indexOf(z.date)>=0&&sessHasData(z)).sort((a,b)=>a.date<b.date?-1:1);
  L.push('1. Strength:'+(ss.length?'':' none logged'));
  ss.forEach(z=>{
    /* with RIR and the note under each exercise (Spec 7) */
    const parts=exOf(z.type,z).map(ex=>{const t=setsTxt(ex,z.sets[ex.id],true),xn=z.xn&&z.xn[ex.id]?String(z.xn[ex.id]).trim():'';return t?ex.n+' '+t+(xn?' [note: '+xn+']':''):null;}).filter(Boolean);
    L.push('   '+DAY[dow(z.date)]+' '+z.type+': '+parts.join(' | ')+(z.note?' — '+z.note:''));
  });
  const tests=[];
  BM.forEach(b=>{(state.bench[b.id]||[]).forEach(en=>{if(days.indexOf(en.date)>=0)tests.push(b.n+' '+(b.time?fmtT(en.v):en.v)+(b.u&&!b.time?' '+b.u:''));});});
  if(tests.length)L.push('   Tests: '+tests.join(', '));
  const cs=state.sessions.filter(z=>z.type==='cardio'&&days.indexOf(z.date)>=0).sort((a,b)=>a.date<b.date?-1:1);
  L.push('2. Endurance:'+(cs.length?'':' none logged'));
  cs.forEach(z=>{
    const b=[DAY[dow(z.date)]+' '+z.kind];
    if(z.min)b.push(z.min+' min');if(z.dist)b.push(z.dist+' km');if(z.w)b.push(z.w+' W');if(z.hr)b.push('avg HR '+z.hr);if(z.feel)b.push('feel '+z.feel+'/10');
    L.push('   '+b.join(', ')+(z.note?' — '+z.note:''));
  });
  const wa=wAvg(m),pw=wAvg(add(m,-7));
  L.push('3. Weight: '+(wa!=null?'avg '+r1(wa)+' kg'+(pw!=null?' (previous week '+r1(pw)+' kg)':''):'no entries'));
  /* energy: the morning check-ins (days[].energy is not asked for any more) */
  const sl=dayStat(m,'sleep'),en=avg(days.map(d=>((state.checkins||{})[d]||{}).feel).filter(v=>typeof v==='number'));
  L.push('4. Sleep '+(sl!=null?'avg '+r1(sl)+' h':'–')+' · energy (morning check-in) '+(en!=null?'avg '+r1(en)+'/10':'–'));
  L.push('/silas');
  return L.join('\n');
}

/* ================= TRAIN ================= */
/* The id comes from the day and the template, so the same workout started on two devices is one session after a
   sync (merged set by set), not two. A deleted id is not used again (its tombstone would hide the new one). */
function sessId(s,tm){
  const b='s-'+s+'-'+tm,tb=state.tomb||{};let id=b,n=1;
  while(tb[id]||state.sessions.some(x=>x.id===id))id=b+'-'+(++n);
  return id;
}
function ensureSession(s,tm){
  let z=state.sessions.find(x=>x.date===s&&x.type===tm);
  if(!z){z={id:sessId(s,tm),date:s,type:tm,sets:{},note:''};state.sessions.push(z);}
  return z;
}
/* Strength sessions of the same day and template (from two devices before the fixed ids): one session.
   The smallest id stays (the same on every device), a set missing there is taken from the other; the other id is
   tombstoned so a sync does not bring it back. */
function joinDoubles(){
  const by={};
  state.sessions.forEach(z=>{if(z.type!=='cardio'&&!z.gid&&z.date&&z.type)(by[z.date+'|'+z.type]=by[z.date+'|'+z.type]||[]).push(z);});
  const drop=new Set();
  Object.keys(by).forEach(k=>{
    const L=by[k];if(L.length<2)return;
    L.sort((a,b)=>String(a.id)<String(b.id)?-1:1);
    const keep=L[0];keep.sets=keep.sets||{};
    L.slice(1).forEach(o=>{
      Object.keys(o.sets||{}).forEach(ex=>{
        const a=keep.sets[ex]=keep.sets[ex]||[],extra=[];
        (o.sets[ex]||[]).forEach((x,i)=>{
          if(!x||x.reps==null)return;
          if(!(a[i]&&a[i].reps!=null))a[i]=x;
          else if(JSON.stringify(a[i])!==JSON.stringify(x))extra.push(x); // both logged this set differently: keep both
        });
        extra.forEach(x=>a.push(x));
      });
      if(o.note&&String(keep.note||'').indexOf(o.note)<0)keep.note=(keep.note?keep.note+' · ':'')+o.note;
      if(o.xn)keep.xn=Object.assign({},o.xn,keep.xn||{});
      if(o.swap)keep.swap=Object.assign({},o.swap,keep.swap||{});
      if(o.start&&(!keep.start||o.start<keep.start))keep.start=o.start;
      if(o.end&&(!keep.end||o.end>keep.end)){keep.end=o.end;if(keep.start)keep.min=Math.max(1,Math.round((keep.end-keep.start)/60000));}
      drop.add(o.id);state.tomb[o.id]=new Date().toISOString();
    });
  });
  if(drop.size)state.sessions=state.sessions.filter(z=>!drop.has(z.id));
}
/* a value typed by hand: Garmin and the scale never overwrite it (false, not deleted: the mark survives a sync merge) */
function byHand(p){if(/^weights\||^days\|[^|]+\|sleep$/.test(p)){state.gsrc=state.gsrc||{};state.gsrc[p]=false;}}
/* ---------- gym log ----------
   A set is logged by ✓ (kg, reps, optional RIR, rest timer). Until then its values are a suggestion (last time) and
   edits live in ui.draft, so opening the page or tapping + / − never logs anything by itself. */
const dkey=(tm,id,i)=>ui.date+'|'+tm+'|'+id+'|'+i;
const draftOf=(tm,id,i)=>(ui.draft=ui.draft||{})[dkey(tm,id,i)]||null;
function draftSet(tm,id,i,f,v){const d=ui.draft=ui.draft||{},k=dkey(tm,id,i);d[k]=d[k]||{};d[k][f]=v;liveSave();}
const lastSetsFor=(id,tm,s)=>LL.lastSetsOf(state.sessions,id,tm,s);
/* every set of an exercise as the log shows it today (js/lift.js liveSets, the same rules as advise): logged, your own
   value, a change carried from an earlier set («Say it once»), one step after a logged set («x left»), else last time.
   Rows, + / −, ✓, «x left» and «Use» all read it, so what you see is what gets logged. */
function setsNow(tm,ex,s,dc){
  const sess=state.sessions.find(z=>z.date===s&&z.type===tm),cur=(sess&&sess.sets[ex.id])||[],n=Math.max(ex.s||0,cur.length),dr=[];
  for(let i=0;i<n;i++)dr.push(draftOf(tm,ex.id,i));
  const last=LL.lastOf(state.sessions,ex.id,tm,s);dc=dc||dayCtx(tm,s);
  return LL.liveSets(Object.assign({},ex,{s:n}),cur,dr,last?last.sets:[],Object.assign({},dc,{step:ownStep(ex.id),pain:!!(dc.pain||(last&&painOn(last.date)))}));
}
/* the template with today's swaps, and exercises the day has data for that the template does not list */
function liveList(tm,sess){
  /* swapped mid-exercise: the replacement only needs the sets still open, and the sets already logged on the
     original stay at the end as a closed entry (no superset group, so the partner still starts the rest timer) */
  const L=LL.effectiveList(EX[tm]||[],sess&&sess.swap,EXALL).map(e=>{
    const d=e.swapOf&&sess?LL.doneSets(sess,e.swapOf):0;
    return d?Object.assign({},e,{s:Math.max(1,e.s-d)}):e;});
  if(sess)Object.keys(sess.sets||{}).forEach(id=>{
    const n=LL.doneSets(sess,id);
    if(!L.some(e=>e.id===id)&&EXALL[id]&&n)L.push(Object.assign({},EXALL[id],{g:undefined,s:n,opt:false}));});
  return L;
}
/* the mode of this strength session on day s (Spec 4): days[s].mode for the morning one, modePm for the evening one */
function modeOf(tm,s){
  const x=state.days[s]||{},p=planFor(s),pm=LP.pmOf(state.plan,s,x,PT);
  if(p&&p.k==='s'&&p.tm===tm&&!x.skip)return x.mode||null;
  if(pm&&pm.k==='s'&&pm.tm===tm)return x.modePm||null;
  return null;
}
/* what the log shows and counts: the list with today's swaps, shortened on a «Short» day */
const shownList=(tm,sess,s)=>LL.modeList(liveList(tm,sess),modeOf(tm,s),sess);
function budgetHtml(tm,s){
  const sess=state.sessions.find(z=>z.date===s&&z.type===tm),max=(state.plan.templates&&state.plan.templates[tm]&&state.plan.templates[tm].max)||(PT[tm]&&PT[tm].min)||0;
  if(!max||s!==T()||dow(s)>=5)return ''; /* time limit only Mon–Fri, none at the weekend */
  const mx=modeOf(tm,s)==='short'?Math.min(max,25):max; /* «Short»: about 25 min */
  const b=LL.budgetText(LL.budget(sess,shownList(tm,sess,s).list,mx,Date.now()),mx);
  return '<b class="'+(b.bad?'bad':'')+'">'+b.head+'</b>'+b.rest;
}
function updBudget(){const el=$('#tb');if(el&&ui.stm)el.innerHTML=budgetHtml(ui.stm,ui.date);}
/* one set: kg and reps with + / −; open: «0 left … 3+ left» log it with its RIR and start the rest (✓ logs without
   RIR); logged: the same keys correct the RIR and ✓ takes it back. o = the set from setsNow */
function setRow(tm,ex,i,v,o){
  const id=esc(ex.id),done=v.reps!=null;o=o||{};
  const kg=done?v.kg:o.kg,reps=done?v.reps:o.reps,rir=done?v.rir:o.rir,kgT=x=>(ex.bw?'+':'')+x+' kg';
  const who='set '+(i+1)+', '+ex.n; /* «kg, set 2, Bench press»: every field has its own name for VoiceOver and voice control */
  const stp=(f,val,ph,inm)=>{
    const d=LL.stepOf(ex,f,ownStep(ex.id)),a=' data-ex="'+id+'" data-i="'+i+'" data-f="'+f+'"',u=f==='kg'?(ex.bw?'+kg':'kg'):ex.sec?'s':'reps';
    return '<div class="stp"><button class="ib" data-a="stp"'+a+' data-d="'+(-d)+'" aria-label="'+esc((f==='kg'?'Less weight, ':'Fewer reps, ')+who)+'">−</button>'
      +'<span class="stp-f"><input class="in sin'+(done?'':' sug')+'" inputmode="'+inm+'" placeholder="'+ph+'"'+a+' value="'+esc(val!=null?val:'')+'" aria-label="'+esc((f==='kg'?(ex.bw?'Added kg':'kg'):ex.sec?'Seconds':'Reps')+', '+who)+'"><span class="u" aria-hidden="true">'+u+'</span></span>'
      +'<button class="ib" data-a="stp"'+a+' data-d="'+d+'" aria-label="'+esc((f==='kg'?'More weight, ':'More reps, ')+who)+'">+</button></div>';
  };
  let h='<div class="setb'+(done?' done':'')+'" id="set-'+id+'-'+i+'"><div class="r1">';
  h+=ex.sec?stp('reps',reps,'seconds','numeric')+'<span></span>':stp('kg',kg,ex.bw?'+kg':'kg','decimal')+stp('reps',reps,ex.r[0]+'–'+ex.r[1],'numeric');
  h+='</div>';
  if(!done&&o.src==='live'){const t=(o.dir==='up'?'↑ ':'↓ ')+kgT(o.kg)+' · '+o.why;
    h+='<div class="exm adv"><span class="sm hint'+(o.dir==='up'?'':' down')+'">'+esc(t)+'</span><button class="ib t" data-a="liveKeep" data-ex="'+id+'" data-i="'+i+'" data-v="'+o.keep+'" aria-label="'+esc('Keep '+kgT(o.keep)+' for '+who)+'">Keep '+esc(kgT(o.keep))+'</button></div>';}
  else if(!done&&o.src==='carry')h+='<div class="sm muted" style="margin-top:4px">'+esc(kgT(o.kg)+' carried from set '+(o.from+1))+'</div>';
  h+='<div class="r2"><span class="sn" aria-hidden="true">'+(i+1)+'</span>'+(done?'<span class="rirl" aria-hidden="true">RIR</span>':'')+'<div class="rir" role="group" aria-label="'+esc((done?'Reps in reserve, ':'Log with reps left, ')+who)+'">';
  [0,1,2,3].forEach(n=>{const w=n+(n===3?' or more':'')+' reps ';h+='<button class="'+(rir===n?'on':'')+'" aria-pressed="'+(rir===n)+'" data-a="rir" data-ex="'+id+'" data-i="'+i+'" data-v="'+n+'" aria-label="'+esc(done?w+'in reserve':'Log '+who+', '+w+'left')+'">'+(n===3?'3+':n)+(done?'':' left')+'</button>';});
  h+='</div><button class="ib ok'+(done?' on':'')+'" data-a="setOk" data-ex="'+id+'" data-i="'+i+'" aria-pressed="'+done+'" aria-label="'+esc((done?'Logged, tap to take it back: ':'Log ')+who)+'">✓</button></div></div>';
  return h;
}
function sumHtml(tm,s,z){
  const vol=LL.volume(z),ids=Object.keys(z.sets||{}).filter(id=>(z.sets[id]||[]).some(x=>x&&x.reps!=null));
  const prs=ids.map(id=>{const ex=EXALL[id];if(!ex)return null;const es=e1Good(id),cur=es.find(e=>e.date===s),prev=es.filter(e=>e.date<s).reduce((a,e)=>Math.max(a,e.v),0);return cur&&prev>0&&cur.v>prev?ex.n+' · e1RM '+r1(cur.v)+' kg':null;}).filter(Boolean);
  const mins=z.min||(z.start?Math.max(1,Math.round(((z.end||Date.now())-z.start)/60000)):null);
  let h='<section class="card sumc"><div class="lab">Workout done · '+esc(TNAME[tm]||tm)+'</div><div class="sumg">'
    +'<div><b>'+(mins!=null?mins+' min':'–')+'</b><small>Duration</small></div><div><b>'+vol.volume.toLocaleString('en-US')+' kg</b><small>Volume</small></div>'
    +'<div><b>'+vol.sets+'</b><small>Sets</small></div><div><b>'+prs.length+'</b><small>New bests</small></div></div>';
  if(prs.length)h+='<ul class="cl-list">'+prs.map(p=>'<li><span class="prb" style="margin:0 8px 0 0">New best</span>'+esc(p)+'</li>').join('')+'</ul>';
  h+='<div class="lab" style="margin-top:12px">Exercises</div><ul class="cl-list">'+ids.map(id=>'<li>'+esc((EXALL[id]||{n:id}).n)+' · '+esc(setsTxt(EXALL[id]||{},z.sets[id]))+'</li>').join('')+'</ul>'
    +'<div class="btns"><button class="btn" data-a="sumDone">Done</button><button class="btn ghost" data-a="sumBack">Back to the log</button></div></section>';
  return h;
}
function strengthHtml(tm,s){
  if(!EX[tm])return '<p class="muted">This session is not in the plan any more.</p>';
  ui.stm=tm;
  const sess=state.sessions.find(z=>z.date===s&&z.type===tm),last=lastSession(tm,s);
  if(sess&&ui.sum===s+'|'+tm)return sumHtml(tm,s,sess);
  const md=modeOf(tm,s),ML=shownList(tm,sess,s),list=ML.list,tpl=(state.plan.templates||{})[tm]||{};
  /* «Easy» / «On the road» (Spec 4): no gym log, the day's text with Done; the log stays one tap away */
  if((md==='easy'||md==='travel')&&!(sess&&sessHasData(sess))&&ui.logAnyway!==s+'|'+tm){
    const k=planFor(s).tm===tm?'main':'pm',dn=((state.days[s]||{}).done||{})[k];
    return '<section class="card"><div class="lab">'+(md==='easy'?'Easy instead':'On the road')+' · '+esc(TNAME[tm]||tm)+'</div><p>'+(md==='easy'?'30 min easy Zone 2 or a walk, then 10 min mobility. No intervals, no heavy sets.':'20 min, no equipment: 3 rounds of 10 push-ups, 15 squats, 10 lunges per leg, 10 dead bugs, 30 s rest.')+'</p>'
      +'<div class="btns">'+(dn?'<span class="sm">✓ Done</span>':'<button class="btn" data-a="osDone" data-d="'+s+'" data-k="'+k+'">Done</button>')+'<button class="btn ghost" data-a="logAnyway" data-k="'+esc(s+'|'+tm)+'">Log strength anyway</button></div></section>';
  }
  let h='<p class="os-intro"><b>'+esc(TNAME[tm])+'</b> · warm up 8 min, leave 1–2 reps in reserve on the main lifts.'+(last?' Last time: '+fmtS(last.date)+'.':' First time: start light.')+'</p>';
  const tb=budgetHtml(tm,s);
  h+='<div class="tbar sm" id="tb"'+(tb?'':' hidden')+'>'+tb+'</div>';
  if(tpl.note)h+='<p class="sm muted">'+esc(tpl.note)+'</p>';
  if(md==='short')h+='<p class="sm"><b>Short version</b> · the first 3 exercises, 2 working sets each.</p>';
  const dc=dayCtx(tm,s);
  const exHtml=(ex,k,list)=>{
    const cur=(sess&&sess.sets[ex.id])||[],lastS=lastSetsFor(ex.id,tm,s),lastTxt=setsTxt(ex,lastS),adv=adviceFor(ex,tm,s,dc),now=setsNow(tm,ex,s,dc);
    const grp=ex.g?list.filter(e=>e.g===ex.g):[],gi=grp.indexOf(ex),ssTag=ex.g?String.fromCharCode(65+list.filter((e,j)=>j<k&&e.g&&e.g!==ex.g&&list.findIndex(f=>f.g===e.g)===j).length)+(gi+1):'';
    h+='<div class="ex'+(ex.opt?' opt':'')+(ex.g?' ss'+(gi===0?' ss-first':'')+(gi===grp.length-1?' ss-last':''):'')+'"><div class="exh"><div><h2 class="exn">'+esc(ex.n)+'</h2>'+(ex.opt?'<span class="optb">Optional</span>':'')+'<span id="pr-'+esc(ex.id)+'">'+prHtml(ex,s)+'</span></div>'
      +'<span class="muted sm">'+esc(ex.s+' × '+(ex.r[0]===ex.r[1]?ex.r[0]:ex.r[0]+'–'+ex.r[1])+(ex.sec?' s':'')+' · '+(grp.length>1&&gi<grp.length-1?'no rest → '+ssTag.slice(0,1)+(gi+2):'rest '+ex.rest))+'</span></div>';
    if(grp.length>1)h+='<div class="ssn"><span class="optb ss">'+esc(ssTag)+'</span>'+esc(gi===grp.length-1?'Superset with '+grp.filter(e=>e!==ex).map(e=>e.n).join(', ')+' · rest after this one':'Superset: go straight to '+grp[gi+1].n+', no rest')+'</div>';
    if(ex.note)h+='<div class="sm muted" style="margin-top:4px">'+esc(ex.note)+'</div>';
    h+='<div class="exm"><span>'+(lastTxt?'Last: '+esc(lastTxt):'No previous session')+'</span>'+(ex.sec?'':'<label>Target <input class="in" inputmode="decimal" placeholder="kg" data-bind="targets|'+esc(ex.id)+'" data-t="n" value="'+esc(state.targets[ex.id]!=null?state.targets[ex.id]:'')+'"></label>')+stepSel(ex)+'</div>';
    if(adv){
      /* «Use» only when an open set shows something else than the advice; logged sets are never touched */
      const diff=[];
      for(let i=0;i<ex.s;i++){const o=now[i]||{};if(o.src==='logged')continue;
        if(o[adv.field]!==adv.v||(adv.reps!=null&&o.reps!==adv.reps))diff.push(i);}
      const t=advText(ex,adv);
      h+='<div class="exm adv" style="margin-top:4px"><span class="sm hint'+(adv.dir==='up'?'':adv.dir==='down'?' down':' hold')+'">'+esc(t)+'</span>'
        +(diff.length?'<button class="ib t" data-a="advUse" data-ex="'+esc(ex.id)+'" aria-label="'+esc('Use '+t.split(' · ')[0].replace(/^[↑↓] /,'')+' for the open sets of '+ex.n)+'">Use</button>':'')+'</div>';
    }
    const ln=LL.lastNote(state.sessions,ex.id,s);
    if(ln)h+='<div class="sm muted" style="margin-top:4px">Last note: '+esc(ln.text)+' <em>('+esc(fmtS(ln.date))+')</em></div>';
    h+=warmHtml(ex);
    for(let i=0;i<ex.s;i++)h+=setRow(tm,ex,i,cur[i]||{},now[i]);
    h+='<input class="in xnote" data-xn="'+esc(ex.id)+'" placeholder="Note for this exercise" aria-label="'+esc('Note for '+ex.n)+'" value="'+esc(((sess&&sess.xn)||{})[ex.id]||'')+'">';
    const orig=ex.swapOf||ex.id,cands=LL.candidates(EXALL[orig]||ex,EX[tm].concat(list),EXALL).filter(c=>c.id!==ex.id); /* T1: one already chosen for another exercise is not offered twice */ /* from the original: switch straight from one alternative to the other */
    if(ex.swapOf)h+='<div class="sm muted" style="margin-top:6px">Swapped for today · <button class="os-link" data-a="swapPick" data-orig="'+esc(orig)+'" data-to="">Back to '+esc((EX[tm].find(e=>e.id===orig)||{n:orig}).n)+'</button></div>';
    if(cands.length||ex.swapOf){
      h+='<div class="exm"><button class="ib t" data-a="swapOpen" data-ex="'+esc(ex.id)+'">Swap exercise</button></div>';
      if(ui.swapFor===ex.id)h+='<div class="swaps">'+(cands.length?cands.map(c=>'<button class="btn ghost" data-a="swapPick" data-orig="'+esc(orig)+'" data-to="'+esc(c.id)+'">'+esc(c.n)+'</button>').join(''):'<span class="sm muted">No alternatives known for this exercise.</span>')+'</div>';
    }
    h+='</div>';
  };
  list.forEach((ex,k)=>exHtml(ex,k,list));
  if(ML.rest.length){ /* «Short»: the rest, folded away; open it to log one anyway */
    h+='<details class="ex-rest"><summary class="sm">Not today · '+ML.rest.length+' more exercise'+(ML.rest.length>1?'s':'')+'</summary>';
    ML.rest.forEach((ex,k)=>exHtml(ex,k,ML.rest));h+='</details>';
  }
  h+='<section class="card"><div class="lab">Session note</div><input class="in" data-sn="1" placeholder="How did it feel?" aria-label="Session note" value="'+esc(sess?sess.note:'')+'"></section>';
  const fc=LL.finishCheck(sess,list);
  if(ui.logAnyway===s+'|'+tm&&(md==='easy'||md==='travel'))h='<p class="sm muted">'+(md==='easy'?'Easy day':'On the road')+' · logging anyway.</p>'+h;
  h+='<div class="btns"><button class="btn'+(ui.armed==='finish'?' warn':'')+'" data-a="finish">'+(ui.armed==='finish'?fc.logged+' of '+fc.total+' sets logged · tap again to finish':'Finish workout')+'</button></div>';
  return h+'<div class="rest-space" aria-hidden="true"></div>'; /* room below the last set: the rest bar never covers it */
}
function cardioCheck(f){
  const n=v=>String(v||'').trim()===''?null:pnum(v),bad=v=>String(v||'').trim()!==''&&pnum(v)==null;
  const m=n(f.m);
  if(m==null||!(m>=1&&m<=1440))return 'Enter the minutes (1–1440). Not saved.';
  if(bad(f.d)||bad(f.w)||bad(f.h))return 'Distance, watts and heart rate must be numbers. Not saved.';
  if(n(f.d)!=null&&n(f.d)<0||n(f.w)!=null&&n(f.w)<0||n(f.h)!=null&&(n(f.h)<20||n(f.h)>250))return 'Check distance, watts and heart rate. Not saved.';
  if(bad(f.f)||n(f.f)!=null&&!(n(f.f)>=1&&n(f.f)<=10))return 'Feel is 1 to 10. Not saved.';
  return '';
}
function cardioHtml(s){
  let h='<section class="card"><div class="lab">Add cardio · '+fmtD(s)+'</div><div class="fgrid"><label>Type<select class="sel" id="cd-k">'+KINDS.map(k=>'<option>'+k+'</option>').join('')+'</select></label><label>Minutes (needed)<input class="in" id="cd-m" inputmode="numeric" required aria-required="true"></label><label>Distance (km)<input class="in" id="cd-d" inputmode="decimal"></label><label>Avg watts<input class="in" id="cd-w" inputmode="numeric"></label><label>Avg heart rate<input class="in" id="cd-h" inputmode="numeric"></label><label>Feel 1–10<input class="in" id="cd-f" inputmode="numeric"></label></div><input class="in full" id="cd-n" placeholder="Note (optional)" aria-label="Note (optional)"><p class="sm" id="cd-err" role="alert" style="color:var(--bad)"></p><div class="btns"><button class="btn" data-a="addCardio">Save</button></div></section>';
  const list=state.sessions.filter(z=>z.type==='cardio'&&z.date===s);
  if(list.length)h+='<section class="card"><div class="lab">Logged this day</div>'+list.map(z=>'<div class="hist"><span>'+esc(z.kind)+' · '+(z.min||'?')+' min'+(z.dist?' · '+z.dist+' km':'')+(z.w?' · '+z.w+' W':'')+(z.feel?' · feel '+z.feel:'')+'</span>'+armBtn('sess'+z.id,'delSess','data-id="'+esc(z.id)+'"')+'</div>').join('')+'</section>';
  return h;
}
function histHtml(){
  const all=state.sessions.filter(sessHasData).sort((a,b)=>a.date<b.date?1:-1).slice(0,20);
  if(!all.length)return '<section class="card"><p class="muted">Nothing logged yet.</p></section>';
  return '<section class="card"><div class="lab">Recent sessions</div>'+all.map(z=>{
    let txt;
    if(z.type==='cardio')txt=z.kind+' · '+(z.min||'?')+' min'+(z.dist?' · '+z.dist+' km':'');
    else{const n=exOf(z.type,z).filter(ex=>setsTxt(ex,z.sets[ex.id])).length;txt=(PT[z.type]?planName(PT[z.type]):TNAME[z.type]||'Strength')+' · '+n+' exercise'+(n===1?'':'s');}
    return '<div class="hist"><span><b>'+fmtD(z.date)+'</b> · '+esc(txt)+'</span>'+armBtn('sess'+z.id,'delSess','data-id="'+esc(z.id)+'"')+'</div>';
  }).join('')+'</section>';
}
/* the workout chips: only templates the plan uses (its own templates, and the strength sessions four weeks back and
   ahead), not the built-in ones the plan does not use; the open one always stays */
function planTemplates(cur){
  const tpl=state.plan.templates||{},use={},t=T();
  Object.keys(tpl).forEach(k=>{if(tpl[k]&&!tpl[k].old)use[k]=1;});
  for(let i=-28;i<=28;i++){const d=add(t,i);[planFor(d),LP.pmOf(state.plan,d,state.days[d]||{},PT)].forEach(p=>{if(p&&p.k==='s'&&p.tm)use[p.tm]=1;});}
  return Object.keys(EX).filter(k=>k===cur||(use[k]&&!((tpl[k]||{}).old)));
}
function vTrain(){
  const s=ui.date,p=planFor(s),O=window.LDOS;
  let m=ui.tmode||'day';
  let h=(O?O.trainTop(s):'')+storageBanner();
  h+='<div class="seg os-modes" role="group" aria-label="What to log">'+['day'].concat(planTemplates(m),['cardio','hist']).map(k=>'<button class="'+(m===k?'on':'')+'" aria-pressed="'+(m===k)+'" data-a="tmode" data-m="'+k+'">'+(k==='day'?(s===T()?'Today\u2019s session':DAY[dow(s)]+'\u2019s session'):k==='cardio'?'Cardio':k==='hist'?'History':esc(TNAME[k]||k))+'</button>').join('')+'</div>';
  if(m==='day'){
    /* two sessions on the day (Spec 1): «Morning | Evening», the evening one with its steps, fueling and watch data */
    const TS=O&&O.trainSlots?O.trainSlots(s):null,cur=TS&&TS.cur,two=!!(TS&&TS.list.length>1),q=cur?cur.p:p,own=cur&&(two||cur.key!=='main')?cur:null;
    if(two)h+='<div class="seg os-slot">'+TS.list.map(x=>'<button class="'+(x===cur?'on':'')+'" data-a="slotSel" data-k="'+x.key+'">'+(x.key==='pm'?'Evening':'Morning')+' · '+esc(planName(x.p))+'</button>').join('')+'</div>';
    if(p.tests)h+='<section class="card"><div class="lab">Test results</div>'+testsHtml(p,s)+'</section>';
    /* the morning session was skipped or moved and nothing else is planned: no full log, only «Log anyway» (50 agents #04/#07) */
    if((state.days[s]||{}).skip&&!cur&&p.k!=='r')h+='<p class="os-intro">'+esc(planName(p))+' is skipped'+((state.days[s]||{}).movedTo?' (moved to '+DAY[dow(state.days[s].movedTo)]+')':'')+'. <button class="btn ghost" data-a="tmode" data-m="'+(p.k==='s'&&p.tm&&EX[p.tm]?esc(p.tm):'cardio')+'">Log anyway</button></p>';
    else if(q.k==='s'&&q.tm&&EX[q.tm])h+=strengthHtml(q.tm,s);else if(q.k==='c')h+=(O?O.cardioDay(s,own):cardioHtml(s));
    else h+='<p class="os-intro">Rest day. Sleep, walk, stretch.</p>';
  }
  else if(m==='cardio')h+=cardioHtml(s);else if(m==='hist')h+=histHtml();else h+=strengthHtml(m,s);
  return h+(O?O.trainBottom(s):'');
}

/* ================= BODY ================= */
function wChartInner(){
  const RV=window.LDReview,st=state.settings,t=T();
  const all=RV.weightSeries(state.weights);
  if(!all.length)return '<p class="muted">Log your weight now and then (fasted). Dots, the 7-day line and your target band appear here.'+(st.startWeight?' Start: about '+st.startWeight+' kg.':'')+'</p>';
  const from=add(t,-90),ser=all.filter(x=>x.d>=from),vis=ser.length?ser:all.slice(-1);
  const rate=st.wrMin!=null&&st.wrMax!=null?[st.wrMin,st.wrMax]:null;
  const first=vis[0].d,lastD=vis[vis.length-1].d,end=add(lastD>t?lastD:t,rate?14:0);
  const band=rate?RV.targetBand(all,rate,first,end):null;
  const wk=RV.weekAverages(state.weights).filter(x=>add(x.m,6)>=first);
  const vals=vis.map(x=>x.v).concat(vis.map(x=>x.avg));
  if(band)vals.push(band.lo[1].v,band.hi[1].v);
  let mn=Math.min.apply(null,vals)-.4,mx=Math.max.apply(null,vals)+.4;
  if(mx-mn<2){const c=(mx+mn)/2;mn=c-1;mx=c+1;}
  const span=Math.max(14,diff(first,end));
  const W=isPhone()?Math.max(240,Math.min(400,window.innerWidth-76)):400,H=170,L=40,R=8,Tp=10,B=22;
  const X=k=>L+(diff(first,k)/span)*(W-L-R),Y=v=>Tp+(1-(v-mn)/(mx-mn))*(H-Tp-B),P=(k,v)=>X(k).toFixed(1)+' '+Y(v).toFixed(1);
  let g='';
  [mn,(mn+mx)/2,mx].forEach(v=>{g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(v).toFixed(1)+'" y2="'+Y(v).toFixed(1)+'" stroke="var(--line)"/><text x="'+(L-4)+'" y="'+(Y(v)+3).toFixed(1)+'" text-anchor="end">'+r1(v)+'</text>';});
  if(band)g+='<path d="M'+P(band.lo[0].d,band.lo[0].v)+' L'+P(band.lo[1].d,band.lo[1].v)+' L'+P(band.hi[1].d,band.hi[1].v)+' Z" fill="var(--accent)" fill-opacity=".16" stroke="none"><title>Target band</title></path>'
    +'<path d="M'+P(band.lo[0].d,band.lo[0].v)+' L'+P(band.lo[1].d,band.lo[1].v)+' M'+P(band.hi[0].d,band.hi[0].v)+' L'+P(band.hi[1].d,band.hi[1].v)+'" stroke="var(--accent)" stroke-opacity=".5" stroke-dasharray="3 4" fill="none"/>';
  if(wk.length>1)g+='<path d="'+wk.map((x,i)=>(i?'L':'M')+P(add(x.m,3)<first?first:add(x.m,3),x.avg)).join(' ')+'" fill="none" stroke="var(--muted)" stroke-width="1.6" stroke-dasharray="5 4"/>';
  g+='<path d="'+vis.map((x,i)=>(i?'L':'M')+P(x.d,x.avg)).join(' ')+'" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
  vis.forEach(x=>{g+='<g class="os-hit" data-tip="'+esc(fmtD(x.d)+' · '+r1(x.v)+' kg · 7-day average '+r1(x.avg)+' kg')+'"><circle cx="'+X(x.d).toFixed(1)+'" cy="'+Y(x.v).toFixed(1)+'" r="10" fill="transparent"/><circle class="os-mk" cx="'+X(x.d).toFixed(1)+'" cy="'+Y(x.v).toFixed(1)+'" r="4.5"/><circle cx="'+X(x.d).toFixed(1)+'" cy="'+Y(x.v).toFixed(1)+'" r="2.8" fill="var(--accent)" fill-opacity=".4"/></g>';});
  g+='<text x="'+L+'" y="'+(H-5)+'">'+fmtS(first)+'</text><text x="'+(W-R)+'" y="'+(H-5)+'" text-anchor="end">'+fmtS(end)+'</text>';
  const wa=RV.weekAverages(state.weights).slice(-6).reverse();let rows='';
  wa.forEach((x,i,arr)=>{const p=arr[i+1];rows+='<div class="q"><span>Week '+isoWeek(x.m)+' · '+fmtS(x.m)+'</span><b>'+r1(x.avg)+' kg'+(p&&diff(p.m,x.m)===7?' <span class="d">'+(x.avg-p.avg>=0?'+':'')+r1(x.avg-p.avg)+'</span>':'')+'</b></div>';});
  const rt=RV.ratePerMonth(all,28);
  const goal=rate?'Target '+Math.min(rate[0],rate[1])+' to '+Math.max(rate[0],rate[1])+' kg per month'+(rt!=null?' · last 4 weeks '+(rt>=0?'+':'')+r1(rt)+' kg per month':'')+'.':(rt!=null?'Last 4 weeks: '+(rt>=0?'+':'')+r1(rt)+' kg per month. Set a target rate in Settings to see a band.':'Set a target rate in Settings to see a band.');
  return chartWrap('<svg class="chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Weight trend">'+g+'</svg>','Weight trend')+'<p class="muted sm">Dots: weigh-ins · line: 7-day average · dashed grey: week average'+(band?' · shaded: target band':'')+'. '+goal+'</p><div style="margin-top:6px">'+rows+'</div>';
}
function spark(vals){
  if(vals.length<2)return '';
  const mn=Math.min.apply(null,vals),mx=Math.max.apply(null,vals),W=70,H=26,rg=(mx-mn)||1;
  const pts=vals.map((v,i)=>(i*(W-4)/(vals.length-1)+2).toFixed(1)+','+(H-3-(v-mn)/rg*(H-6)).toFixed(1));
  return '<svg viewBox="0 0 '+W+' '+H+'" width="'+W+'" height="'+H+'"><polyline points="'+pts.join(' ')+'" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}
function benchHtml(){
  return BM.filter(b=>ui.bAll||(state.bench[b.id]||[]).length||ui.bopen===b.id).map(b=>{
    const es=state.bench[b.id]||[],last=es[es.length-1],first=es[0];
    const f=v=>b.time?fmtT(v):r1(v)+(b.u&&b.u!=='m:ss'?' '+b.u:'');
    let dl='';
    if(es.length>1){const dv=last.v-first.v,good=b.low?dv<0:dv>0;dl='<span class="d '+(dv===0?'':good?'up':'dn')+'">'+(dv>0?'+':'')+(b.time?(dv<0?'-':'+')+fmtT(Math.abs(dv)):r1(dv))+'</span>';}
    const e1=(last&&b.reps&&/^kg/.test(b.u))?' · e1RM '+r1(last.v*(1+b.reps/30))+' kg':'';
    let h='<div class="bm"><button class="bmh" data-a="bopen" data-id="'+b.id+'"><div class="nm"><b>'+esc(b.n)+'</b><div class="muted sm">'+(last?fmtS(last.date)+e1:'no entry yet')+'</div></div>'+spark(es.map(x=>x.v))+'<div class="v">'+(last?f(last.v):'–')+'<br>'+dl+'</div></button>';
    if(ui.bopen===b.id){
      h+='<div style="margin-top:10px">'+(b.base?'<p class="muted sm">'+esc(b.base)+'</p>':'')+'<div class="fgrid"><label>Date<input class="in" type="date" id="bd-'+b.id+'" value="'+T()+'"></label><label>Value'+(b.u?' ('+esc(b.u)+')':'')+'<input class="in" id="bv-'+b.id+'" inputmode="'+(b.time?'text':'decimal')+'" placeholder="'+(b.time?'m:ss':'')+'"></label></div><div class="btns"><button class="btn" data-a="addBench" data-id="'+b.id+'">Add entry</button></div>';
      h+=es.slice().reverse().slice(0,8).map((en,i)=>{const idx=es.length-1-i;return '<div class="hist"><span>'+fmtS(en.date)+' · <b>'+f(en.v)+'</b>'+(en.note?' · '+esc(en.note):'')+'</span>'+armBtn('b'+b.id+idx,'delBench','data-id="'+b.id+'" data-i="'+idx+'"')+'</div>';}).join('');
      h+='</div>';
    }
    return h+'</div>';
  }).join('');
}
function vProg(){
  const O=window.LDOS,sec=(t,b)=>'<section class="os-sec"><h2 class="os-h2">'+t+'</h2><div class="os-panel">'+b+'</div></section>';
  return (O?O.prog():'')+storageBanner()+'<div class="os-two" id="pj-body">'
    +sec('Tests',benchHtml()+'<button class="os-more" data-a="osAllTests">'+(ui.bAll?'Show only tests with results':'Show all tests')+'</button>')
    +sec('Weight',wInput()+'<div id="wchart">'+wChartInner()+'</div>')+'</div>';
}
/* weight: saved when you leave the field, only 30–250 kg (same check as on Today); earlier weigh-ins can be
   corrected or deleted in the list below the field */
function wInput(){
  const t=T(),v=state.weights[t];
  let h='<div class="os-wi"><span>Today, fasted</span><input class="in w" inputmode="decimal" data-chg="wSet" data-date="'+t+'" value="'+esc(v!=null?v:'')+'" placeholder="kg" aria-label="Weight today in kg"></div>';
  const all=Object.keys(state.weights).filter(d=>state.weights[d]!=null).sort().reverse();
  if(all.length){
    h+='<button class="os-link" data-a="wList" aria-expanded="'+(ui.wList?'true':'false')+'">'+(ui.wList?'Hide weigh-ins':'Change or delete a weigh-in')+'</button>';
    if(ui.wList)h+='<div class="os-wl">'+all.slice(0,14).map(d=>'<div class="hist"><label class="sm">'+fmtD(d)+' <input class="in w" inputmode="decimal" data-chg="wSet" data-date="'+d+'" value="'+esc(state.weights[d])+'" aria-label="Weight on '+fmtD(d)+' in kg"></label>'+armBtn('w'+d,'wDel','data-date="'+d+'"')+'</div>').join('')+'</div>';
  }
  return h;
}
function vSettings(){
  return (window.LDOS?window.LDOS.hero('Settings','Sync, data and plan.','',['Garmin via intervals.icu','Plan from Claude'],''):'')+storageBanner()+'<div class="os-two os-set">'+setupHtml()+claudeHtml()+'</div>';
}


function setupHtml(){
  let h='';
  if(window.LDSync)h+=window.LDSync.html();
  if(window.LDPush)h+=window.LDPush.html();
  if(window.LDWko)h+=window.LDWko.html();
  if(window.LDExam&&window.LDExam.html)h+=window.LDExam.html();
  if(window.LDGarmin)h+=window.LDGarmin.setupHtml()+window.LDGarmin.scaleHtml();
  h+='<section class="card"><div class="lab">Body weight goal</div><p class="muted sm">Target change per month in kg (for example 0.8 to 1.2; negative to lose). It draws a band in the weight chart. Leave both empty for no band.</p><p class="muted sm" id="wr-hint" role="status"></p><div class="fgrid"><label>From<input class="in" inputmode="decimal" data-bind="settings|wrMin" data-t="n" value="'+(state.settings.wrMin!=null?state.settings.wrMin:'')+'" placeholder="kg / month"></label><label>To<input class="in" inputmode="decimal" data-bind="settings|wrMax" data-t="n" value="'+(state.settings.wrMax!=null?state.settings.wrMax:'')+'" placeholder="kg / month"></label></div></section>';
  h+='<section class="card"><div class="lab">Backup</div><p class="muted sm">Your data is saved on this device and works without signal'+(window.LDSync&&window.LDSync.active()?', and is synced to your account.':'. Turn on sync above to share it between iPhone and PC.')+' A backup file is still a good idea once a month.</p>'+lastBackupHtml()+'<div class="btns"><button class="btn" data-a="export">Export backup</button><button class="btn ghost" data-a="showBackup">Show backup text</button></div>';
  if(ui.bk)h+='<textarea id="bk" class="in full" readonly>'+esc(ui.bk)+'</textarea><div class="btns"><button class="btn ghost" data-a="copy" data-target="bk">Copy backup text</button></div>';
  h+='<div class="lab" style="margin-top:16px">Restore</div><p class="muted sm">Paste the backup text, or choose the backup file. You see what is in it before anything changes. Restoring replaces your data on '+everywhere()+'; the current data is kept as a spare copy.</p>';
  if(ui.impPrev){
    const a=counts(ui.impPrev),b=counts(state),fewer=a.s+a.d+a.w<(b.s+b.d+b.w)/2;
    h+='<div class="acc" role="alert" style="margin-top:8px"><b>Restore this backup?</b><p class="sm">Backup: '+esc(countTxt(a))+'<br>Now: '+esc(countTxt(b))+'</p>'
      +(fewer?'<p class="sm" style="color:var(--bad)">The backup has much less in it than what you have now.</p>':'')
      +'<p class="muted sm">It replaces your data on '+everywhere()+'. You can undo it right after, and the current data stays as a spare copy below.</p>'
      +'<div class="btns"><button class="btn warn" data-a="impApply">Restore</button><button class="btn ghost" data-a="impCancel">Cancel</button></div></div>';
  }else h+='<textarea id="imp" class="in" placeholder="Paste backup text here" aria-label="Backup text"></textarea><div class="btns"><button class="btn ghost" data-a="importText">Check backup text</button><label class="btn ghost filebtn">Choose backup file<input type="file" id="impf" accept=".json,application/json" data-chg="importFile"></label></div>';
  h+='<div class="btns" style="margin-top:16px"><button class="btn warn" data-a="reset">'+(ui.armed==='reset'?'Tap again to erase everything on '+everywhere():'Reset all data')+'</button></div>';
  const sp=window.LDSync&&window.LDSync.sparesHtml?window.LDSync.sparesHtml():'';
  if(sp)h+='<div class="lab" style="margin-top:16px">Spare copies</div>'+sp;
  h+='</section>';
  return h;
}

const PNAME={A:'Strength A',B:'Strength B',C:'Strength C',RIDE:'Long ride',RUN_E:'Easy run',RUN_I:'Run intervals',ZW_SS:'Zwift session',REST:'Rest day'};
/* a title of its own from the plan (e.g. «Zwift sweet spot» for ZW_SS) wins over the short built-in name (Audit 2 #24) */
const planName=p=>{const own=(((state&&state.plan)||{}).sessions||{})[p.id],def=(LP.DEFAULT.sessions||{})[p.id];
  if(own&&own.t&&(!def||own.t!==def.t))return LP.shortTitle(own.t);
  return PNAME[p.id]||LP.shortTitle(p.t);};

/* strength: e1RM, PR, warm-ups, curves */
/* records only from plausible entries: a kg/lb slip is no new best (same filter as the lift chart, 50 agents #13) */
function e1Good(exId){const O=window.LDOS,a=e1Entries(exId);return O&&O.e1Clean?O.e1Clean(a).es:a;}
function e1Entries(exId){
  const ex=EXALL[exId],mp={};
  if(!ex||ex.sec||ex.bw)return [];
  state.sessions.forEach(z=>{
    if(z.type==='cardio'||!sessHasData(z))return;
    let best=0;((z.sets||{})[exId]||[]).forEach(x=>{if(x&&x.reps!=null&&x.kg>0){const e=x.kg*(1+x.reps/30);if(e>best)best=e;}});
    if(best>0&&(!mp[z.date]||best>mp[z.date]))mp[z.date]=best;
  });
  Object.keys(BM2EX).forEach(bid=>{if(BM2EX[bid]===exId)(state.bench[bid]||[]).forEach(e=>{const v=e.v*(1+BMD[bid].reps/30);if(!mp[e.date]||v>mp[e.date])mp[e.date]=v;});});
  return Object.keys(mp).sort().map(k=>({date:k,v:mp[k]}));
}
function prHtml(ex,s){
  if(ex.sec||ex.bw)return '';
  const es=e1Good(ex.id),cur=es.find(e=>e.date===s),prev=es.filter(e=>e.date<s).reduce((a,e)=>Math.max(a,e.v),0);
  if(!cur)return '';
  return (prev>0&&cur.v>prev?'<span class="prb">New best</span>':'')+'<span class="e1">e1RM '+r1(cur.v)+' kg</span>';
}
function updPR(exId){const el=$('#pr-'+exId);if(el&&EXALL[exId])el.innerHTML=prHtml(EXALL[exId],ui.date);}
function warmInner(ex){
  const t=+state.targets[ex.id];
  if(!(t>0))return 'Set a target weight to see warm-up sets.';
  return 'Warm-up: '+[[.4,8],[.6,5],[.75,3]].map(f=>{const w=t*f[0],kg=ex.wu==='bar'?Math.max(20,Math.round(w/2.5)*2.5):Math.max(4,Math.round(w));return kg+' kg × '+f[1];}).join(' → ');
}
function warmHtml(ex){return ex.wu?'<div class="sm muted" id="wu-'+esc(ex.id)+'" style="margin-top:4px">'+esc(warmInner(ex))+'</div>':'';}

const isPhone=()=>window.innerWidth<900;
/* «Reduce motion» on the phone: no smooth scrolling (CSS turns the transitions off) */
const calm=()=>{try{return window.matchMedia('(prefers-reduced-motion: reduce)').matches;}catch(x){return false;}};

/* ================= CLAUDE (More → Claude) =================
   A bridge to your Claude project: "Copy for Claude" gives the chat your real plan and recent data;
   when Claude changes something it ends its answer with a ```lifedash block, which "Import" previews and applies. */
const CLAUDE_INSTR=`Du hilfst Silas beim Training. Er nutzt eine eigene App, «Silas OS» (iPhone + PC). Sprich Deutsch mit ihm.

DATEN AUS DER APP
Wenn er einen Text einfügt, der mit "SILAS OS EXPORT" beginnt, ist das sein aktueller Stand: Plan, Übungen mit IDs, letzte Trainings, Tests, Gewicht. Nimm diesen Stand als Wahrheit, auch wenn frühere Chats etwas anderes sagen. Cardio-Werte kommen automatisch von Garmin.

ÄNDERUNGEN ZURÜCK IN DIE APP
Immer wenn du etwas änderst, das in die App gehört (Trainingsplan, Übungen, Wochenrhythmus, einzelne Tage, Normalwerte), beende deine Antwort mit genau EINEM Codeblock mit der Sprache lifedash. Er enthält gültiges JSON und NUR die Teile, die sich ändern. Silas kopiert ihn in die App (Settings → Import from Claude).

Format (alle Felder optional ausser "lifedash"):
\`\`\`lifedash
{
  "lifedash": 1,
  "summary": "Kurz, was sich ändert (1 Satz)",
  "note": "Plan-Notiz, z. B. Phase und Fokus der nächsten Wochen",
  "sessions": {
    "A": {"t": "Strength A · squat + push", "d": "Beschreibung für den Tag", "k": "s"},
    "MOB": {"t": "Mobility + core", "d": "30 min ...", "k": "r"},
    "ZW_SS": {"t": "Zwift sweet spot", "d": "Kurz", "k": "c", "steps": ["15 min warm-up Z1–Z2", "3 × 10 min @ 88–93 % FTP, 5 min easy between", "10 min cool-down"]}
  },
  "exercises": {
    "A": [
      {"id": "sq", "n": "Back squat", "s": 4, "r": [5, 8], "rest": "2–3 min", "low": true, "wu": "bar"},
      {"id": "hlr", "n": "Hanging leg raise", "s": 3, "r": [10, 15], "rest": "60 s", "bw": true}
    ]
  },
  "plan": {
    "replace": false,
    "sessions": {"TEMPO": {"t": "Tempo run", "d": "15 min easy, 20 min tempo, 10 min easy", "k": "c", "min": 45, "tags": ["hard"], "easy": "RUN_E"}},
    "phases": [{"from": "2027-01-04", "to": "2027-01-31", "name": "Build 1", "week": ["A", "RUN_I", "B", "ZW_SS", "C", "RIDE", "REST"]}],
    "tests": {"2027-01-30": {"t": "5 km test", "d": "15 min warm-up, 5 km on time", "k": "c", "tests": ["k5"]}}
  },
  "days": {"2027-01-06": "FTP"},
  "normal": {"rhr": [50, 56], "hrv": [60, 90]},
  "runHint": "Kurzer Hinweis für Lauftage bei Kälte",
  "goal": {"t": "5 km under 21:00", "date": "2027-01-27", "b": "k5"},
  "focus": {"2026-12-21": "Short text: what this week is about"}
}
\`\`\`

Regeln für den Block:
- "sessions": Einheiten-Vorlagen. Schlüssel = kurzer Code (A, B, C, RIDE, RUN_E, RUN_I, ZW_SS, REST oder neue). "k": "s" = Kraft (hat Übungen unter "exercises" mit demselben Schlüssel), "c" = Ausdauer, "r" = Ruhe. "t" Titel, "d" Beschreibung. Nur geänderte oder neue Einheiten schicken.
- "exercises": pro Kraft-Einheit die KOMPLETTE neue Übungsliste in Reihenfolge. Bestehende Übungen behalten ihre "id" (die App speichert den Verlauf pro id). Neue Übungen bekommen eine neue kurze id. "s" Sätze, "r" [min, max] Wiederholungen.
- "templates" (Kraft-Vorlagen, ersetzt "exercises"): {"OA": {"t": "Upper body A", "max": 45, "ex": [{"id": "pu", "n": "Pull-ups", "s": 3, "r": [6, 7], "rest": "90 s", "kg": 20, "g": "a", "opt": 1, "note": "..."}]}}. "g" = gleicher Superset-Code, "opt" = optional (Isolation als Puffer), "kg" = Gewicht fürs nächste Mal, "max" = Minuten. Ids bleiben stabil. Die App legt die Einheit selbst an. Zusätzlich möglich: "sessions" als LISTE geloggter Kraft-Einheiten [{"date","type","min","feel","energy","note","sets":{"id":[[kg,reps],...]}}] (gleiches Datum + gleiche Vorlage ersetzt), "bench": {"k5": [{"date","v"}]}, "weights": {datum: kg}, "notes": {datum: Text}. Cardio nie als Session (kommt von Garmin).
- "plan": der Trainingsplan als Daten. "sessions" wie oben, zusätzlich "min" (Minuten), "tags" (hard, easy, legs, upper, endurance, test) und "easy" (leichtere Ersatz-Einheit). "phases": Blöcke mit "from"/"to" (to leer = offen), "name" und "week" (7 Codes Mo–So); die spätere Phase gewinnt. "tests": Testtage nach Datum (null löscht einen). "week": Grundrhythmus ausserhalb der Phasen. "replace": true ersetzt den ganzen Plan, sonst wird ergänzt. Die App plant beim Tauschen mit diesen Tags neu (keine zwei harten Tage hintereinander, nach Beinen keine harten Laufintervalle, ein Ruhetag pro Woche).
- Wochen A/B und Abende (in "plan" und in jeder Phase): "week" = Woche A (7 Codes Mo–So). Mit "weekB" wechseln sich A und B ab. "pm" = 7 Codes für die Abend-Einheit Mo–So ("" = keine), "pmB" dasselbe für B-Wochen. "plan.ab": {"2027-01-04": "B"} legt eine einzelne Woche (Schlüssel = Montag) auf A oder B fest. Im Export steht pro Tag "evening …" für die Abend-Einheit, "(skipped)" für Ausgelassenes, "[short]"/"[easy instead]"/"[on the road]" für den Modus.
- "opt": 1 in einer Plan-Einheit = optional (fällt bei wenig Zeit zuerst weg, im Export "(optional)").
- "## How it felt" im Export: Morgen-Check-in (1–10, krank/Schmerz), Rückmeldung nach dem Training (1–10, Schmerz, Notiz) und Tagesnotizen der letzten 14 Tage. Kraft-Sätze stehen als kg×Wdh (RIR n), Übungsnotizen in [note: …]. Nutze das für die Planung.
- "days": einzelne Tage auf eine Einheit setzen. Tage mit "Changed this week in the app" hat Silas selbst umgeplant: nur ändern, wenn er es will.
- "steps": optional pro Ausdauer-Einheit, die Abschnitte in Reihenfolge (je max. 120 Zeichen). "% FTP" rechnet die App selbst in Watt um. Ohne "steps" teilt die App "d" an den Kommas auf.
- "wk": optional pro Ausdauer-Einheit in "plan.sessions" (Rad oder Lauf): das Workout für Uhr und Zwift als Schritte, z. B. [{"n": "Warm-up", "min": 15, "lo": 50, "hi": 65, "u": "ftp"}, {"rep": 3, "steps": [{"n": "Work", "min": 10, "lo": 88, "hi": 93, "u": "ftp"}, {"n": "Easy", "min": 5, "lo": 50, "u": "ftp"}]}] (nur Formatbeispiel). "min" Minuten, "lo"/"hi" Zielbereich ("hi" optional), "u" Einheit: "ftp" (% FTP), "w" (Watt), "lthr" (% Schwellenpuls), "pace" (% Schwellentempo); "cad" Trittfrequenz optional. Jeder Schritt braucht Dauer und Ziel; "rep" 2–30, keine Wiederholung in einer Wiederholung. Rad nur "ftp" oder "w" (Zwift kann keine Pulsziele), Lauf nur "pace" oder "lthr". Nur schicken, wenn die Ziele feststehen: Ohne "wk" sendet die App nichts, sie rät nie ein Ziel aus "d". "wk" ersetzt "d" und "steps" nicht. Gesendet wird nur, wenn Silas es in Settings eingeschaltet hat.
- "goals": {"weightRate": [min, max]} = Zielrate des Körpergewichts in kg pro Monat (zeichnet ein Band im Gewichtsdiagramm; [] = kein Band).
- "focus": Wochenfokus pro Woche, Schlüssel = Montag der Woche.
- "goal": Saisonziel für die Startseite ("b" = Test-ID, deren letzter Wert angezeigt wird, z. B. k5, ftp).
- "normal": persönliche Normalbereiche für Ruhepuls und HRV (werden privat gespeichert, nicht im Code).
- Texte im Block (Titel, Beschreibungen) auf Englisch, weil die App englisch ist.
- Daten immer als YYYY-MM-DD. Keine Kommentare im JSON.
- Wenn nichts für die App ändert: keinen Block.`;
/* Spec 7: per day of the last 14 days, the morning check-in, the feedback after each session (feel, pain, note) and the
   day's note; days without any of these are left out, and with none at all the block is left out */
function feltLines(t){
  const out=[],ci=state.checkins||{},fb=state.fb||{},clip=s=>String(s||'').replace(/\s+/g,' ').trim().slice(0,200);
  for(let i=13;i>=0;i--){
    const d=add(t,-i),parts=[],c=ci[d],n=clip((state.days[d]||{}).note);
    /* ill and pain apart (quiet morning): «check-in tired, pain (knee)»; an old entry keeps «ill or pain» */
    if(c&&(c.feel!=null||c.sick||c.note||c.tag||c.pain))parts.push('check-in '+([c.feel!=null?c.feel+'/10':null,c.tag,c.sick?(c.feel!=null?'ill or pain':'ill'):null,c.pain?'pain ('+c.pain+')':null].filter(Boolean).join(', ')||'–')+(clip(c.note)?' ('+clip(c.note)+')':''));
    Object.keys(fb).filter(k=>k.slice(0,10)===d).sort().forEach(k=>{const f=fb[k]||{},key=k.slice(11),p=key==='pm'?LP.pmOf(state.plan,d,state.days[d],PT):key==='main'?planFor(d):null;
      parts.push('after '+(p?p.t:key==='pm'?'evening session':'session')+': '+(f.feel!=null?f.feel+'/10':'–')+(f.area?', pain ('+f.area+')'+(f.cleared?' gone by '+f.cleared:''):f.pain?', pain':'')+(clip(f.note)?' ('+clip(f.note)+')':''));});
    if(n)parts.push('note: '+n);
    if(parts.length)out.push(DAY[dow(d)]+' '+d+': '+parts.join(' · '));
  }
  return out;
}
function claudeExport(){
  const t=T(),L=[];
  L.push('SILAS OS EXPORT · '+fmtD(t)+' '+pd(t).getFullYear());
  L.push('Plan started '+fmtS(START)+' · day '+(diff(START,t)+1)+' · tracking since '+fmtS(TRACK));
  const c=state.custom||{};
  if(c.note)L.push('Plan note: '+c.note);
  if(c.updated)L.push('Last plan change from Claude: '+fmtS(c.updated)+(c.summary?' – '+c.summary:''));
  /* season goal and this week's focus go back to Claude as well (50 agents #50) */
  if(c.goal&&c.goal.t){const es=c.goal.b?((state.bench||{})[c.goal.b]||[]):[],l=es[es.length-1];
    L.push('Season goal: '+c.goal.t+(c.goal.date?' · '+c.goal.date:'')+(l?' · last '+c.goal.b+' '+l.v+(l.date?' on '+l.date:''):''));}
  const fo=(c.focus||{})[monday(t)];if(fo)L.push('Week focus: '+fo);
  L.push('');
  /* the whole day (Spec 1/7): morning and evening, added sessions, time, mode, optional, skipped */
  L.push('## Next 14 days');
  const MODE_N={short:'short',easy:'easy instead',travel:'on the road'};
  for(let i=0;i<14;i++){
    const s=add(t,i),day=state.days[s]||{},items=LP.dayPlan(state.plan,s,day,PT);
    const one=e=>(e.key==='pm'?'evening ':e.extra!=null?'extra ':'')+(/^T\d/.test(e.id||'')?'TEST':(e.id||''))+' – '+e.t+(e.at?' at '+e.at:'')
      +(e.mode&&MODE_N[e.mode]?' ['+MODE_N[e.mode]+']':'')+(e.opt?' (optional)':'')+(e.skip?' (skipped)':'');
    L.push(DAY[dow(s)]+' '+s+': '+(items.length?items.map(one).join(' + '):'–')+(day.plan||day.planPm?' (set for this day)':''));
  }
  /* weekly rhythm with week A / B and the evenings, now and for the coming phases */
  const pm7=a=>Array.isArray(a)&&a.length===7,ev=a=>pm7(a)&&a.some(Boolean)?a.map(x=>x||'-').join(', '):'';
  const rhythm=src=>(src.weekB?'week A: ':'')+(src.week||[]).join(', ')+(ev(src.pm)?' · evenings'+(ev(src.pmB)?' A':'')+': '+ev(src.pm):'')
    +(src.weekB?' · week B: '+src.weekB.join(', '):'')+(ev(src.pmB)?' · evenings B: '+ev(src.pmB):'');
  const ph=LP.phaseAt(state.plan,t),src=ph||(pm7(state.plan.week)?state.plan:{week:weekFor(t)});
  L.push('Weekly rhythm now (Mon–Sun): '+rhythm(src)+(src.weekB?' · this week is '+LP.abOf(state.plan,t):'')+(ph?' · phase '+(ph.name||'')+' from '+ph.from+(ph.to?' to '+ph.to:''):''));
  const fut=(state.plan.phases||[]).filter(p=>p.from>t);
  if(fut.length)L.push('Next phases: '+fut.map(p=>(p.name||'phase')+' '+p.from+(p.to?'–'+p.to:'')+': '+rhythm(p)).join(' | '));
  const tdays=Object.keys(state.plan.tests||{}).filter(d=>d>=t).sort();
  if(tdays.length)L.push('Test days: '+tdays.map(d=>d+' '+state.plan.tests[d].t).join(' | '));
  const why=weekDays(monday(t)).filter(d=>(state.days[d]||{}).why||(state.days[d]||{}).whyPm).map(d=>DAY[dow(d)]+': '+[state.days[d].why,state.days[d].whyPm?'evening '+state.days[d].whyPm:''].filter(Boolean).join(', '));
  if(why.length)L.push('Changed this week in the app: '+why.join(' · '));
  L.push('');
  L.push('## Session templates');
  Object.keys(PT).filter(k=>['PREP','TRIP'].indexOf(k)<0).forEach(k=>{const p=PT[k];L.push(k+' ['+({s:'strength',c:'cardio/sport',r:'rest'}[p.k]||p.k)+']: '+p.t+' – '+p.d);});
  L.push('');
  L.push('## Strength exercises (id · name · sets × reps · rest · last time · hint)');
  Object.keys(EX).forEach(k=>{
    const last=lastSession(k,add(t,1));
    L.push(k+' · '+(TNAME[k]||'')+(last?' (last done '+last.date+')':' (not done yet)'));
    EX[k].forEach(ex=>{
      const lt=last?setsTxt(ex,last.sets[ex.id]):'',av=adviceFor(ex,k,add(t,1)),h=av?{text:'next: '+advText(ex,av)}:null;
      L.push('  - '+ex.id+' · '+ex.n+' · '+ex.s+'×'+ex.r[0]+'–'+ex.r[1]+(ex.sec?' s':'')+' · '+(ex.rest||'')+(ex.low?' · legs':'')+(ex.bw?' · bodyweight+':'')
        /* superset group, optional, swap group and alternatives: a template sent back replaces the whole template, so these must be visible */
        +(ex.g?' · superset '+ex.g:'')+(ex.opt?' · optional':'')+(ex.sg?' · swap group '+ex.sg:'')+(Array.isArray(ex.alt)&&ex.alt.length?' · alternatives '+ex.alt.map(a=>a&&a.id||a).join('/'):'')+(lt?' · last: '+lt:'')+(h?' · '+h.text:''));
    });
  });
  const nm=(state.custom||{}).normal;if(nm)L.push('Normal ranges: resting HR '+nm.rhr.join('–')+', HRV '+nm.hrv.join('–'));
  L.push('');
  L.push('## Tests (latest)');
  BM.forEach(b=>{const e=(state.bench[b.id]||[]).slice(-1)[0];if(e)L.push(b.n+': '+(b.time?fmtT(e.v):e.v)+(b.u&&!b.time?' '+b.u:'')+' ('+e.date+')');});
  L.push('');
  L.push('## This week so far');
  L.push(buildCheckin(monday(t)));
  if(monday(t)>TRACK){L.push('');L.push('## Last week');L.push(buildCheckin(add(monday(t),-7)));}
  const felt=feltLines(t);
  if(felt.length){L.push('');L.push('## How it felt (last 14 days)');felt.forEach(x=>L.push(x));}
  L.push('');
  L.push('To change the plan, end your answer with a ```lifedash block (see the project instructions).');
  return L.join('\n');
}
/* ---------- import ---------- */
function clParse(text){
  const src=String(text||'');
  let raw=null;
  const m=src.match(/```\s*lifedash\s*([\s\S]*?)```/i)||src.match(/```\s*json\s*([\s\S]*?"lifedash"[\s\S]*?)```/i);
  if(m)raw=m[1];
  else{const a=src.indexOf('{'),b=src.lastIndexOf('}');if(a>=0&&b>a)raw=src.slice(a,b+1);}
  if(!raw)return {err:'No lifedash block found. Copy Claude’s whole answer or just the block.'};
  let o;try{o=JSON.parse(raw);}catch(e){return {err:'The block is not valid JSON ('+e.message+'). Ask Claude to send it again.'};}
  if(!o||typeof o!=='object'||!o.lifedash)return {err:'This is JSON, but not a lifedash block.'};
  const out={summary:String(o.summary||''),warn:[]},isDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
  const slug=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'').slice(0,8)||'ex'+Math.random().toString(36).slice(2,6);
  if(o.note!=null)out.note=String(o.note);
  /* templates, logged sessions (an array), tests, weights, day notes: see js/lift.js */
  const dat=LL.parseData(o);
  if(LL.hasData(dat)){out.data=dat;out.warn=out.warn.concat(dat.warn);}
  if(o.sessions&&typeof o.sessions==='object'&&!Array.isArray(o.sessions)){
    out.sessions={};
    Object.keys(o.sessions).forEach(k=>{const v=o.sessions[k]||{},key=String(k).toUpperCase().replace(/[^A-Z0-9_]/g,'');if(!key||!v.t){out.warn.push('Session '+k+' skipped (no title)');return;}
      out.sessions[key]={t:String(v.t),d:String(v.d||''),k:['s','c','r'].indexOf(v.k)>=0?v.k:'c'};
      if(Array.isArray(v.steps))out.sessions[key].steps=v.steps.slice(0,12).map(x=>String(x).slice(0,120)).filter(Boolean);});
  }
  if(o.exercises&&typeof o.exercises==='object'){
    out.exercises={};
    Object.keys(o.exercises).forEach(k=>{
      const key=String(k).toUpperCase().replace(/[^A-Z0-9_]/g,''),L=o.exercises[k];
      if(!Array.isArray(L)||!L.length){out.warn.push('Exercises for '+k+' skipped (empty)');return;}
      out.exercises[key]=L.map(e=>{
        let r=Array.isArray(e.r)?e.r.map(Number):[Number(e.r)||8,Number(e.r)||8];if(r.length<2)r=[r[0],r[0]];
        const x={id:String(e.id||slug(e.n)),n:String(e.n||e.id||'Exercise'),s:Math.max(1,Math.min(10,parseInt(e.s,10)||3)),r:[r[0]||1,r[1]||r[0]||1],rest:String(e.rest||'90 s')};
        if(e.low)x.low=1;if(e.bw)x.bw=1;if(e.sec)x.sec=1;if(e.wu==='bar'||e.wu==='db')x.wu=e.wu;
        return x;
      });
    });
  }
  const knownKey=k=>!!(PT[k]||(out.sessions&&out.sessions[k]));
  const wk=(a,name)=>{if(!Array.isArray(a))return undefined;const w=a.map(x=>String(x).toUpperCase());if(w.length!==7||!w.every(knownKey)){out.warn.push(name+' skipped (needs 7 known session codes)');return undefined;}return w;};
  if(o.plan&&typeof o.plan==='object'){const r=LP.parsePlan(o.plan,knownKey,id=>!!BMD[id]);out.plan=r.plan;out.warn=out.warn.concat(r.warn);}
  // older blocks: "week" and "phases" outside "plan" become plan phases from today / from their date
  const legW=o.week?wk(o.week,'week'):null,legP=Array.isArray(o.phases)?o.phases.map(p=>({from:p&&p.from,to:null,name:'',week:wk(p&&p.week,'phase week')})).filter(p=>isDate(p.from)&&p.week):[];
  if(legW)legP.push({from:T(),to:null,name:'Week from Claude',week:legW});
  if(legP.length){out.plan=out.plan||{};out.plan.phases=(out.plan.phases||[]).concat(legP);}
  if(o.weekAfterFootball)out.warn.push('weekAfterFootball ignored (use plan phases)');
  if(o.days&&typeof o.days==='object'){out.days={};Object.keys(o.days).forEach(d=>{const k=String(o.days[d]).toUpperCase();if(isDate(d)&&knownKey(k))out.days[d]=k;else out.warn.push('Day '+d+' skipped');});}
  const rng=a=>Array.isArray(a)&&a.length===2&&a.every(v=>isFinite(+v))?[+a[0],+a[1]].sort((x,y)=>x-y):null;
  if(o.normal&&typeof o.normal==='object'){const r=rng(o.normal.rhr),h=rng(o.normal.hrv);if(r&&h)out.normal={rhr:r,hrv:h};else out.warn.push('normal skipped (needs rhr and hrv as [low, high])');}
  if(o.runHint!=null)out.runHint=String(o.runHint).slice(0,120);
  if(o.focus&&typeof o.focus==='object'){out.focus={};Object.keys(o.focus).forEach(k=>{if(isDate(k)&&o.focus[k])out.focus[k]=String(o.focus[k]).slice(0,200);});}
  if(o.goal&&typeof o.goal==='object'&&o.goal.t)out.goal={t:String(o.goal.t).slice(0,80),date:isDate(o.goal.date)?o.goal.date:null,b:o.goal.b?String(o.goal.b).slice(0,20):null};
  if(o.goals&&typeof o.goals==='object'&&!Array.isArray(o.goals)){
    const wr=o.goals.weightRate;
    if(wr===null||(Array.isArray(wr)&&!wr.length))out.weightRate=[null,null]; // empty = no band
    else if(Array.isArray(wr)&&wr.length===2&&wr.every(v=>isFinite(+v)&&v!==null&&v!==''))out.weightRate=[Math.min(+wr[0],+wr[1]),Math.max(+wr[0],+wr[1])];
    else if(wr!=null)out.warn.push('goals.weightRate skipped (needs [min, max] in kg per month)');
    Object.keys(o.goals).forEach(k=>{if(k!=='weightRate')out.warn.push('goals.'+k+' ignored');});
  }else if(o.goals)out.warn.push('goals ignored (use {"weightRate":[min,max]})');
  ['todos','events','learn','fuel'].forEach(k=>{if(o[k])out.warn.push(k+' ignored (not part of the app any more)');});
  return out;
}
/* what would change, as readable lines */
function clDiff(x){
  const L=[],exTxt=e=>e.n+' '+e.s+'×'+e.r[0]+'–'+e.r[1]+(e.sec?' s':'');
  if(x.note!=null)L.push('Plan note: “'+x.note+'”');
  Object.keys(x.sessions||{}).forEach(k=>{const o=PT[k],n=x.sessions[k];L.push((o?'Session '+k+' changed: ':'New session '+k+': ')+n.t+(o&&o.d!==n.d?' – '+n.d:''));});
  Object.keys(x.exercises||{}).forEach(k=>{
    const old=EX[k]||[],nw=x.exercises[k],oi={};old.forEach(e=>oi[e.id]=e);const ni={};nw.forEach(e=>ni[e.id]=e);
    const ch=[];
    nw.forEach(e=>{const o=oi[e.id];if(!o)ch.push('+ '+exTxt(e));else if(exTxt(o)!==exTxt(e)||o.rest!==e.rest)ch.push(exTxt(o)+' → '+exTxt(e)+(o.rest!==e.rest?' ('+e.rest+')':''));});
    old.forEach(e=>{if(!ni[e.id])ch.push('− '+e.n);});
    if(!ch.length&&old.map(e=>e.id).join()!==nw.map(e=>e.id).join())ch.push('new order');
    L.push((old.length?'Strength '+k+': ':'New strength '+k+': ')+(ch.length?ch.join(' · '):'no change'));
  });
  const P=x.plan;
  if(P){
    const cur=state.plan||{};
    if(P.replace)L.push('Replaces the whole plan (rhythm, phases, test days). Your logged sessions stay.');
    /* plain names: the new title if the block brings the session, else the current one */
    const nm=k=>{const s=(P.sessions||{})[k]||PT[k];return s?(PNAME[k]||LP.shortTitle(s.t)):k;};
    const wk=w=>w.map((k,i)=>DAY[i]+' '+nm(k)).join(' · ');
    /* evening sessions (pm / pmB): only the days that have one */
    const ev=a=>Array.isArray(a)?a.map((k,i)=>k?DAY[i]+' '+nm(k):null).filter(Boolean).join(' · '):'';
    Object.keys(P.sessions||{}).forEach(k=>{const n=P.sessions[k],o=(cur.sessions||{})[k];
      /* wk: the workout for watch and Zwift (js/workout.js); a change of it alone is a change too */
      const wkCh=JSON.stringify((o&&o.wk)||null)!==JSON.stringify(n.wk||null),W=window.LDWorkout;
      const wkT=wkCh?(n.wk&&W?' · workout for watch/Zwift: '+W.summary(n.wk):o&&o.wk?' · workout for watch/Zwift removed':''):'';
      if(o&&o.t===n.t&&(o.d||'')===(n.d||'')&&!wkCh)return; /* same as before: no line */
      L.push((o?'Changed session: ':'New session: ')+LP.shortTitle(n.t)+(o&&LP.shortTitle(o.t)!==LP.shortTitle(n.t)?' (was '+LP.shortTitle(o.t)+')':'')+(o&&o.d!==n.d&&n.d?' – '+n.d:'')+wkT);});
    if(P.week){const old=LP.weekFor({week:cur.week},'2000-01-03'),d=[];P.week.forEach((k,i)=>{if(k!==old[i])d.push(DAY[i]+' '+nm(old[i])+' → '+nm(k));});L.push('Base week: '+(d.length?d.join(', '):'no change'));}
    (P.phases||[]).forEach(p=>{const was=(cur.phases||[]).some(q=>q.from===p.from);L.push((was?'Phase changed ':'New phase ')+(p.name?'«'+p.name+'» ':'')+fmtS(p.from)+(p.to?' – '+fmtS(p.to):' on')+(p.weekB?' · week A: ':': ')+wk(p.week)+(ev(p.pm)?' · evenings'+(p.pmB?' A':'')+': '+ev(p.pm):'')+(p.weekB?' · week B: '+wk(p.weekB):'')+(ev(p.pmB)?' · evenings B: '+ev(p.pmB):''));});
    Object.keys(P.tests||{}).sort().forEach(d=>L.push(P.tests[d]?'Test day '+fmtD(d)+': '+P.tests[d].t:'Test day '+fmtD(d)+' removed'));
  }
  Object.keys(x.days||{}).forEach(d=>L.push(fmtD(d)+': '+(planFor(d).id||'')+' → '+x.days[d]));
  if(x.normal)L.push('Normal ranges: resting HR '+x.normal.rhr.join('–')+', HRV '+x.normal.hrv.join('–'));
  Object.keys(x.focus||{}).forEach(k=>L.push('Week focus '+k+': '+x.focus[k]));
  if(x.weightRate)L.push(x.weightRate[0]==null?'Weight target band: off':'Weight target: '+x.weightRate[0]+' to '+x.weightRate[1]+' kg per month');
  if(x.goal)L.push('Season goal: '+x.goal.t+(x.goal.date?' · '+x.goal.date:''));
  if(x.runHint!=null)L.push('Run hint: “'+x.runHint+'”');
  if(x.data)LL.diffLines(state,x.data,fmtS,id=>{const b=BMD[id];return b?{n:b.n,f:v=>b.time?fmtT(v):r1(+v)+(b.u&&b.u!=='m:ss'?' '+b.u:'')}:null;}).forEach(l=>L.push(l));
  return L;
}
function clApply(x){
  const c=state.custom=state.custom||{};
  if(x.note!=null)c.note=x.note;
  // sessions (top level or inside "plan"), rhythm, phases and test days all go into state.plan
  if(x.sessions||x.plan){
    const P=Object.assign({},x.plan||{});
    if(x.sessions)P.sessions=Object.assign({},x.sessions,P.sessions||{});
    state.plan=LP.mergePlan(state.plan,P,T());
  }
  if(x.data)LL.applyData(state,x.data);
  if(x.exercises)c.exercises=Object.assign({},c.exercises||{},x.exercises);
  /* a session set for a day replaces a skip, a move or a mode there; the other side of a move goes back too (50 agents #05) */
  Object.keys(x.days||{}).forEach(d=>{const O=window.LDOS;if(O&&O.unlinkMove)O.unlinkMove(d,false);const z=state.days[d]=state.days[d]||{};z.plan=x.days[d];['skip','why','mode','movedTo','movedFrom'].forEach(k=>delete z[k]);});
  if(x.normal)c.normal=x.normal;
  if(x.runHint!=null)c.runHint=x.runHint;
  if(x.weightRate){state.settings.wrMin=x.weightRate[0];state.settings.wrMax=x.weightRate[1];}
  if(x.goal)c.goal=x.goal;
  if(x.focus)c.focus=Object.assign({},c.focus||{},x.focus);
  c.updated=T();if(x.summary)c.summary=x.summary;
  c.log=[{date:T(),summary:x.summary||clDiff(x).slice(0,2).join(' · ')}].concat(c.log||[]).slice(0,8);
  applyCustom();
}
function claudeHtml(){
  const c=state.custom||{};
  let h='<section class="card"><div class="lab">Your Claude project</div><p class="muted sm">Work on your plans in the Claude project “silas” and keep the app in step:</p>'
    +'<ol class="cl-steps"><li><b>Copy for Claude</b> and paste it into a chat in the project. Claude then sees your real plan and the last weeks.</li><li>When Claude changes something, its answer ends with a <b>lifedash</b> block.</li><li>Copy the answer (or just the block), paste it below, check the preview, apply.</li></ol>'
    +'<div class="btns"><button class="btn" data-a="clCopy">Copy for Claude</button></div><p class="muted sm">Includes how you felt and your notes. Copied only when you tap.</p>'
    +(ui.clOut?'<textarea class="in full" readonly style="margin-top:10px">'+esc(ui.clOut)+'</textarea>':'')+'</section>';
  h+='<section class="card"><label class="lab" for="cl-imp">Import from Claude</label><textarea id="cl-imp" class="in full" placeholder="Paste Claude’s answer or the ```lifedash block here">'+esc(ui.clText||'')+'</textarea><div class="btns"><button class="btn" data-a="clCheck">Check</button>'+(ui.clPrev?'<button class="btn ghost" data-a="clCancel">Cancel</button>':'')+'</div>';
  if(ui.clErr)h+='<p class="sm" role="alert" style="color:var(--bad);margin-top:10px">'+esc(ui.clErr)+'</p>';
  if(ui.clPrev){
    const d=clDiff(ui.clPrev);
    h+='<div class="cl-prev"><div class="lab" style="margin-top:12px">Preview</div>'+(ui.clPrev.summary?'<p class="sm"><b>'+esc(ui.clPrev.summary)+'</b></p>':'')
      +(d.length?'<ul class="cl-list">'+d.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'<p class="muted sm">Nothing to change.</p>')
      +(ui.clPrev.warn.length?'<p class="sm" style="color:var(--warn)">'+esc(ui.clPrev.warn.join(' · '))+'</p>':'')
      +(d.length?'<div class="btns"><button class="btn" data-a="clApply">Apply changes</button></div>':'')+'</div>';
  }
  h+='</section>';
  h+='<section class="card"><div class="lab">Plan changes</div>';
  if(c.updated){
    h+=(c.note?'<p class="sm"><b>Plan note:</b> '+esc(c.note)+'</p>':'')+'<ul class="cl-list">'+(c.log||[]).map(l=>'<li><b>'+esc(fmtS(l.date))+'</b> · '+esc(l.summary||'')+'</li>').join('')+'</ul>';
    h+='<div class="btns"><button class="btn warn" data-a="clReset">'+(ui.armed==='clReset'?'Tap again: back to the built-in plan':'Back to the built-in plan')+'</button></div><p class="muted sm">Sessions, exercises, rhythm and phases go back to the built-in plan. Your logged sessions are kept, the old plan is kept as a backup.</p>';
  }else h+='<p class="muted sm">No changes from Claude yet – the app uses the built-in plan.</p>';
  h+='</section>';
  h+='<section class="card"><div class="lab">Set up the project once</div><p class="muted sm">claude.ai → Projects → <b>silas</b> → <b>Instructions</b> (“Set project instructions”) → paste this text → Save. From then on Claude knows the app and answers with lifedash blocks.</p><div class="btns"><button class="btn ghost" data-a="clInstr">Copy project instructions</button></div></section>';
  return h;
}
async function clClip(text,msg){
  try{await navigator.clipboard.writeText(text);ui.clOut=null;toast(msg);}
  catch(e){ui.clOut=text;render();toast('Select the text below and copy it');}
}

/* ================= render + actions ================= */
const OSV=k=>window.LDOS&&window.LDOS[k]?window.LDOS[k]():'<p class="muted">Loading…</p>';
const VIEWS={today:()=>OSV('today')+storageBanner(),cal:()=>OSV('plan'),train:vTrain,prog:vProg,more:vSettings};
/* Phone: five slim tabs. Desktop: the sidebar is a table of contents with small chapters in groups. */
const NAV_PHONE=[{id:'today',l:'Today',tab:'today',ic:'today'},{id:'plan',l:'Plan',tab:'cal',ic:'cal'},{id:'train',l:'Training',tab:'train',ic:'train'},{id:'prog',l:'Progress',tab:'prog',ic:'prog'},{id:'set',l:'Settings',tab:'more',ic:'gear'}];
const navOn=n=>ui.tab===n.tab;
function tabsHtml(){
  const ico=k=>'<span class="ic"><svg viewBox="0 0 20 20" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+ICONS[k]+'</svg></span>';
  return '<div class="os-brand" aria-hidden="true">S</div>'+NAV_PHONE.map(n=>'<button class="tb '+(navOn(n)?'on':'')+'" data-a="nav" data-id="'+n.id+'" aria-label="'+n.l+'" title="'+n.l+'"'+(navOn(n)?' aria-current="page"':'')+'>'+ico(n.ic)+'<span class="tl">'+n.l+'</span></button>').join('');
}
/* ---------- focus survives a redraw: the same control (by its data attributes) gets it back, so Tab does not start
   at the top after every ✓, + / − or RIR ---------- */
const FK=['a','ex','i','f','v','d','k','t','m','id','date','g','to','slot'];
function focusKey(e){
  if(!e||e===document.body||!e.closest||!e.closest('#view,#tabs,#modalroot'))return null;
  if(e.id)return '#'+e.id;
  const ds=e.dataset||{},parts=FK.filter(k=>ds[k]!=null).map(k=>'[data-'+k+'="'+String(ds[k]).replace(/["\\]/g,'\\$&')+'"]');
  return parts.length?e.tagName.toLowerCase()+parts.join(''):null;
}
function focusBack(key){if(!key)return;try{const e=document.querySelector(key);if(e&&e.focus)e.focus({preventScroll:true});}catch(x){}}
function render(keep){
  const y=window.scrollY,v=$('#view'),fk=focusKey(document.activeElement),hadSheet=!!render.sheet;
  v.dataset.tab=ui.tab;
  v.innerHTML=(ui.upd?'<section class="card note upd"><b>New version ready</b><div class="btns"><button class="btn" data-a="doUpdate">Reload now</button></div></section>':'')+(ui.osD&&window.LDOS?window.LDOS.detail():VIEWS[ui.tab]());
  $('#tabs').innerHTML=tabsHtml();
  sheetLayer(hadSheet,fk);
  if(keep!==false)window.scrollTo(0,y);
  if(!render.sheet||hadSheet)focusBack(fk);
  /* the chosen workout chip stays in view (the row scrolled back to its start) */
  const on=$('#view .os-modes .on'),bar=on&&on.parentNode;
  if(bar&&bar.clientWidth&&bar.scrollWidth>bar.clientWidth)bar.scrollLeft=Math.max(0,on.offsetLeft-(bar.clientWidth-on.offsetWidth)/2);
  fitCharts();
  updBadge();
}
/* ---------- sheets as real dialogs: drawn into #modalroot (outside the page), the page and tab bar inert and not
   scrolling behind, focus into the sheet on open and back to the button that opened it on close ---------- */
function sheetLayer(had,fk){
  const root=$('#modalroot'),v=$('#view'),tabs=$('#tabs');if(!root)return;
  root.innerHTML='';
  const sh=ui.osSheet&&v.querySelector?v.querySelector('.os-sheet'):null,bg=sh&&v.querySelector('.os-sheet-bg');
  const on=!!(sh&&sh.nodeType===1);
  if(on){if(bg)root.appendChild(bg);root.appendChild(sh);
    const h2=sh.querySelector('h2');if(h2){h2.id='os-sheet-h';h2.setAttribute('tabindex','-1');sh.setAttribute('aria-labelledby','os-sheet-h');}}
  v.inert=on;if(tabs)tabs.inert=on;
  try{document.body.classList.toggle('os-locked',on);}catch(x){}
  if(on&&!had){render.back=ui.sheetBack||fk;const f=sh.querySelector('h2')||sh;try{f.focus({preventScroll:true});}catch(x){}}
  if(!on&&had){const b=render.back;render.back=null;ui.sheetBack=null;setTimeout(()=>focusBack(b),0);}
  render.sheet=on;
}
/* ---------- charts: tap, hover or arrow keys show the date and value of a point under the chart ---------- */
function chartWrap(svg,label){
  return '<div class="os-chart" tabindex="0" role="group" aria-label="'+esc((label||'Chart')+'. Tap a point or use the arrow keys for date and value')+'">'+svg+'<p class="os-tipout" aria-live="polite"></p></div>';
}
function chartPick(box,i){
  const hs=Array.prototype.slice.call(box.querySelectorAll('.os-hit'));if(!hs.length)return;
  i=Math.max(0,Math.min(hs.length-1,i));
  hs.forEach((h,k)=>h.classList.toggle('on',k===i));box.dataset.sel=String(i);
  const o=box.querySelector('.os-tipout');if(o)o.textContent=hs[i].getAttribute('data-tip')||'';
}
function chartHit(e){
  const h=e.target&&e.target.closest&&e.target.closest('.os-hit'),box=h&&h.closest('.os-chart');if(!box)return;
  chartPick(box,Array.prototype.indexOf.call(box.querySelectorAll('.os-hit'),h));
}
document.addEventListener('click',chartHit);
document.addEventListener('pointerover',e=>{if(e.pointerType==='mouse')chartHit(e);});
document.addEventListener('keydown',e=>{
  const box=e.target&&e.target.classList&&e.target.classList.contains('os-chart')?e.target:null;if(!box)return;
  const n=box.querySelectorAll('.os-hit').length,cur=box.dataset.sel!=null?+box.dataset.sel:n;
  const to={ArrowLeft:cur-1,ArrowRight:box.dataset.sel!=null?cur+1:n-1,Home:0,End:n-1}[e.key];
  if(to==null||!n)return;e.preventDefault();chartPick(box,to);
});
/* chart text in viewBox units grows with a wide panel (27 px on a desktop): scaled back to 12 px on screen */
function fitCharts(){
  try{document.querySelectorAll('#view svg.os-svg,#view svg.chart').forEach(s=>{
    const vb=s.viewBox&&s.viewBox.baseVal,w=s.getBoundingClientRect().width;
    if(vb&&vb.width&&w)s.style.setProperty('--fs',(12*vb.width/w).toFixed(2)+'px');});}catch(x){}
}
let fitT=null;window.addEventListener('resize',()=>{clearTimeout(fitT);fitT=setTimeout(fitCharts,150);});
/* Reminders are off: keep the tab title fixed and clear any old badge on the app icon */
function updBadge(){document.title='Silas OS';try{if(navigator.clearAppBadge)navigator.clearAppBadge().catch(()=>{});}catch(e){}}
// Silas OS look on every device (chosen 19 Dec 2026)
function devTheme(){return 'os';}
function applyTheme(){
  const th=devTheme(),root=document.documentElement;
  if(th==='light'||th==='dark'||th==='os')root.setAttribute('data-theme',th);
  else root.removeAttribute('data-theme');
  // status bar / window colour follows the chosen theme
  const dark=th==='dark'||(th==='auto'&&window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelectorAll('meta[name="theme-color"]').forEach(m=>m.setAttribute('content',th==='os'?'#141a24':dark?'#0d0c1f':'#f4f5fc'));
}
/* the scale key is like a password: not in backup files (restoring keeps the key of this device) */
function exportJson(){const o=Object.assign({},state);if(o.scale){o.scale=Object.assign({},o.scale);delete o.scale.token;}return JSON.stringify(o,null,2);}
async function doExport(){
  const json=exportJson(),name='life-dashboard-backup-'+T()+'.json';
  const done=()=>{state.settings.lastExport=T();save();toast('Backup saved');render();};
  try{
    const touch=window.matchMedia('(pointer:coarse)').matches;
    if(touch&&navigator.canShare&&typeof File==='function'){
      const f=new File([json],name,{type:'application/json'});
      if(navigator.canShare({files:[f]})){await navigator.share({files:[f],title:name});done();return;}
    }
    const url=URL.createObjectURL(new Blob([json],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),4000);
    done();
  }catch(e){
    if(e&&e.name==='AbortError')return;
    ui.bk=json;ui.tab='more';render();toast('Copy the backup text instead');
  }
}
/* A backup is checked and repaired on a copy; nothing changes until you confirm the preview. */
function checkBackup(txt){
  let o;
  try{o=JSON.parse(txt);}catch(e){return null;}
  if(!o||typeof o!=='object'||Array.isArray(o)||!o.days||typeof o.days!=='object'||!o.settings||typeof o.settings!=='object')return null;
  const prev=state;
  try{state=o;migrate();}catch(e){o=null;}
  state=prev;applyCustom();
  return o;
}
const counts=s=>{const n=o=>o&&typeof o==='object'?Object.keys(o).length:0;return{s:(s.sessions||[]).length,d:n(s.days),w:n(s.weights)};};
const countTxt=c=>c.s+' session'+(c.s===1?'':'s')+', '+c.d+' day'+(c.d===1?'':'s')+', '+c.w+' weight'+(c.w===1?'':'s');
function importState(txt){
  const o=checkBackup(txt);
  if(!o){toast('That is not a valid backup. Nothing was changed.');return;}
  ui.impPrev=o;ui.armed=null;render();toast('Check the preview, then tap Restore');
}
/* keep the current data as a spare copy (Settings → Backup) before it is replaced; false = it did not fit */
function spareNow(why){return !window.LDSync||!window.LDSync.keepSpare||window.LDSync.keepSpare(JSON.parse(JSON.stringify(state)),why);}
function replaceAll(o,msg,keepKey){
  ui.undo=JSON.parse(JSON.stringify(state));
  if(keepKey&&state.scale&&state.scale.token&&!(o.scale&&o.scale.token))o.scale=state.scale; // backups have no scale key
  // a restore is a deliberate replacement: the mark makes other devices take it over instead of merging their old data into it
  state=o;migrate();if(window.LDSync)window.LDSync.markImport(state);save();applyTheme();ui.armed=null;ui.impPrev=null;ui.bk='';render();
  toast(msg,{a:'undoReplace',l:'Undo'});
}
const everywhere=()=>window.LDSync&&window.LDSync.active()?'all your devices':'this device';
async function copyText(id){
  const ta=$('#'+id);if(!ta)return;
  try{await navigator.clipboard.writeText(ta.value);toast('Copied');}
  catch(e){ta.focus();ta.select();try{document.execCommand('copy');toast('Copied');}catch(e2){toast('Select the text and copy it');}}
}
/* Rest timer: starts by itself when you enter the reps of a set, beeps when the rest is over.
   Lives outside #view so re-rendering the page does not stop it. */
const rest={end:0,iv:null,ac:null,hide:null};
const restSec=ex=>LL.restSec(ex); /* one rule (js/lift.js), also for «1.5 min» */
function restEl(){let e=$('#rest');if(!e){e=document.createElement('div');e.id='rest';e.className='rtimer';e.setAttribute('role','timer');document.body.appendChild(e);
  const s=document.createElement('div');s.id='rest-sr';s.className='sr';s.setAttribute('role','status');document.body.appendChild(s);}return e;} /* «Rest over» is said by a status region (a timer is not read out) */
const restShown=on=>{try{document.body.classList.toggle('rt-on',!!on);}catch(x){}}; /* toasts move up above the bar */
/* the audio can be «suspended» or, on iOS after a call or the lock screen, «interrupted»: wake it whenever it is not running */
function audioWake(){try{const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;rest.ac=rest.ac||new AC();if(rest.ac.state!=='running'&&rest.ac.resume)rest.ac.resume().catch(()=>{});}catch(x){}}
function restStart(sec,next,endAt){
  rest.end=endAt||Date.now()+sec*1000;clearTimeout(rest.hide);rest.next=next||'';rest.over=false;
  audioWake();
  const e=restEl();
  e.innerHTML='<span class="rt"><span class="rl">Rest</span><b id="restT"></b>'+(next?'<small>'+esc(next)+'</small>':'')+'</span><button class="ib t" data-a="restAdd" data-d="-15" aria-label="15 seconds less">−15</button><button class="ib t" data-a="restAdd" data-d="30" aria-label="30 seconds more">+30</button><button class="ib" data-a="restStop" aria-label="Stop the timer">×</button>';
  e.className='rtimer show';restShown(true);
  clearInterval(rest.iv);rest.iv=setInterval(restTick,250);restTick();liveSave();wakeSync();
}
/* a short note in the same bar (superset: go straight on), hides by itself */
function restNote(txt){
  clearInterval(rest.iv);clearTimeout(rest.hide);rest.iv=null;rest.end=0;
  const e=restEl();e.className='rtimer show note';restShown(true);
  e.innerHTML='<span class="rt"><b>'+esc(txt)+'</b></span><button class="ib" data-a="restStop" aria-label="Close">×</button>';
  liveSave();rest.hide=setTimeout(()=>ACT.restStop(),6000);
}
/* when the rest is over the bar stays and counts on («Rest over +0:40») until OK or the next ✓; it beeps only when
   it is on time (back in the app minutes later: no late beep) */
function restTick(){
  const left=Math.ceil((rest.end-Date.now())/1000),el=$('#restT');
  if(left>0){if(el)el.textContent=fmtT(left);return;}
  if(!rest.over){
    rest.over=true;clearInterval(rest.iv);rest.iv=setInterval(restTick,1000);
    const e=restEl();e.className='rtimer show done';
    e.innerHTML='<span class="rt"><b>Rest over <span id="restO"></span></b>'+(rest.next?'<small>'+esc(rest.next)+'</small>':'')+'</span><button class="ib t" data-a="restStop">OK</button>';
    const sr=$('#rest-sr');if(sr)sr.textContent='Rest over'+(rest.next?'. '+rest.next:'');
    if(-left<30){beep();try{if(navigator.vibrate)navigator.vibrate([200,100,200]);}catch(x){}}
  }
  const o=$('#restO');if(o)o.textContent=-left>=5?'+'+fmtT(-left):'';
  if(-left>1800)ACT.restStop(); /* half an hour later: the workout is over, the bar goes */
}
/* ---------- a running workout survives a reload (iOS may end the app in the background): the rest timer, the values
   not ticked yet and the gym log as the open tab. Local to this device, not synced (nothing of it is data yet). */
const LIVE=KEY+'.live';
function liveSave(){
  try{const d=ui.draft&&Object.keys(ui.draft).length?ui.draft:null,r=rest.end>Date.now()-1800e3&&rest.iv?{end:rest.end,next:rest.next||''}:null;
    if(!d&&!r){localStorage.removeItem(LIVE);return;}
    localStorage.setItem(LIVE,JSON.stringify({day:T(),draft:d,rest:r}));}catch(x){}
}
/* after a reload: back to the gym log only for a workout whose last set (or start) is at most 90 min old */
function resumeWanted(run,now){const t=run&&(run.last||run.start);return run&&(!t||now-t<=90*60e3)?run:null;}
/* … and to the set that comes next (js/lift.js resumeAt) */
function resumeScroll(run){
  if(!run||ui.tab!=='train')return;
  const r=LL.resumeAt(shownList(run.type,run,T()).list,run),ex=r&&(shownList(run.type,run,T()).list.find(e=>e.id===r.id));
  if(ex)setTimeout(()=>scrollToSet(ex,run,'auto'),0);
}
function liveLoad(){
  let o=null;try{o=JSON.parse(localStorage.getItem(LIVE)||'null');}catch(x){}
  if(!o||o.day!==T())return;
  if(o.draft&&typeof o.draft==='object')ui.draft=Object.assign({},o.draft,ui.draft||{});
  if(o.rest&&o.rest.end>Date.now()-1800e3)restStart(0,o.rest.next,o.rest.end);
}
/* ---------- the screen stays on during a running workout (Screen Wake Lock), so the timer stays visible on the bench.
   Asked again when you come back to the app (the browser lets it go when the app is hidden), let go at Finish. */
const wake={s:null,busy:false};
function wakeWanted(){return document.visibilityState==='visible'&&!!(activeWorkout()||rest.iv||(window.LDBelt&&window.LDBelt.on()));} /* the treadmill mode too (js/belt.js) */
function wakeSync(){
  const want=wakeWanted(),wl=navigator.wakeLock;
  if(want&&!wake.s&&!wake.busy&&wl&&wl.request){
    wake.busy=true;
    wl.request('screen').then(s=>{wake.busy=false;
      if(!wakeWanted()){s.release().catch(()=>{});return;}
      wake.s=s;if(s.addEventListener)s.addEventListener('release',()=>{if(wake.s===s)wake.s=null;});}).catch(()=>{wake.busy=false;});
  }else if(!want&&wake.s){const s=wake.s;wake.s=null;s.release().catch(()=>{});}
}
function beep(){
  const ac=rest.ac;if(!ac)return;
  try{[0,.32].forEach(o=>{const os=ac.createOscillator(),g=ac.createGain(),t0=ac.currentTime+o;os.frequency.value=880;g.gain.setValueAtTime(.0001,t0);g.gain.exponentialRampToValueAtTime(.35,t0+.02);g.gain.exponentialRampToValueAtTime(.0001,t0+.22);os.connect(g);g.connect(ac.destination);os.start(t0);os.stop(t0+.25);});}catch(x){}
}
/* log an open set with what it shows (setsNow) and rir (0–3, or null for ✓ without RIR); then the rest timer with the
   next set's value, or the superset note */
function logSet(id,i,rir){
  const tm=ui.stm,ex=EXALL[id];if(!ex||!tm)return;
  /* a day ahead (e.g. after paging with › ): ask once, so sets do not land on tomorrow by mistake */
  if(ui.date>T()&&ui.armed!=='fut|'+id+'|'+i){arm('fut|'+id+'|'+i);toast(fmtD(ui.date)+' is still ahead. Tap again to log the set on that day.');return;}
  if(/^fut\|/.test(ui.armed||'')){ui.armed=null;clearTimeout(ui.at);}
  const sh=setsNow(tm,ex,ui.date)[i]||{},dr=draftOf(tm,id,i)||{};
  const z=ensureSession(ui.date,tm);z.sets[id]=z.sets[id]||[];
  const o={kg:ex.sec?null:(sh.kg!=null?sh.kg:null),reps:sh.reps!=null?sh.reps:(ex.r?ex.r[0]:8)};
  if(rir!=null)o.rir=rir;else if(dr.rir!=null)o.rir=dr.rir;
  z.sets[id][i]=o;if(ui.draft){delete ui.draft[dkey(tm,id,i)];liveSave();}
  /* the clock only counts on the day itself: a set added later to an old day gives it no duration */
  if(ui.date===T()){if(!z.start)z.start=Date.now();z.last=Date.now();}
  save();
  const list=shownList(tm,z,ui.date).list,k=list.findIndex(e=>e.id===id);
  /* what comes next: the next set of this exercise (or of the superset), else the next exercise */
  const left=e=>(z.sets[e.id]||[]).filter(x=>x&&x.reps!=null).length<e.s;
  const grp=k>=0&&list[k].g?list.filter(e=>e.g===list[k].g):[];
  /* «Next: Bench · 62.5 kg × 8»: what the next open set shows, the step after this set included */
  const val=e=>{const q=setsNow(tm,e,ui.date).find((x,j)=>j<e.s&&x.src!=='logged');if(!q||q.reps==null)return '';
    return ' · '+(e.sec?q.reps+' s':q.kg!=null?(e.bw?'+':'')+q.kg+' kg × '+q.reps:q.reps+' reps');};
  let nx;
  if(k<0||LL.restAfter(list,k,left)){
    nx=grp.length?(grp.find(left)||list.slice(k+1).find(e=>!e.g||e.g!==list[k].g)):left(ex)?ex:list.slice(k+1).find(left);
    restStart(restSec(ex),nx?'Next: '+LL.shortName(nx.n)+val(nx):'Last set done');
  }else{nx=list.slice(k+1).find(e=>e.g===list[k].g);restNote('Superset · now '+(nx?LL.shortName(nx.n):'the next exercise')+', no rest');}
  wakeSync();render();
  /* one hand: the next open set comes to the middle of the screen, above the rest bar */
  if(nx)scrollToSet(nx,z,calm()?'auto':'smooth');
}
/* the first open set of an exercise to the middle of the screen */
function scrollToSet(ex,z,how){
  const j=((z&&z.sets[ex.id])||[]).findIndex((x,q)=>q<ex.s&&!(x&&x.reps!=null)),n=j<0?((z&&z.sets[ex.id])||[]).length:j,row=document.getElementById('set-'+ex.id+'-'+n);
  if(row&&row.scrollIntoView&&n<ex.s)try{row.scrollIntoView({block:'center',behavior:how||'auto'});}catch(x){}
}
const ACT={
 restAdd:t=>{if(!rest.iv||rest.over)return;audioWake();rest.end=Math.max(Date.now()+1000,rest.end+(+t.dataset.d)*1000);restTick();liveSave();},
 restStop:()=>{clearInterval(rest.iv);clearTimeout(rest.hide);rest.iv=null;rest.end=0;rest.over=false;restEl().className='rtimer';restShown(false);liveSave();wakeSync();},
 /* gym log: + / − on a value (2.5 kg, 1 rep), kept as a draft until ✓ */
 stp:t=>{
   const id=t.dataset.ex,i=+t.dataset.i,f=t.dataset.f,tm=ui.stm,ex=EXALL[id];if(!ex||!tm)return;
   const sess=state.sessions.find(q=>q.date===ui.date&&q.type===tm),v=(sess&&sess.sets[id]&&sess.sets[id][i])||{};
   const logged=v.reps!=null,base=logged?v[f]:(setsNow(tm,ex,ui.date)[i]||{})[f],nv=LL.stepVal(base,+t.dataset.d);
   if(logged){ensureSession(ui.date,tm).sets[id][i][f]=nv;queueSave();updPR(id);}else draftSet(tm,id,i,f,nv);
   render();
 },
 rir:t=>{
   const id=t.dataset.ex,i=+t.dataset.i,n=+t.dataset.v,tm=ui.stm;if(!tm)return;
   const sess=state.sessions.find(q=>q.date===ui.date&&q.type===tm),v=sess&&sess.sets[id]&&sess.sets[id][i];
   if(v&&v.reps!=null){if(v.rir===n)delete v.rir;else v.rir=n;queueSave();render();return;}
   logSet(id,i,n); /* an open set: «n left» logs it with its RIR and starts the rest, like ✓ */
 },
 /* ✓ logs the set (what is shown: your edits, else the suggestion) and starts the rest timer; in a superset only after
    the group's last exercise. A second tap takes it back. */
 setOk:t=>{
   const id=t.dataset.ex,i=+t.dataset.i,tm=ui.stm;if(!EXALL[id]||!tm)return;
   const z=state.sessions.find(q=>q.date===ui.date&&q.type===tm),v=z&&z.sets[id]&&z.sets[id][i];
   /* a second tap takes the set back: its values stay as a draft (one ✓ logs them again), Undo in the toast */
   if(v&&v.reps!=null){
     ui.unset={d:ui.date,tm:tm,id:id,i:i,v:JSON.parse(JSON.stringify(v))};
     draftSet(tm,id,i,'kg',v.kg);draftSet(tm,id,i,'reps',v.reps);if(v.rir!=null)draftSet(tm,id,i,'rir',v.rir);
     v.reps=null;delete v.rir;save();wakeSync();render();
     toast('Set '+(i+1)+' taken back',{a:'setRedo',l:'Undo'});return;}
   logSet(id,i,null);
 },
 /* «Keep 60 kg» next to a step after the last set: the value without the step, as your own (nothing changes it) */
 liveKeep:t=>{const tm=ui.stm,v=pnum(t.dataset.v);if(!tm||v==null||!EXALL[t.dataset.ex])return;draftSet(tm,t.dataset.ex,+t.dataset.i,'kg',v);render();},
 /* «Use» next to the advice: its weight (seconds) into the sets still open, as drafts like + / −; logged sets stay */
 advUse:t=>{
   const id=t.dataset.ex,tm=ui.stm;if(!tm||!EXALL[id])return;
   const sess=state.sessions.find(q=>q.date===ui.date&&q.type===tm),ML=shownList(tm,sess,ui.date);
   const ex=ML.list.concat(ML.rest).find(e=>e.id===id)||EXALL[id],a=adviceFor(ex,tm,ui.date,dayCtx(tm,ui.date));if(!a)return;
   let n=0;
   for(let i=0;i<ex.s;i++){const v=sess&&sess.sets[id]&&sess.sets[id][i];if(v&&v.reps!=null)continue;
     draftSet(tm,id,i,a.field,a.v);if(a.reps!=null)draftSet(tm,id,i,'reps',a.reps);n++;}
   render();
   toast(n?(a.field==='kg'?(ex.bw?'+'+a.v+' kg':a.v+' kg'):a.v+' s')+' in '+n+' open set'+(n>1?'s':''):'All sets are logged');
 },
 /* Undo of «taken back»: the set as it was, unless it was logged again meanwhile */
 setRedo:()=>{
   const u=ui.unset;ui.unset=null;if(!u)return;
   const z=state.sessions.find(q=>q.date===u.d&&q.type===u.tm),a=z&&z.sets[u.id];if(!a||(a[u.i]&&a[u.i].reps!=null))return;
   a[u.i]=u.v;if(ui.draft){delete ui.draft[u.d+'|'+u.tm+'|'+u.id+'|'+u.i];liveSave();}
   save();wakeSync();render();toast('Set '+(u.i+1)+' is logged again');
 },
 swapOpen:t=>{ui.swapFor=ui.swapFor===t.dataset.ex?null:t.dataset.ex;render();},
 swapPick:t=>{
   const z=ensureSession(ui.date,ui.stm),o=t.dataset.orig;z.swap=z.swap||{};
   if(t.dataset.to)z.swap[o]=t.dataset.to;else delete z.swap[o];
   ui.swapFor=null;save();render();toast(t.dataset.to?'Swapped for today':'Back to the plan');
 },
 finish:()=>{
   const z=state.sessions.find(q=>q.date===ui.date&&q.type===ui.stm);
   if(!z||!sessHasData(z)){toast('Log at least one set first');return;}
   if(LL.finishCheck(z,shownList(ui.stm,z,ui.date).list).ask&&!arm('finish'))return; /* few sets logged: the button asks once */
   /* the workout ends with the last ✓, not with the tap: Finish an hour later, or a second time, keeps the duration;
      a set added after Finish moves the end to that set */
   ui.armed=null;
   const endAt=z.last&&z.start&&z.last>z.start?z.last:null;
   if(!z.end||(endAt&&endAt>z.end)){
     z.end=endAt||z.end||Date.now();
     if(z.start&&(endAt||(ui.date===T()&&z.min==null)))z.min=Math.max(1,Math.round((z.end-z.start)/60000));
   }
   ACT.restStop(); /* the timer must not cover the summary */
   ui.sum=ui.date+'|'+ui.stm;save();render();window.scrollTo(0,0);
 },
 sumDone:()=>{ui.sum=null;ui.tab='today';ui.date=T();ui.armed=null;render(false);window.scrollTo(0,0);},
 sumBack:()=>{ui.sum=null;render();},
 nav:t=>{
   const n=NAV_PHONE.find(x=>x.id===t.dataset.id);if(!n)return;
   ui.tab=n.tab;ui.osD=null;if(n.tab==='cal')ui.osw=null; /* the plan opens on this week */
   if(n.tab==='train'){ /* a running workout stays open until Finish */
     const run=activeWorkout(),p=planFor(T());ui.date=T();
     ui.tmode=run&&!(p.k==='s'&&p.tm===run.type)?run.type:'day';
     ui.slot=t.dataset.slot?{d:T(),k:t.dataset.slot}:null; /* «Open» in the Now block opens that session (morning or evening) */
   }
   ui.armed=null;render(false);window.scrollTo(0,0);
 },
 dprev:()=>{ui.date=add(ui.date,-1);render();},
 dnext:()=>{ui.date=add(ui.date,1);render();},
 logAnyway:t=>{ui.logAnyway=t.dataset.k;render(false);},
 slotSel:t=>{ui.slot={d:ui.date,k:t.dataset.k};ui.armed=null;ui.swapFor=null;render(false);},
 tmode:t=>{ui.tmode=t.dataset.m;ui.armed=null;ui.swapFor=null;ui.sum=null;render(false);window.scrollTo(0,0);},
 addCardio:()=>{
   /* minutes are needed (1–1440), feel is 1–10, other numbers must be numbers: nothing half-empty is saved */
   const bad=cardioCheck({m:$('#cd-m').value,d:$('#cd-d').value,w:$('#cd-w').value,h:$('#cd-h').value,f:$('#cd-f').value});
   if(bad){const e=$('#cd-err');if(e)e.textContent=bad;toast(bad);return;}
   const z={id:'s'+Date.now(),date:ui.date,type:'cardio',kind:$('#cd-k').value,min:pnum($('#cd-m').value),dist:pnum($('#cd-d').value),w:pnum($('#cd-w').value),hr:pnum($('#cd-h').value),feel:pnum($('#cd-f').value),note:$('#cd-n').value.trim()};
   state.sessions.push(z);save();render();toast('Cardio saved');
 },
 delSess:t=>{if(!arm('sess'+t.dataset.id))return;const z=state.sessions.find(x=>x.id===t.dataset.id);if(z&&z.gid)[z.gid].concat(z.gids||[]).forEach(g=>{state.gdel[String(g)]=true;}); /* every source of the workout */tombstone(t.dataset.id);state.sessions=state.sessions.filter(x=>x.id!==t.dataset.id);save();wakeSync();render();},
 clCopy:()=>clClip(claudeExport(),'Copied – paste it into your Claude chat'),
 clInstr:()=>clClip(CLAUDE_INSTR,'Instructions copied'),
 clCheck:()=>{const v=($('#cl-imp')||{}).value||'';ui.clText=v;const r=clParse(v);if(r.err){ui.clErr=r.err;ui.clPrev=null;}else{ui.clErr='';ui.clPrev=r;}render();},
 clCancel:()=>{ui.clPrev=null;ui.clErr='';render();},
 clApply:()=>{if(!ui.clPrev)return;clApply(ui.clPrev);ui.clPrev=null;ui.clText='';save();render();toast('Plan updated from Claude');},
 clReset:()=>{if(!arm('clReset'))return;const c=state.custom||{};state.custom={log:[{date:T(),summary:'Back to the built-in plan'}].concat(c.log||[]).slice(0,8)};state.planPrev=state.plan;state.plan=LP.defaultPlan();delete state.plan.auto;state.plan.templates=JSON.parse(JSON.stringify((state.planPrev&&state.planPrev.templates)||{}));Object.keys(state.plan.templates).forEach(k=>{const s0=((state.planPrev||{}).sessions||{})[k];if(s0)state.plan.sessions[k]=JSON.parse(JSON.stringify(s0));});applyCustom();save();render();toast('Built-in plan restored');},
 doUpdate:()=>{const f=ui.upd;ui.upd=null;ui.updOk=true;flush();if(f)f();}, /* tapped by hand: the reload goes through */
 copy:t=>copyText(t.dataset.target),
 bopen:t=>{ui.bopen=ui.bopen===t.dataset.id?null:t.dataset.id;render();},
 addBench:t=>{
   const id=t.dataset.id,b=BMD[id],d=$('#bd-'+id).value||T(),raw=$('#bv-'+id).value;
   const v=b.time?parseT(raw):pnum(raw);
   if(v==null){toast(b.time?'Enter the time as m:ss':'Enter a number');return;}
   const es=state.bench[id]||(state.bench[id]=[]);
   const ex=es.find(x=>x.date===d);if(ex)ex.v=v;else es.push({date:d,v:v});
   es.sort((a,c)=>a.date<c.date?-1:1);save();render();toast('Saved');
 },
 delBench:t=>{const id=t.dataset.id,i=+t.dataset.i;if(!arm('b'+id+i))return;state.bench[id].splice(i,1);save();render();},
 export:()=>{doExport();},
 showBackup:()=>{ui.bk=ui.bk?'':exportJson();render();},
 importText:()=>{const v=($('#imp')||{}).value||'';if(!v.trim()){toast('Paste the backup text first');return;}importState(v);},
 reset:()=>{
   if(!arm('reset'))return;
   if(!spareNow('Your data before “Reset all data”')){toast('Storage is full, so no spare copy could be kept. Nothing was erased. Export a backup first.');return;}
   /* the built-in plan as a chosen plan: with «auto» the first logged session would turn it into the migrated old plan (50 agents #30) */
   const o=defaults();o.plan=LP.defaultPlan();delete o.plan.auto;
   replaceAll(o,'All data erased · a spare copy is in Settings → Backup');
 },
 impApply:()=>{
   const o=ui.impPrev;if(!o)return;
   if(!spareNow('Your data before restoring a backup')){toast('Storage is full, so no spare copy could be kept. Nothing was restored. Export a backup first.');return;}
   replaceAll(o,'Backup restored · a spare copy of the old data is in Settings → Backup',true);
 },
 wList:()=>{ui.wList=!ui.wList;render();},
 /* a deleted weigh-in stays deleted: the scale or Garmin do not fill that day in again */
 wDel:t=>{const d=t.dataset.date;if(!arm('w'+d))return;delete state.weights[d];state.gsrc=state.gsrc||{};state.gsrc['weights|'+d]='del';save();render();toast('Weigh-in deleted');},
 impCancel:()=>{ui.impPrev=null;render();toast('Nothing was changed');},
 /* Undo of a restore or reset: the data from just before (also sent to the other devices as a whole again) */
 undoReplace:()=>{
   const u=ui.undo;if(!u)return;ui.undo=null;
   state=u;migrate();if(window.LDSync)window.LDSync.markImport(state);save();applyTheme();render();toast('Undone: your data is back');
 }
};
const CHG={
 /* the step of an exercise (what the gym can load): kept per exercise, the template is not changed */
 liftStep:t=>{
   const id=t.dataset.ex,v=pnum(t.value);if(!EXALL[id]||v==null||!(v>0&&v<=50))return;
   state.liftStep=state.liftStep&&typeof state.liftStep==='object'?state.liftStep:{};state.liftStep[id]=v;save();render();
 },
 planSel:t=>{const s=ui.date;if(window.LDOS&&window.LDOS.planPick){window.LDOS.planPick(s,t.value||null);return;}setPath('days|'+s+'|plan',t.value||null);save();render();},
 testin:t=>{
   const id=t.dataset.id,s=t.dataset.date,b=BMD[id],raw=t.value.trim();
   const es=state.bench[id]||(state.bench[id]=[]);
   const i=es.findIndex(x=>x.date===s);
   if(raw===''){if(i>=0)es.splice(i,1);}
   else{const v=b.time?parseT(raw):pnum(raw);if(v==null)return;if(i>=0)es[i].v=v;else es.push({date:s,v:v});es.sort((a,c)=>a.date<c.date?-1:1);}
   queueSave();
 },
 wSet:t=>{
   const d=t.dataset.date,raw=String(t.value).trim(),v=pnum(raw),old=state.weights[d];
   if(raw===''){if(old!=null){t.value=old;toast('To delete a weigh-in, use × in the list “Change or delete a weigh-in”.');}return;}
   if(v==null||v<30||v>250){t.value=old!=null?old:'';toast('Enter your weight in kg (30–250), for example 75.4. Not saved.');return;}
   state.weights[d]=r1(v);byHand('weights|'+d);save();render();toast('Weight saved: '+r1(v)+' kg');
 },
 importFile:t=>{
   const f=t.files&&t.files[0];if(!f)return;
   const r=new FileReader();r.onload=()=>importState(String(r.result));r.onerror=()=>toast('Could not read that file');r.readAsText(f);
 }
};
/* leaving a value field of a logged set: empty reps = the set is not logged any more (the ✓ goes off, said in a toast);
   empty kg = no weight; anything else was saved while typing */
/* «Say it once» while typing: the open sets after set i get their new weight in place. No redraw, so the tap on ✓
   right after typing is never lost; the «carried from» line follows with the next redraw. */
function carryShow(tm,id,i){
  const ex=EXALL[id];if(!ex||!document.querySelectorAll)return;
  const now=setsNow(tm,ex,ui.date);
  Array.prototype.forEach.call(document.querySelectorAll('input.sin[data-f="kg"]'),el=>{
    const j=+el.dataset.i,o=now[j];
    if(el.dataset.ex!==id||j<=i||!o||o.src==='logged'||o.src==='own'||document.activeElement===el)return;
    el.value=o.kg!=null?String(o.kg):'';});
}
function setLeave(t){
  const ex=t.dataset.ex,i=+t.dataset.i,f=t.dataset.f,tm=ui.stm,sess=state.sessions.find(q=>q.date===ui.date&&q.type===tm);
  const v=sess&&sess.sets[ex]&&sess.sets[ex][i];
  if(!v||v.reps==null||pnum(t.value)!=null)return;
  if(f==='reps'){
    draftSet(tm,ex,i,'kg',v.kg);if(v.rir!=null)draftSet(tm,ex,i,'rir',v.rir);
    v.reps=null;delete v.rir;save();render();toast('Set '+(i+1)+' is not logged any more. Enter the reps and tap ✓ to log it again.');
  }else{v.kg=null;save();render();}
}
function after(p){
  if(p.indexOf('weights|')===0){const c=$('#wchart');if(c)c.innerHTML=wChartInner();}
  if(p.indexOf('targets|')===0){const id=p.split('|')[1],el=$('#wu-'+id);if(el&&EXALL[id])el.textContent=warmInner(EXALL[id]);}
}
document.addEventListener('click',e=>{
  const t=e.target.closest('[data-a]');
  if(!t||t.disabled)return;
  if(t.hasAttribute('data-self')&&e.target!==t)return;
  const f=ACT[t.dataset.a];if(f)f(t,e);
});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.dataset&&t.dataset.bind){
    const p=t.dataset.bind;let v=t.value;
    if(t.dataset.t==='n')v=pnum(v);
    if(/^settings\|wr(Min|Max)$/.test(p)){const hn=document.getElementById('wr-hint');if(hn)hn.textContent=t.value.trim()!==''&&v==null?'Not a number. Enter kg per month, for example 0.8 or -0.5. It is not saved.':'';}
    byHand(p); // typed by hand: Garmin no longer overwrites it
    if(p.indexOf('weights|')===0&&v==null){delete state.weights[p.split('|')[1]];}
    else setPath(p,v);
    queueSave();after(p);
  }else if(t.classList&&t.classList.contains('sin')){
    const ex=t.dataset.ex,i=+t.dataset.i,f=t.dataset.f,tm=ui.stm,sess=state.sessions.find(q=>q.date===ui.date&&q.type===tm);
    const logged=sess&&sess.sets[ex]&&sess.sets[ex][i]&&sess.sets[ex][i].reps!=null;
    if(!logged){draftSet(tm,ex,i,f,pnum(t.value));t.classList.remove('sug');if(f==='kg')carryShow(tm,ex,i);return;} // not logged yet: a draft until ✓
    // a logged set: a new number overwrites it; an empty field changes nothing while you type (it clears the value
    // only when you leave the field, see 'change'), so a correction never unlogs the set by accident
    const v=pnum(t.value);if(v==null)return;
    const z=ensureSession(ui.date,tm);
    z.sets[ex][i][f]=v;
    queueSave();updPR(ex);if(f==='kg')carryShow(tm,ex,i);
  }else if(t.dataset&&t.dataset.sn){
    ensureSession(ui.date,ui.stm).note=t.value;queueSave();
  }else if(t.dataset&&t.dataset.xn){
    const z=ensureSession(ui.date,ui.stm);z.xn=z.xn||{};z.xn[t.dataset.xn]=t.value;queueSave();
  }else if(t.dataset&&t.dataset.chg==='testin'){CHG.testin(t);}
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.dataset&&t.dataset.chg&&CHG[t.dataset.chg])CHG[t.dataset.chg](t);
  else if(t.classList&&t.classList.contains('sin'))setLeave(t);
  // a value typed into "To do now" or the day's plan: redraw once you leave the field, so the item moves to "done"
});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='hidden'){saveIfChanged();liveSave();}
  else{wakeSync();if(rest.iv)audioWake();const n=T();if(n!==ui.boxToday){if(ui.date===ui.boxToday)ui.date=n;ui.boxToday=n;if(!ui.osSheet)render();}else if((ui.tab==='today'||ui.tab==='prog')&&!ui.osSheet)safeRender();} /* an open sheet keeps what you entered */
});
/* Another window of the app (browser tab + installed app) saved: take its state over, so this window never writes
   an old state back. If this window has unsaved changes, saving now merges both (saveLocal). */
window.addEventListener('storage',e=>{if(e.key===KEY&&e.newValue!=null)fromOtherWindow(e.newValue);});
function fromOtherWindow(raw){
  if(raw===lastRaw)return;
  if(qt||JSON.stringify(state)!==lastRaw){save();safeRender();return;}
  let o=null;try{o=JSON.parse(raw);}catch(x){}
  if(!o||typeof o!=='object'||Array.isArray(o))return;
  state=o;lastRaw=raw;migrate();
  hooks.reload.forEach(f=>{try{f();}catch(x){}});
  applyTheme();if(!ui.osSheet)safeRender();
}
/* sync.js calls this before it decides anything: in case the storage event of the other window got lost */
function catchUp(){let cur=null;try{cur=localStorage.getItem(KEY);}catch(e){}if(cur!=null)fromOtherWindow(cur);}
// While the app stays open: once a minute check whether something new became due (or the day changed).
setInterval(()=>{
  if(document.visibilityState!=='visible')return;
  if(ui.tab==='train')updBudget();
  const n=T();
  if(n!==ui.boxToday){if(ui.date===ui.boxToday)ui.date=n;ui.boxToday=n;if(!ui.osSheet)safeRender();return;}
},60000);
window.addEventListener('pagehide',()=>saveIfChanged());
document.addEventListener('keydown',e=>{
  // Desktop: arrow keys move between days (Today/Train) or weeks (Plan), like the swipe on the phone
  if((e.key!=='ArrowLeft'&&e.key!=='ArrowRight')||e.altKey||e.ctrlKey||e.metaKey||navLocked())return;
  const tg=e.target;if(tg&&tg.closest&&tg.closest('input,textarea,select,[contenteditable],.os-chart'))return; /* a chart uses the arrows for its points */
  const fw=e.key==='ArrowRight';
  if(ui.tab==='train'){e.preventDefault();ACT[fw?'dnext':'dprev']();}
  else if(ui.tab==='cal'&&window.LDOS){e.preventDefault();ACT[fw?'osWeekNext':'osWeekPrev']();}
});

let tx=null,ty=null;
let wasPhone=isPhone();
window.addEventListener('resize',()=>{if(isPhone()!==wasPhone){wasPhone=isPhone();render();}});
document.addEventListener('touchstart',e=>{const q=e.touches[0];tx=q.clientX;ty=q.clientY;},{passive:true});
document.addEventListener('touchend',e=>{
  if(tx==null||ui.tab!=='train'||navLocked()){tx=null;return;}
  const q=e.changedTouches[0],dx=q.clientX-tx,dy=q.clientY-ty;tx=null;
  if(Math.abs(dx)<70||Math.abs(dy)>45)return;
  if(e.target&&e.target.closest&&e.target.closest('input,textarea,select,.seg'))return;
  if(!swipeOk())return;
  ACT[dx<0?'dnext':'dprev']();
},{passive:true});
/* In the gym log a sideways swipe never changes the day (sets would land on another day); ‹ › still do */
function swipeOk(){const v=$('#view');return !(v&&/class="setb/.test(v.innerHTML||''));}
/* arrows and swipes never change the day or week behind an open sheet or a detail page (its input would be lost or the page
   behind would change unseen) */
function navLocked(){return !!(ui.osSheet||ui.osD);}
/* ================= bridge for sync.js and garmin.js ================= */
/* something typed or open that a reload would lose (an update then waits for "Reload now"): a running workout,
   sets not ticked yet, an open sheet or preview, a save still waiting, or a field whose text differs from what was drawn */
function unsaved(){
  if(qt||activeWorkout()||ui.osSheet||ui.clPrev||ui.impPrev||(ui.draft&&Object.keys(ui.draft).length)||(window.LDBelt&&window.LDBelt.view()))return true; /* the treadmill screen is open */
  const f=document.querySelectorAll('#view input, #view textarea');
  for(let i=0;i<f.length;i++){const e=f[i];if(/^(file|hidden|checkbox|radio|button)$/.test(e.type||''))continue;if(e.value!==e.defaultValue)return true;}
  return false;
}
function safeRender(){
  const a=document.activeElement;
  if(a&&a.closest&&a.closest('#view,#modalroot')&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)){
    a.addEventListener('blur',()=>setTimeout(render,0),{once:true});return;
  }
  render();
}
window.LD={
  KEY:KEY,KINDS:KINDS,BMD:BMD,
  get state(){return state;},
  setState(o){state=o;migrate();saveLocal();applyTheme();ui.armed=null;safeRender();},
  save:save,saveLocal:saveLocal,queueSave:queueSave,flush:flush,catchUp:catchUp,byHand:byHand,hooks:hooks,ACT:ACT,ui:ui,loaded:loaded,
  render:render,safeRender:safeRender,toast:toast,arm:arm,safeRender:safeRender,e1Good:e1Good,
  esc:esc,T:T,add:add,diff:diff,fmtS:fmtS,fmtD:fmtD,r1:r1,monday:monday,CHG:CHG,
  planFor:planFor,planAuto:planAuto,weekDays:weekDays,get PT(){return PT;},e1Entries:e1Entries,planName:p=>planName(p),get EXALL(){return EXALL;},get BM(){return BM;},fmtT:fmtT,isPhone:isPhone,sessHasData:sessHasData,painOn:painOn,activeWorkout:activeWorkout,liveList:liveList,claudeExport:claudeExport,restLeft:()=>rest.iv?Math.max(0,Math.ceil((rest.end-Date.now())/1000)):0,setsTxt:setsTxt,get EX(){return EX;},get TNAME(){return TNAME;},
  unsaved:unsaved,navLocked:navLocked,liveLoad:liveLoad,setsNow:setsNow,resumeWanted:resumeWanted,
  beep:beep,audioWake:audioWake,wakeSync:wakeSync, /* tone and screen on for the treadmill mode (js/belt.js) */
  chartWrap:chartWrap,cardioCheck:cardioCheck,focusKey:focusKey,
  updateReady(fn){ui.upd=fn;safeRender();}
};
try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});}catch(e){}
applyTheme();
/* a workout still running (the app was ended in the background): straight back to the gym log, timer and values as they were */
/* only while it is fresh: the last set at most 90 min ago, else the app opens on Today as usual */
const resumeRun=resumeWanted(activeWorkout(),Date.now());
if(resumeRun){ui.tab='train';const p=planFor(T());ui.tmode=p.k==='s'&&p.tm===resumeRun.type?'day':resumeRun.type;}
liveLoad();wakeSync();
render(false);
resumeScroll(resumeRun);
})();
