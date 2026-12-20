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

const PT={
 A:{t:'Strength A · squat + push',d:'06:00 kfit · about 60 min. Squat, bench, row, split squat, lateral raise, leg raise.',k:'s',tm:'A'},
 B:{t:'Strength B · pull + upper body',d:'06:00 kfit · about 60 min. Pull-ups, incline press, row, shoulder press, face pulls, arms.',k:'s',tm:'B'},
 C:{t:'Strength C · hips + full body',d:'06:00 kfit · about 60 min. RDL, leg press, dips, pulldown, calves, core.',k:'s',tm:'C'},
 FB:{t:'Football training',d:'19:00–20:20. Eat by 18:00, shower and snack after.',k:'c'},
 MATCH:{t:'Match day',d:'Play the match. Next day is rest or a very easy walk.',k:'c'},
 RIDE:{t:'Long easy ride (Zwift / road)',d:'90 min in November, building to 180 min by January. Zone 2. On match weekends: play the match instead.',k:'c'},
 RUN_E:{t:'Easy run',d:'40–60 min, Zone 2: you can speak in full sentences. Then 10 min mobility.',k:'c'},
 RUN_I:{t:'Run intervals',d:'15 min easy, 5 × 3 min hard / 2 min jog, 10 min cool-down. Below 0 °C do it indoors.',k:'c'},
 ZW_SS:{t:'Zwift sweet spot',d:'15 min warm-up, 3 × 10 min at 88–93 % FTP with 5 min easy between, 10 min cool-down.',k:'c'},
 DELOAD:{t:'Travel / deload',d:'Max. 2–3 short bodyweight sessions (25 min: push-ups, split squats, pull-ups if there is a bar). Walk a lot, keep protein and creatine.',k:'r'},
 REST:{t:'Rest day',d:'Walk, mobility, sleep.',k:'r'},
 PREP:{t:'Prep day',d:'Print the routines, order supplements, set phone limits, pack for Budapest.',k:'r'},
 TRIP:{t:'Budapest · enjoy it',d:'No training pressure. Walk a lot. On the last evening: unpack, wash, set the alarm for Saturday.',k:'r'}
};
Object.keys(PT).forEach(k=>{PT[k].id=k;});
const TEST={
 '2026-11-07':{t:'Easy ride · Zwift 60 min',d:'Zone 2. Roll out after Budapest.',k:'c'},
 '2026-11-08':{t:'Easy run · 30 min',d:'Zone 2. Gentle start.',k:'c'},
 '2026-11-09':{t:'Test day 1 · body + strength',d:'Fasted at home: weight, circumferences, 3 photos, Garmin values. 06:00 kfit: squat 5RM, bench 5RM, push-ups max. Stop a set at RPE 9, never grind.',k:'s',tests:['rhr','vo2','sq5','bp5','pushups']},
 '2026-11-10':{t:'Football + job interview',d:'Training 19:00 as normal. No test.',k:'c'},
 '2026-11-11':{t:'Test day 2 · pull + hinge',d:'06:00 kfit: pull-ups max, RDL 8RM, shoulder press 8RM, cable row 10RM, plank.',k:'s',tests:['pullups','rdl8','sp8','row10','plank']},
 '2026-11-12':{t:'Football (+ Python block)',d:'19:00–20:20. No test.',k:'c'},
 '2026-11-13':{t:'Test day 3 · athletics + FTP',d:'06:00: mobility check (table in the Training week doc) and standing jump. Evening: Zwift ramp test for your FTP.',k:'s',tests:['sj','ftp']},
 '2026-11-14':{t:'Match, or very easy 30 min',d:'If you play a match, move the 5 km test to Sat 21 Nov.',k:'c'},
 '2026-11-15':{t:'5 km test + check-in',d:'Morning: 5 km on time (flat, 15 min warm-up). 17:00: weekly check-in with all test results.',k:'c',tests:['k5']}
};
Object.keys(TEST).forEach(k=>{TEST[k].id='T'+k;});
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
 {id:'plank',n:'Plank',u:'sec'},
 {id:'sj',n:'Standing jump',u:'cm'},
 {id:'ftp',n:'Zwift FTP',u:'W'},
 {id:'k5',n:'5 km time',u:'m:ss',time:1,low:1},
 {id:'vo2',n:'VO₂max (Garmin)',u:''},
 {id:'rhr',n:'Resting heart rate',u:'bpm',low:1}
];
const BMD={};BM.forEach(b=>{BMD[b.id]=b;});
const KINDS=['Zwift ride','Road ride','Run','Football training','Match','Swim','Walk / hike','Other'];
const PLAN_OPTS=['A','B','C','FB','MATCH','RIDE','RUN_E','RUN_I','ZW_SS','REST'];
/* ---------- plan overrides (from your Claude project, see More → Claude) ----------
   The built-in plan above is the default. state.custom can replace or add session templates, strength exercises,
   the weekly rhythm (also in phases from a date on), fuel tips, the learning plan and a plan note.
   It lives in your private data (synced), not in this public code. Applied on load and after every sync. */
const DEF={PT:JSON.parse(JSON.stringify(PT)),EX:JSON.parse(JSON.stringify(EX)),TNAME:Object.assign({},TNAME),PLAN_OPTS:PLAN_OPTS.slice()};
const WEEK_FB=['A','FB','B','FB','C','RIDE','RUN_E'],WEEK_NOFB=['A','RUN_I','B','ZW_SS','C','RIDE','RUN_E'];
function applyCustom(){
  const c=(typeof state!=='undefined'&&state&&state.custom)||{};
  const cp=o=>JSON.parse(JSON.stringify(o));
  Object.keys(PT).forEach(k=>delete PT[k]);
  Object.keys(DEF.PT).forEach(k=>{PT[k]=cp(DEF.PT[k]);});
  Object.keys(c.sessions||{}).forEach(k=>{const v=c.sessions[k];if(v&&v.t)PT[k]=Object.assign({},PT[k]||{},cp(v),{id:k});});
  Object.keys(EX).forEach(k=>delete EX[k]);
  Object.keys(DEF.EX).forEach(k=>{EX[k]=cp(DEF.EX[k]);});
  Object.keys(c.exercises||{}).forEach(k=>{if(Array.isArray(c.exercises[k])&&c.exercises[k].length)EX[k]=cp(c.exercises[k]);});
  Object.keys(TNAME).forEach(k=>delete TNAME[k]);Object.assign(TNAME,DEF.TNAME);
  Object.keys(EX).forEach(k=>{
    if(!TNAME[k]||(c.sessions&&c.sessions[k]))TNAME[k]=(PT[k]&&PT[k].t&&PT[k].t.indexOf(' · ')>0?PT[k].t.split(' · ').slice(1).join(' · '):'')||TNAME[k]||'Strength '+k;
    if(PT[k]&&PT[k].k==='s'&&!PT[k].tm)PT[k].tm=k;
  });
  Object.keys(EXALL).forEach(k=>delete EXALL[k]);
  Object.keys(EX).forEach(k=>EX[k].forEach(e=>{EXALL[e.id]=e;}));
  PLAN_OPTS.length=0;DEF.PLAN_OPTS.concat(Object.keys(c.sessions||{})).forEach(k=>{if(PT[k]&&PLAN_OPTS.indexOf(k)<0&&['PREP','TRIP','DELOAD'].indexOf(k)<0)PLAN_OPTS.push(k);});
}
/* the weekly rhythm for day s: the latest phase that has started, else the custom week, else the built-in one */
function weekFor(s){
  const c=state.custom||{},fb=s<state.settings.footballEnd;
  let w=c.week?{week:c.week,weekAfterFootball:c.weekAfterFootball}:null;
  (c.phases||[]).filter(p=>p&&p.from&&p.from<=s).sort((a,b)=>a.from<b.from?-1:1).forEach(p=>{w=p;});
  const pick=w?(fb?w.week:(w.weekAfterFootball||w.week)):null;
  return Array.isArray(pick)&&pick.length===7?pick:(fb?WEEK_FB:WEEK_NOFB);
}
const ICONS={
 today:'<circle cx="10" cy="10" r="8"/><path d="M6 10.2l2.7 2.8L14 7.2"/>',
 cal:'<rect x="3" y="4" width="14" height="13" rx="2"/><path d="M3 8.5h14M7 2.5v3M13 2.5v3"/>',
 train:'<path d="M2.5 10h15M5 6v8M15 6v8M3 8v4M17 8v4"/>',
 prog:'<path d="M2 15l5-5 3 3 7.5-8.5"/>',
 gear:'<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v2M10 15.5v2M17.5 10h-2M4.5 10h-2M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4M15.3 15.3l-1.4-1.4M6.1 6.1L4.7 4.7"/>'
};

const RW_DEF=[['w1','What went well this week?'],['w2','What should change next week?']];
const RM_DEF=[['m1','What went well this month?'],['m2','What should change next month?']];
/* ================= state ================= */
let storageOK=true;
function defaults(){return{
 v:1,
 settings:{theme:'auto',footballEnd:'2026-12-07',startWeight:74,lastExport:null,schedOpen:true,revW:RW_DEF.map(x=>({id:x[0],q:x[1]})),revM:RM_DEF.map(x=>({id:x[0],q:x[1]})),work:{on:false,start:'08:00',end:'17:00'}},
 events:[],hiddenFixed:{},reviews:{},
 supp:[{id:'cr',n:'Creatine',unit:'g',stock:1000,use:5,date:'2026-11-07'},{id:'wh',n:'Whey and protein powders',unit:'g',stock:4048,use:40,date:'2026-11-07'},{id:'om',n:'Omega-3',unit:'capsules',stock:240,use:2,date:'2026-11-07'},{id:'mg',n:'Magnesium',unit:'capsules',stock:240,use:2,date:'2026-11-07'},{id:'d3',n:'Vitamin D3 + K2',unit:'drops',stock:null,use:null,date:'2026-11-07'}],
 days:{},weights:{},measures:[],
 bench:{vo2:[{date:'2026-10-31',v:57,note:'Garmin value, before the plan'}]},
 sessions:[],targets:{},weeks:{},
 learn:{days:{},projects:{}},
 /* Personal balances are not part of the public code: they come from your backup or the cloud sync. */
 money:{shown:false,snaps:[],calc:{net:null,life:400,tax:7,study:150},accounts:[
  {name:'Private account',bal:null,target:null},
  {name:'Savings · travel',bal:null,target:4000},
  {name:'Savings · emergency fund',bal:null,target:3000},
  {name:'Study start fund',bal:null,target:1500},
  {name:'ETF · equities',bal:null,target:null},
  {name:'ETF · bonds',bal:null,target:null}
 ]},
 countdowns:[],
 todos:[],
 goals:[],
 gsrc:{},gdel:{},
 tomb:{} // ids of deleted to-dos, appointments and sessions, so a sync merge does not bring them back
};}
function load(){
  try{localStorage.setItem(KEY+'.probe','1');localStorage.removeItem(KEY+'.probe');}catch(e){storageOK=false;return null;}
  try{const s=localStorage.getItem(KEY);if(s)return JSON.parse(s);}catch(e){}
  return null;
}
const hooks={save:[]};
function saveLocal(){try{localStorage.setItem(KEY,JSON.stringify(state));}catch(e){storageOK=false;}}
function save(){saveLocal();hooks.save.forEach(f=>{try{f();}catch(e){}});}
let state=load()||defaults();
function migrate(){
  const d=defaults();
  Object.keys(d).forEach(k=>{if(state[k]==null)state[k]=d[k];});
  ['settings','learn','money'].forEach(k=>{Object.keys(d[k]).forEach(kk=>{if(state[k][kk]==null)state[k][kk]=d[k][kk];});});
  freshStart();
  // done to-dos older than 30 days are removed for good (they are hidden after one day anyway)
  if(Array.isArray(state.todos))state.todos=state.todos.filter(x=>!x.done||x.done>=add(T(),-30));
  Object.keys(state.tomb||{}).forEach(k=>{if(state.tomb[k]<add(T(),-120))delete state.tomb[k];});
  applyCustom();
}
const tombstone=id=>{state.tomb=state.tomb||{};state.tomb[id]=T();};
/* One-time fresh start: everything entered before TRACK goes (checks, notes, sessions, tests, reviews, measurements),
   while values that Garmin or the scale filled in stay. Runs once per data set; the flag travels with the sync,
   so the other device does the same when it loads the old copy. Money, stock, appointments, goals and to-dos are kept. */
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
  Object.keys(state.reviews).forEach(k=>{const dt=k.slice(2);if(k[0]==='w'?dt<TRACK:dt<TRACK.slice(0,7))delete state.reviews[k];});
  state.settings.fresh=TRACK;
}
migrate();
let qt=null;
const queueSave=()=>{clearTimeout(qt);qt=setTimeout(save,250);};
const ui={tab:'today',date:T(),modal:null,tmode:'A',armed:null,at:null,bopen:null,boxToday:T()};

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
function planAuto(s){
  if(TEST[s])return TEST[s];
  if(s<'2026-11-01')return PT.PREP;
  if(s<START)return PT.TRIP;
  if(s>='2026-12-26'&&s<='2027-01-01')return PT.DELOAD;
  const fb=s<state.settings.footballEnd;
  return PT[weekFor(s)[dow(s)]]||PT[(fb?WEEK_FB:WEEK_NOFB)[dow(s)]];
}
function planFor(s){
  const o=(state.days[s]||{}).plan;
  return (o&&PT[o])?PT[o]:planAuto(s);
}
function sessHasData(z){
  if(z.type==='cardio')return true;
  return Object.keys(z.sets||{}).some(k=>(z.sets[k]||[]).some(x=>x&&x.reps!=null));
}
const weekDays=m=>[0,1,2,3,4,5,6].map(i=>add(m,i));
function wAvg(m){return avg(weekDays(m).map(s=>state.weights[s]).filter(v=>v!=null));}
function dayStat(m,f){return avg(weekDays(m).map(s=>((state.days[s]||{})[f])).filter(v=>v!=null));}
function lastSession(tm,before){
  return state.sessions.filter(z=>z.type===tm&&z.date<before&&sessHasData(z)).sort((a,b)=>a.date<b.date?1:-1)[0];
}
function hintFor(ex,last){
  if(!last)return null;
  const sets=(last.sets[ex.id]||[]).filter(x=>x&&x.reps!=null);
  if(!sets.length)return null;
  const hi=ex.r[1];
  const top=sets.length>=ex.s&&sets.every(x=>x.reps>=hi);
  if(top){
    if(ex.sec)return{up:true,text:'↑ add 5 s next time'};
    const inc=ex.low?5:2.5,kg=Math.max.apply(null,sets.map(x=>x.kg||0));
    return{up:true,text:'↑ +'+inc+' kg → '+r1(kg+inc)+(ex.bw?' kg added':' kg')};
  }
  return{up:false,text:'Hold the weight, aim for '+hi+(ex.sec?' s':' reps')+' in every set'};
}
function setsTxt(ex,sets){
  return (sets||[]).filter(x=>x&&x.reps!=null).map(x=>ex.sec?x.reps+'s':((x.kg!=null?x.kg:0)+'×'+x.reps)).join(', ');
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
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>t.classList.remove('show'),2200);}
function storageBanner(){return storageOK?'':'<section class="card warn"><b>Storage is blocked in this browser.</b><p class="muted">Your entries only live until you close the page. Use More → Export backup often, or open the dashboard in your normal browser.</p></section>';}

/* ================= TODAY ================= */
function testsHtml(p,s){
  return '<div class="tests">'+p.tests.map(id=>{
    const b=BMD[id],e=(state.bench[id]||[]).find(x=>x.date===s);
    const v=e?(b.time?fmtT(e.v):e.v):'';
    return '<label class="trow"><span>'+esc(b.n)+'<small>'+esc(b.u)+'</small></span><input class="in" inputmode="'+(b.time?'text':'decimal')+'" placeholder="'+(b.time?'m:ss':(b.u||'value'))+'" data-chg="testin" data-id="'+id+'" data-date="'+s+'" value="'+esc(v)+'"></label>';
  }).join('')+'</div>';
}
/* ---------- to-dos ----------
   state.todos: {id, t, due: 'YYYY-MM-DD' | null, time: 'HH:MM' | null, on: true = fixed date (an event, e.g. lunch at grandma's),
   otherwise a deadline ("by …"), month: true = only the month is known, done: 'YYYY-MM-DD' | null}.
   Sorted by urgency. Today shows what is overdue or due today, plus deadlines in the next 3 days.
   Done items stay visible for the rest of the day and the next, then they disappear. */
function buildCheckin(m){
  const days=weekDays(m),e=days[6],L=[];
  L.push('Check-in week '+isoWeek(m)+' ('+fmtS(m)+' – '+fmtS(e)+' '+pd(e).getFullYear()+')');
  const ss=state.sessions.filter(z=>z.type!=='cardio'&&days.indexOf(z.date)>=0&&sessHasData(z)).sort((a,b)=>a.date<b.date?-1:1);
  L.push('1. Strength:'+(ss.length?'':' none logged'));
  ss.forEach(z=>{
    const parts=(EX[z.type]||[]).map(ex=>{const t=setsTxt(ex,z.sets[ex.id]);return t?ex.n+' '+t:null;}).filter(Boolean);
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
  const sl=dayStat(m,'sleep'),en=dayStat(m,'energy');
  L.push('4. Sleep '+(sl!=null?'avg '+r1(sl)+' h':'–')+' · energy '+(en!=null?'avg '+r1(en)+'/10':'–'));
  L.push('/silas');
  return L.join('\n');
}

/* ================= TRAIN ================= */
function ensureSession(s,tm){
  let z=state.sessions.find(x=>x.date===s&&x.type===tm);
  if(!z){z={id:'s'+Date.now(),date:s,type:tm,sets:{},note:''};state.sessions.push(z);}
  return z;
}
function strengthHtml(tm,s){
  if(!EX[tm])return '<p class="muted">This session is not in the plan any more.</p>';
  const sess=state.sessions.find(z=>z.date===s&&z.type===tm),last=lastSession(tm,s);
  let h='<p class="os-intro"><b>'+esc(TNAME[tm])+'</b> · warm up 8 min, leave 1–2 reps in reserve on the main lifts.'+(last?' Last time: '+fmtS(last.date)+'.':' First time: start light.')+'</p>';
  EX[tm].forEach(ex=>{
    const cur=(sess&&sess.sets[ex.id])||[],hn=hintFor(ex,last),lt=last?setsTxt(ex,last.sets[ex.id]):'';
    h+='<div class="ex"><div class="exh"><span><b>'+esc(ex.n)+'</b><span id="pr-'+esc(ex.id)+'">'+prHtml(ex,s)+'</span></span><span class="muted sm">'+esc(ex.s+' × '+ex.r[0]+'–'+ex.r[1]+(ex.sec?' s':'')+' · rest '+ex.rest)+'</span></div>';
    const canFill=!ex.sec&&lt&&!cur.some(x=>x&&x.kg!=null);
    h+='<div class="exm"><span>'+(lt?'Last: '+esc(lt):'No previous session')+'</span>'+(ex.sec?'':'<label>Target <input class="in" inputmode="decimal" placeholder="kg" data-bind="targets|'+esc(ex.id)+'" data-t="n" value="'+esc(state.targets[ex.id]!=null?state.targets[ex.id]:'')+'"></label>')+'</div>';
    if(hn||canFill)h+='<div class="exm" style="margin-top:4px">'+(hn?'<span class="sm '+(hn.up?'hint':'hint hold')+'">'+esc(hn.text)+'</span>':'<span></span>')+(canFill?'<button class="ib t" data-a="useLast" data-ex="'+esc(ex.id)+'">Fill in weights</button>':'')+'</div>';
    h+=warmHtml(ex);
    const ls=(last&&last.sets[ex.id])||[];
    for(let i=0;i<ex.s;i++){
      const v=cur[i]||{},pv=ls[i]||{};
      h+='<div class="set"><span>'+(i+1)+'</span>';
      if(ex.sec)h+='<input class="in sin" style="grid-column:span 2" inputmode="numeric" placeholder="'+(pv.reps!=null?pv.reps+' s last time':'seconds')+'" data-ex="'+esc(ex.id)+'" data-i="'+i+'" data-f="reps" value="'+esc(v.reps!=null?v.reps:'')+'">';
      else h+='<input class="in sin" inputmode="decimal" placeholder="'+(pv.kg!=null?pv.kg+' kg':(ex.bw?'+kg':'kg'))+'" data-ex="'+esc(ex.id)+'" data-i="'+i+'" data-f="kg" value="'+esc(v.kg!=null?v.kg:'')+'"><input class="in sin" inputmode="numeric" placeholder="'+ex.r[0]+'–'+ex.r[1]+' reps" data-ex="'+esc(ex.id)+'" data-i="'+i+'" data-f="reps" value="'+esc(v.reps!=null?v.reps:'')+'">';
      h+='</div>';
    }
    h+='</div>';
  });
  h+='<section class="card"><div class="lab">Session note</div><input class="in" data-sn="1" placeholder="How did it feel?" value="'+esc(sess?sess.note:'')+'"></section>';
  return h;
}
function cardioHtml(s){
  let h='<section class="card"><div class="lab">Add cardio · '+fmtD(s)+'</div><div class="fgrid"><label>Type<select class="sel" id="cd-k">'+KINDS.map(k=>'<option>'+k+'</option>').join('')+'</select></label><label>Minutes<input class="in" id="cd-m" inputmode="numeric"></label><label>Distance (km)<input class="in" id="cd-d" inputmode="decimal"></label><label>Avg watts<input class="in" id="cd-w" inputmode="numeric"></label><label>Avg heart rate<input class="in" id="cd-h" inputmode="numeric"></label><label>Feel 1–10<input class="in" id="cd-f" inputmode="numeric"></label></div><input class="in full" id="cd-n" placeholder="Note (optional)"><div class="btns"><button class="btn" data-a="addCardio">Save</button></div></section>';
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
    else{const n=(EX[z.type]||[]).filter(ex=>setsTxt(ex,z.sets[ex.id])).length;txt='Strength '+z.type+' · '+n+' exercises';}
    return '<div class="hist"><span><b>'+fmtD(z.date)+'</b> · '+esc(txt)+'</span>'+armBtn('sess'+z.id,'delSess','data-id="'+esc(z.id)+'"')+'</div>';
  }).join('')+'</section>';
}
function vTrain(){
  const s=ui.date,p=planFor(s),O=window.LDOS;
  let m=ui.tmode||'day';
  let h=(O?O.trainTop(s):'')+storageBanner();
  h+='<div class="seg os-modes">'+['day'].concat(Object.keys(EX),['cardio','hist']).map(k=>'<button class="'+(m===k?'on':'')+'" data-a="tmode" data-m="'+k+'">'+(k==='day'?'Today\u2019s session':k==='cardio'?'Cardio':k==='hist'?'History':esc(TNAME[k]||k))+'</button>').join('')+'</div>';
  if(m==='day'){
    if(p.tests)h+='<section class="card"><div class="lab">Test results</div>'+testsHtml(p,s)+'</section>';
    if(p.k==='s'&&p.tm&&EX[p.tm])h+=strengthHtml(p.tm,s);else if(p.k==='c')h+=(O?O.cardioDay(s):cardioHtml(s));
    else h+='<p class="os-intro">Rest day. Sleep, walk, stretch.</p>';
  }
  else if(m==='cardio')h+=cardioHtml(s);else if(m==='hist')h+=histHtml();else h+=strengthHtml(m,s);
  return h+(O?O.trainBottom(s):'');
}
function planSel(s){
  const d=state.days[s]||{};
  return '<select class="sel os-sel" data-chg="planSel" aria-label="Change session"><option value="">Plan: auto</option>'+Object.keys(PT).filter(k=>k!=='PREP').map(k=>'<option value="'+k+'"'+(d.plan===k?' selected':'')+'>'+esc(PT[k].t)+'</option>').join('')+'</select>';
}

/* ================= BODY ================= */
function wChartInner(){
  const ks=Object.keys(state.weights).filter(k=>state.weights[k]!=null).sort();
  if(!ks.length)return '<p class="muted">Log your weight three times a week (Mon, Wed, Fri, fasted). The trend line appears here.'+(state.settings.startWeight?' Start: about '+state.settings.startWeight+' kg.':'')+'</p>';
  const vals=ks.map(k=>state.weights[k]);
  const av=ks.map(k=>{const lo=add(k,-6);return avg(ks.filter(x=>x>=lo&&x<=k).map(x=>state.weights[x]));});
  const span=Math.max(14,diff(ks[0],ks[ks.length-1]));
  const all=vals.concat(av);let mn=Math.min.apply(null,all)-.6,mx=Math.max.apply(null,all)+.6;
  if(mx-mn<2){const c=(mx+mn)/2;mn=c-1;mx=c+1;}
  const W=340,H=150,L=32,R=8,Tp=8,B=20;
  const X=k=>L+(diff(ks[0],k)/span)*(W-L-R),Y=v=>Tp+(1-(v-mn)/(mx-mn))*(H-Tp-B);
  let g='';
  [mn,(mn+mx)/2,mx].forEach(v=>{g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(v).toFixed(1)+'" y2="'+Y(v).toFixed(1)+'" stroke="var(--line)"/><text x="'+(L-4)+'" y="'+(Y(v)+3).toFixed(1)+'" text-anchor="end">'+r1(v)+'</text>';});
  const sw=state.settings.startWeight;
  if(sw&&sw>mn&&sw<mx)g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+Y(sw).toFixed(1)+'" y2="'+Y(sw).toFixed(1)+'" stroke="var(--muted)" stroke-dasharray="3 4"/>';
  const line=ks.map((k,i)=>(i?'L':'M')+X(k).toFixed(1)+' '+Y(av[i]).toFixed(1)).join(' ');
  g+='<path d="'+line+'" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';
  ks.forEach((k,i)=>{g+='<circle cx="'+X(k).toFixed(1)+'" cy="'+Y(vals[i]).toFixed(1)+'" r="2.6" fill="var(--accent)" fill-opacity=".35"/>';});
  g+='<text x="'+L+'" y="'+(H-5)+'">'+fmtS(ks[0])+'</text><text x="'+(W-R)+'" y="'+(H-5)+'" text-anchor="end">'+fmtS(ks[ks.length-1])+'</text>';
  let rows='';
  const mons={};ks.forEach(k=>{mons[monday(k)]=1;});
  const ms=Object.keys(mons).sort().slice(-6).reverse();
  ms.forEach(m=>{const a=wAvg(m),p=wAvg(add(m,-7));rows+='<div class="q"><span>Week '+isoWeek(m)+' · '+fmtS(m)+'</span><b>'+r1(a)+' kg'+(p!=null?' <span class="d '+(a-p>=0?'up':'dn')+'">'+(a-p>=0?'+':'')+r1(a-p)+'</span>':'')+'</b></div>';});
  return '<svg class="chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Weight trend">'+g+'</svg><p class="muted sm">Dots: single weigh-ins · line: 7-day average · dashed: start weight. Target for the build phase: +0.2 to +0.25 kg per week.</p><div style="margin-top:6px">'+rows+'</div>';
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
  return (O?O.prog():'')+storageBanner()+'<div class="os-two">'
    +sec('Tests',benchHtml()+'<button class="os-more" data-a="osAllTests">'+(ui.bAll?'Show only tests with results':'Show all tests')+'</button>')
    +sec('Weight',wInput()+wChartInner())+'</div>';
}
function wInput(){
  const t=T(),v=state.weights[t];
  return '<div class="os-wi"><span>Today, fasted</span><input class="in w" inputmode="decimal" data-bind="weights|'+t+'" data-num="1" value="'+(v!=null?v:'')+'" placeholder="kg" aria-label="Weight today in kg"></div>';
}
function vSettings(){
  return (window.LDOS?window.LDOS.hero('Settings','Sync, data and plan.','',['Garmin via intervals.icu','Plan from Claude'],''):'')+storageBanner()+'<div class="os-two os-set">'+setupHtml()+claudeHtml()+'</div>';
}


function setupHtml(){
  let h='';
  if(window.LDSync)h+=window.LDSync.html();
  if(window.LDGarmin)h+=window.LDGarmin.setupHtml()+window.LDGarmin.scaleHtml();
  h+='<section class="card"><div class="lab">Backup</div><p class="muted">Your data is saved on this device and works without signal'+(window.LDSync&&window.LDSync.active()?', and is synced to your account.':'. Turn on sync above to share it between iPhone and PC.')+' A backup file is still a good idea once a month.</p><div class="btns"><button class="btn" data-a="export">Export backup</button><button class="btn ghost" data-a="showBackup">Show backup text</button></div>';
  if(ui.bk)h+='<textarea id="bk" class="in full" readonly>'+esc(ui.bk)+'</textarea><div class="btns"><button class="btn ghost" data-a="copy" data-target="bk">Copy backup text</button></div>';
  h+='<div class="lab" style="margin-top:16px">Restore</div><p class="muted sm">Paste the backup text, or choose the backup file. This replaces what is on this device.</p><textarea id="imp" class="in" placeholder="Paste backup text here"></textarea><div class="btns"><button class="btn ghost" data-a="importText">Restore from text</button><input type="file" id="impf" accept=".json,application/json" data-chg="importFile" style="max-width:100%"></div>';
  h+='<div class="btns" style="margin-top:16px"><button class="btn warn" data-a="reset">'+(ui.armed==='reset'?'Tap again to erase everything':'Reset all data')+'</button></div></section>';
  return h;
}

const PNAME={A:'Strength A',B:'Strength B',C:'Strength C',FB:'Football',MATCH:'Match day',RIDE:'Long ride',RUN_E:'Easy run',RUN_I:'Run intervals',ZW_SS:'Zwift session',DELOAD:'Travel week',REST:'Rest day',PREP:'Prep day',TRIP:'Budapest','T2026-11-07':'Easy ride','T2026-11-08':'Easy run','T2026-11-09':'Test day 1','T2026-11-10':'Football','T2026-11-11':'Test day 2','T2026-11-12':'Football','T2026-11-13':'Test day 3','T2026-11-14':'Match or rest','T2026-11-15':'5 km test'};
const planName=p=>PNAME[p.id]||p.t;

/* strength: e1RM, PR, warm-ups, curves */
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
  const es=e1Entries(ex.id),cur=es.find(e=>e.date===s),prev=es.filter(e=>e.date<s).reduce((a,e)=>Math.max(a,e.v),0);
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
  "week": ["A", "RUN_I", "B", "ZW_SS", "C", "RIDE", "RUN_E"],
  "phases": [{"from": "2027-01-04", "week": ["A", "RUN_I", "B", "ZW_SS", "C", "RIDE", "RUN_E"]}],
  "days": {"2027-01-06": "FTP"},
  "normal": {"rhr": [42, 44], "hrv": [84, 97]},
  "runHint": "Kurzer Hinweis für Lauftage bei Kälte",
  "goal": {"t": "5 km under 21:00", "date": "2027-01-27", "b": "k5"},
  "focus": {"2026-12-21": "Short text: what this week is about"}
}
\`\`\`

Regeln für den Block:
- "sessions": Einheiten-Vorlagen. Schlüssel = kurzer Code (A, B, C, RIDE, RUN_E, RUN_I, ZW_SS, REST oder neue). "k": "s" = Kraft (hat Übungen unter "exercises" mit demselben Schlüssel), "c" = Ausdauer, "r" = Ruhe. "t" Titel, "d" Beschreibung. Nur geänderte oder neue Einheiten schicken.
- "exercises": pro Kraft-Einheit die KOMPLETTE neue Übungsliste in Reihenfolge. Bestehende Übungen behalten ihre "id" (die App speichert den Verlauf pro id). Neue Übungen bekommen eine neue kurze id. "s" Sätze, "r" [min, max] Wiederholungen.
- "week": Wochenrhythmus Montag bis Sonntag (7 Codes). "phases": ab einem Datum gilt ein anderer Rhythmus. "days": einzelne Tage auf eine Einheit setzen.
- "steps": optional pro Ausdauer-Einheit, die Abschnitte in Reihenfolge (je max. 120 Zeichen). "% FTP" rechnet die App selbst in Watt um. Ohne "steps" teilt die App "d" an den Kommas auf.
- "focus": Wochenfokus pro Woche, Schlüssel = Montag der Woche.
- "goal": Saisonziel für die Startseite ("b" = Test-ID, deren letzter Wert angezeigt wird, z. B. k5, ftp).
- "normal": persönliche Normalbereiche für Ruhepuls und HRV (werden privat gespeichert, nicht im Code).
- Texte im Block (Titel, Beschreibungen) auf Englisch, weil die App englisch ist.
- Daten immer als YYYY-MM-DD. Keine Kommentare im JSON.
- Wenn nichts für die App ändert: keinen Block.`;
function claudeExport(){
  const t=T(),L=[];
  L.push('SILAS OS EXPORT · '+fmtD(t)+' '+pd(t).getFullYear());
  L.push('Plan started '+fmtS(START)+' · day '+(diff(START,t)+1)+' · tracking since '+fmtS(TRACK));
  const c=state.custom||{};
  if(c.note)L.push('Plan note: '+c.note);
  if(c.updated)L.push('Last plan change from Claude: '+fmtS(c.updated)+(c.summary?' – '+c.summary:''));
  L.push('');
  L.push('## Next 14 days');
  for(let i=0;i<14;i++){const s=add(t,i),p=planFor(s),o=(state.days[s]||{}).plan;L.push(DAY[dow(s)]+' '+s+': '+(/^T\d/.test(p.id||'')?'TEST':(p.id||''))+' – '+p.t+(o?' (set for this day)':''));}
  L.push('Weekly rhythm now (Mon–Sun): '+weekFor(t).join(', ')+(t<state.settings.footballEnd?' · football training until '+state.settings.footballEnd:''));
  L.push('');
  L.push('## Session templates');
  Object.keys(PT).filter(k=>['PREP','TRIP'].indexOf(k)<0).forEach(k=>{const p=PT[k];L.push(k+' ['+({s:'strength',c:'cardio/sport',r:'rest'}[p.k]||p.k)+']: '+p.t+' – '+p.d);});
  L.push('');
  L.push('## Strength exercises (id · name · sets × reps · rest · last time · hint)');
  Object.keys(EX).forEach(k=>{
    const last=lastSession(k,add(t,1));
    L.push(k+' · '+(TNAME[k]||'')+(last?' (last done '+last.date+')':' (not done yet)'));
    EX[k].forEach(ex=>{
      const lt=last?setsTxt(ex,last.sets[ex.id]):'',h=last?hintFor(ex,last):null;
      L.push('  - '+ex.id+' · '+ex.n+' · '+ex.s+'×'+ex.r[0]+'–'+ex.r[1]+(ex.sec?' s':'')+' · '+(ex.rest||'')+(ex.low?' · legs':'')+(ex.bw?' · bodyweight+':'')+(lt?' · last: '+lt:'')+(h?' · '+h.text:''));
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
  if(o.sessions&&typeof o.sessions==='object'){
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
  if(o.week)out.week=wk(o.week,'week');
  if(o.weekAfterFootball)out.weekAfterFootball=wk(o.weekAfterFootball,'weekAfterFootball');
  if(Array.isArray(o.phases)){out.phases=o.phases.map(p=>({from:p.from,week:wk(p.week,'phase week'),weekAfterFootball:p.weekAfterFootball?wk(p.weekAfterFootball,'phase weekAfterFootball'):undefined})).filter(p=>isDate(p.from)&&p.week);}
  if(o.days&&typeof o.days==='object'){out.days={};Object.keys(o.days).forEach(d=>{const k=String(o.days[d]).toUpperCase();if(isDate(d)&&knownKey(k))out.days[d]=k;else out.warn.push('Day '+d+' skipped');});}
  const rng=a=>Array.isArray(a)&&a.length===2&&a.every(v=>isFinite(+v))?[+a[0],+a[1]].sort((x,y)=>x-y):null;
  if(o.normal&&typeof o.normal==='object'){const r=rng(o.normal.rhr),h=rng(o.normal.hrv);if(r&&h)out.normal={rhr:r,hrv:h};else out.warn.push('normal skipped (needs rhr and hrv as [low, high])');}
  if(o.runHint!=null)out.runHint=String(o.runHint).slice(0,120);
  if(o.focus&&typeof o.focus==='object'){out.focus={};Object.keys(o.focus).forEach(k=>{if(isDate(k)&&o.focus[k])out.focus[k]=String(o.focus[k]).slice(0,200);});}
  if(o.goal&&typeof o.goal==='object'&&o.goal.t)out.goal={t:String(o.goal.t).slice(0,80),date:isDate(o.goal.date)?o.goal.date:null,b:o.goal.b?String(o.goal.b).slice(0,20):null};
  ['todos','events','goals','learn','fuel'].forEach(k=>{if(o[k])out.warn.push(k+' ignored (not part of the app any more)');});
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
  const wkLine=(name,nw,old)=>{const d=[];nw.forEach((k,i)=>{if(k!==old[i])d.push(DAY[i]+' '+old[i]+' → '+k);});L.push(name+': '+(d.length?d.join(', '):'no change'));};
  if(x.week)wkLine('Week (football season)',x.week,(state.custom&&state.custom.week)||WEEK_FB);
  if(x.weekAfterFootball)wkLine('Week (after football)',x.weekAfterFootball,(state.custom&&state.custom.weekAfterFootball)||WEEK_NOFB);
  (x.phases||[]).forEach(p=>L.push('From '+fmtS(p.from)+': '+p.week.join(', ')));
  Object.keys(x.days||{}).forEach(d=>L.push(fmtD(d)+': '+(planFor(d).id||'')+' → '+x.days[d]));
  if(x.normal)L.push('Normal ranges: resting HR '+x.normal.rhr.join('–')+', HRV '+x.normal.hrv.join('–'));
  Object.keys(x.focus||{}).forEach(k=>L.push('Week focus '+k+': '+x.focus[k]));
  if(x.goal)L.push('Season goal: '+x.goal.t+(x.goal.date?' · '+x.goal.date:''));
  if(x.runHint!=null)L.push('Run hint: “'+x.runHint+'”');
  return L;
}
function clApply(x){
  const c=state.custom=state.custom||{};
  if(x.note!=null)c.note=x.note;
  if(x.sessions)c.sessions=Object.assign({},c.sessions||{},x.sessions);
  if(x.exercises)c.exercises=Object.assign({},c.exercises||{},x.exercises);
  if(x.week)c.week=x.week;
  if(x.weekAfterFootball)c.weekAfterFootball=x.weekAfterFootball;
  if(x.phases&&x.phases.length){const ph=(c.phases||[]).filter(p=>!x.phases.some(q=>q.from===p.from));c.phases=ph.concat(x.phases);}
  Object.keys(x.days||{}).forEach(d=>{state.days[d]=state.days[d]||{};state.days[d].plan=x.days[d];});
  if(x.normal)c.normal=x.normal;
  if(x.runHint!=null)c.runHint=x.runHint;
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
    +'<div class="btns"><button class="btn" data-a="clCopy">Copy for Claude</button></div>'
    +(ui.clOut?'<textarea class="in full" readonly style="margin-top:10px">'+esc(ui.clOut)+'</textarea>':'')+'</section>';
  h+='<section class="card"><div class="lab">Import from Claude</div><textarea id="cl-imp" class="in full" placeholder="Paste Claude’s answer or the ```lifedash block here"></textarea><div class="btns"><button class="btn" data-a="clCheck">Check</button>'+(ui.clPrev?'<button class="btn ghost" data-a="clCancel">Cancel</button>':'')+'</div>';
  if(ui.clErr)h+='<p class="sm" style="color:var(--bad);margin-top:10px">'+esc(ui.clErr)+'</p>';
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
    h+='<div class="btns"><button class="btn warn" data-a="clReset">'+(ui.armed==='clReset'?'Tap again: back to the built-in plan':'Back to the built-in plan')+'</button></div><p class="muted sm">Sessions, exercises and rhythm go back to the built-in plan. Your logged sessions are kept.</p>';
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
  return '<div class="os-brand" aria-hidden="true">S</div>'+NAV_PHONE.map(n=>'<button class="tb '+(navOn(n)?'on':'')+'" data-a="nav" data-id="'+n.id+'" aria-label="'+n.l+'" title="'+n.l+'">'+ico(n.ic)+'<span class="tl">'+n.l+'</span></button>').join('');
}
function render(keep){
  const y=window.scrollY,v=$('#view');
  v.dataset.tab=ui.tab;
  v.innerHTML=(ui.upd?'<section class="card note upd"><b>New version ready</b><div class="btns"><button class="btn" data-a="doUpdate">Reload now</button></div></section>':'')+(ui.osD&&window.LDOS?window.LDOS.detail():VIEWS[ui.tab]());
  $('#tabs').innerHTML=tabsHtml();
  if(keep!==false)window.scrollTo(0,y);
  updBadge();
}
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
function exportJson(){return JSON.stringify(state,null,2);}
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
function importState(txt){
  try{
    const o=JSON.parse(txt);
    if(!o||typeof o!=='object'||!o.days||!o.settings)throw new Error('bad');
    state=o;migrate();save();applyTheme();ui.armed=null;render();toast('Backup restored');
  }catch(e){toast('That is not a valid backup');}
}
async function copyText(id){
  const ta=$('#'+id);if(!ta)return;
  try{await navigator.clipboard.writeText(ta.value);toast('Copied');}
  catch(e){ta.focus();ta.select();try{document.execCommand('copy');toast('Copied');}catch(e2){toast('Select the text and copy it');}}
}
/* Rest timer: starts by itself when you enter the reps of a set, beeps when the rest is over.
   Lives outside #view so re-rendering the page does not stop it. */
const rest={end:0,iv:null,ac:null,hide:null};
function restSec(ex){const m=String(ex.rest||'').match(/(\d+)(?:\s*[–-]\s*(\d+))?\s*(min|s)/);if(!m)return 90;const a=+m[1],b=m[2]?+m[2]:a;return Math.round((a+b)/2*(m[3]==='min'?60:1));}
function restEl(){let e=$('#rest');if(!e){e=document.createElement('div');e.id='rest';e.className='rest';e.setAttribute('role','timer');document.body.appendChild(e);}return e;}
function restStart(sec){
  rest.end=Date.now()+sec*1000;clearTimeout(rest.hide);
  try{const AC=window.AudioContext||window.webkitAudioContext;if(AC){rest.ac=rest.ac||new AC();if(rest.ac.state==='suspended')rest.ac.resume();}}catch(x){}
  const e=restEl();
  e.innerHTML='<span class="rl">Rest</span><b id="restT"></b><button class="ib t" data-a="restAdd" data-d="-15">−15 s</button><button class="ib t" data-a="restAdd" data-d="30">+30 s</button><button class="ib" data-a="restStop" aria-label="Stop the timer">×</button>';
  e.className='rest show';
  clearInterval(rest.iv);rest.iv=setInterval(restTick,250);restTick();
}
function restTick(){
  const left=Math.ceil((rest.end-Date.now())/1000),el=$('#restT');
  if(left>0){if(el)el.textContent=fmtT(left);return;}
  clearInterval(rest.iv);rest.iv=null;
  const e=restEl();e.className='rest show done';
  e.innerHTML='<b>Rest over · next set</b><button class="ib t" data-a="restStop">OK</button>';
  beep();try{if(navigator.vibrate)navigator.vibrate([200,100,200]);}catch(x){}
  rest.hide=setTimeout(()=>ACT.restStop(),8000);
}
function beep(){
  const ac=rest.ac;if(!ac)return;
  try{[0,.32].forEach(o=>{const os=ac.createOscillator(),g=ac.createGain(),t0=ac.currentTime+o;os.frequency.value=880;g.gain.setValueAtTime(.0001,t0);g.gain.exponentialRampToValueAtTime(.35,t0+.02);g.gain.exponentialRampToValueAtTime(.0001,t0+.22);os.connect(g);g.connect(ac.destination);os.start(t0);os.stop(t0+.25);});}catch(x){}
}
const ACT={
 restAdd:t=>{if(!rest.iv)return;rest.end=Math.max(Date.now()+1000,rest.end+(+t.dataset.d)*1000);restTick();},
 restStop:()=>{clearInterval(rest.iv);clearTimeout(rest.hide);rest.iv=null;rest.end=0;restEl().className='rest';},
 useLast:t=>{
   const exId=t.dataset.ex,ex=EXALL[exId],last=lastSession(ui.tmode,ui.date);if(!ex||!last)return;
   const ls=(last.sets[exId]||[]).filter(x=>x&&x.reps!=null);if(!ls.length)return;
   const hn=hintFor(ex,last),up=!!(hn&&hn.up),inc=ex.low?5:2.5,top=Math.max.apply(null,ls.map(x=>x.kg||0));
   const z=ensureSession(ui.date,ui.tmode);z.sets[exId]=z.sets[exId]||[];
   for(let i=0;i<ex.s;i++){const cur=z.sets[exId][i]||{kg:null,reps:null};if(cur.kg==null){const src=ls[Math.min(i,ls.length-1)];cur.kg=up?r1(top+inc):(src.kg!=null?src.kg:null);}z.sets[exId][i]=cur;}
   save();render();toast(up?'Weights filled in · +'+inc+' kg':'Weights from last time filled in');
 },
 nav:t=>{
   const n=NAV_PHONE.find(x=>x.id===t.dataset.id);if(!n)return;
   ui.tab=n.tab;ui.osD=null;if(n.tab==='train'){ui.date=T();ui.tmode='day';}
   ui.armed=null;render(false);window.scrollTo(0,0);
 },
 dprev:()=>{ui.date=add(ui.date,-1);render();},
 dnext:()=>{ui.date=add(ui.date,1);render();},
 tmode:t=>{ui.tmode=t.dataset.m;ui.armed=null;render(false);window.scrollTo(0,0);},
 addCardio:()=>{
   const z={id:'s'+Date.now(),date:ui.date,type:'cardio',kind:$('#cd-k').value,min:pnum($('#cd-m').value),dist:pnum($('#cd-d').value),w:pnum($('#cd-w').value),hr:pnum($('#cd-h').value),feel:pnum($('#cd-f').value),note:$('#cd-n').value.trim()};
   state.sessions.push(z);save();render();toast('Cardio saved');
 },
 delSess:t=>{if(!arm('sess'+t.dataset.id))return;const z=state.sessions.find(x=>x.id===t.dataset.id);if(z&&z.gid)state.gdel[z.gid]=true;tombstone(t.dataset.id);state.sessions=state.sessions.filter(x=>x.id!==t.dataset.id);save();render();},
 clCopy:()=>clClip(claudeExport(),'Copied – paste it into your Claude chat'),
 clInstr:()=>clClip(CLAUDE_INSTR,'Instructions copied'),
 clCheck:()=>{const v=($('#cl-imp')||{}).value||'';const r=clParse(v);if(r.err){ui.clErr=r.err;ui.clPrev=null;}else{ui.clErr='';ui.clPrev=r;}render();},
 clCancel:()=>{ui.clPrev=null;ui.clErr='';render();},
 clApply:()=>{if(!ui.clPrev)return;clApply(ui.clPrev);ui.clPrev=null;save();render();toast('Plan updated from Claude');},
 clReset:()=>{if(!arm('clReset'))return;const c=state.custom||{};state.custom={log:[{date:T(),summary:'Back to the built-in plan'}].concat(c.log||[]).slice(0,8)};applyCustom();save();render();toast('Built-in plan restored');},
 doUpdate:()=>{const f=ui.upd;ui.upd=null;if(f)f();},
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
 reset:()=>{if(!arm('reset'))return;state=defaults();save();applyTheme();ui.bk='';render();toast('All data erased');}
};
const CHG={
 planSel:t=>{const s=ui.date;setPath('days|'+s+'|plan',t.value||null);save();render();},
 testin:t=>{
   const id=t.dataset.id,s=t.dataset.date,b=BMD[id],raw=t.value.trim();
   const es=state.bench[id]||(state.bench[id]=[]);
   const i=es.findIndex(x=>x.date===s);
   if(raw===''){if(i>=0)es.splice(i,1);}
   else{const v=b.time?parseT(raw):pnum(raw);if(v==null)return;if(i>=0)es[i].v=v;else es.push({date:s,v:v});es.sort((a,c)=>a.date<c.date?-1:1);}
   queueSave();
 },
 importFile:t=>{
   const f=t.files&&t.files[0];if(!f)return;
   const r=new FileReader();r.onload=()=>importState(String(r.result));r.onerror=()=>toast('Could not read that file');r.readAsText(f);
 }
};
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
    if(state.gsrc&&state.gsrc[p])delete state.gsrc[p]; // typed by hand: Garmin no longer overwrites it
    if(p.indexOf('weights|')===0&&v==null){delete state.weights[p.split('|')[1]];}
    else setPath(p,v);
    queueSave();after(p);
  }else if(t.classList&&t.classList.contains('sin')){
    const z=ensureSession(ui.date,ui.tmode),ex=t.dataset.ex,i=+t.dataset.i,f=t.dataset.f;
    if(!z.sets[ex])z.sets[ex]=[];
    const cur=z.sets[ex][i]||{kg:null,reps:null};
    cur[f]=pnum(t.value);
    z.sets[ex][i]=cur;queueSave();updPR(ex);
  }else if(t.dataset&&t.dataset.sn){
    ensureSession(ui.date,ui.tmode).note=t.value;queueSave();
  }else if(t.dataset&&t.dataset.chg==='testin'){CHG.testin(t);}
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.dataset&&t.dataset.chg&&CHG[t.dataset.chg])CHG[t.dataset.chg](t);
  // a value typed into "To do now" or the day's plan: redraw once you leave the field, so the item moves to "done"
  // reps of a set entered: start the rest timer
  if(t.classList&&t.classList.contains('sin')&&t.dataset.f==='reps'&&t.value.trim()&&EXALL[t.dataset.ex])restStart(restSec(EXALL[t.dataset.ex]));
});
document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='hidden'){clearTimeout(qt);save();}
  else{const n=T();if(n!==ui.boxToday){if(ui.date===ui.boxToday)ui.date=n;ui.boxToday=n;render();}else if((ui.tab==='today'||ui.tab==='prog')&&!ui.modal)safeRender();}
});
// While the app stays open: once a minute check whether something new became due (or the day changed).
setInterval(()=>{
  if(document.visibilityState!=='visible')return;
  const n=T();
  if(n!==ui.boxToday){if(ui.date===ui.boxToday)ui.date=n;ui.boxToday=n;if(!ui.modal)safeRender();return;}
},60000);
window.addEventListener('pagehide',()=>{clearTimeout(qt);save();});
document.addEventListener('keydown',e=>{
  // Desktop: arrow keys move between days (Today/Train) or weeks (Plan), like the swipe on the phone
  if((e.key!=='ArrowLeft'&&e.key!=='ArrowRight')||e.altKey||e.ctrlKey||e.metaKey||ui.modal)return;
  const tg=e.target;if(tg&&tg.closest&&tg.closest('input,textarea,select,[contenteditable]'))return;
  const fw=e.key==='ArrowRight';
  if(ui.tab==='train'){e.preventDefault();ACT[fw?'dnext':'dprev']();}
  else if(ui.tab==='cal'&&window.LDOS){e.preventDefault();ACT[fw?'osWeekNext':'osWeekPrev']();}
});

let tx=null,ty=null;
let wasPhone=isPhone();
window.addEventListener('resize',()=>{if(isPhone()!==wasPhone){wasPhone=isPhone();render();}});
document.addEventListener('touchstart',e=>{const q=e.touches[0];tx=q.clientX;ty=q.clientY;},{passive:true});
document.addEventListener('touchend',e=>{
  if(tx==null||ui.tab!=='train'||ui.modal){tx=null;return;}
  const q=e.changedTouches[0],dx=q.clientX-tx,dy=q.clientY-ty;tx=null;
  if(Math.abs(dx)<70||Math.abs(dy)>45)return;
  if(e.target&&e.target.closest&&e.target.closest('input,textarea,select,.seg'))return;
  ACT[dx<0?'dnext':'dprev']();
},{passive:true});
/* ================= bridge for sync.js and garmin.js ================= */
function safeRender(){
  const a=document.activeElement;
  if(a&&a.closest&&a.closest('#view')&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)){
    a.addEventListener('blur',()=>setTimeout(render,0),{once:true});return;
  }
  render();
}
window.LD={
  KEY:KEY,KINDS:KINDS,BMD:BMD,
  get state(){return state;},
  setState(o){state=o;migrate();saveLocal();applyTheme();ui.armed=null;safeRender();},
  save:save,saveLocal:saveLocal,queueSave:queueSave,hooks:hooks,ACT:ACT,ui:ui,
  render:render,safeRender:safeRender,toast:toast,
  esc:esc,T:T,add:add,diff:diff,fmtS:fmtS,fmtD:fmtD,r1:r1,monday:monday,reminderPlan:()=>[],
  planFor:planFor,weekDays:weekDays,get PT(){return PT;},planSel:planSel,e1Entries:e1Entries,planName:p=>planName(p),get EXALL(){return EXALL;},get BM(){return BM;},fmtT:fmtT,isPhone:isPhone,sessHasData:sessHasData,setsTxt:setsTxt,get EX(){return EX;},get TNAME(){return TNAME;},
  updateReady(fn){ui.upd=fn;safeRender();}
};
try{if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});}catch(e){}
applyTheme();
render(false);
})();
