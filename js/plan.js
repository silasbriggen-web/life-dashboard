/* Plan logic as pure functions: no DOM, no app state. Loaded before app.js (window.LDPlan) and by the node tests (require).
   The plan lives in the private app data as state.plan:
     {sessions:{id:{t,d,k,tm,min,tags}}, week:[7 ids], phases:[{from,to,name,week:[7 ids]}], tests:{'YYYY-MM-DD':{t,d,k,tests,tags}}}
   k: s = strength, c = cardio/sport, r = rest. tags: hard | easy | legs | upper | endurance | test.
   A day resolves as: the day's own override (state.days[d].plan) → a test on that date → the latest phase covering the date → plan.week. */
(function(root){
'use strict';
const pad=n=>String(n).padStart(2,'0');
const pd=s=>{const a=String(s).split('-').map(Number);return new Date(a[0],a[1]-1,a[2]);};
const ds=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const add=(s,n)=>{const d=pd(s);d.setDate(d.getDate()+n);return ds(d);};
const dow=s=>(pd(s).getDay()+6)%7;
const monday=s=>add(s,-dow(s));
const cp=o=>o==null?o:JSON.parse(JSON.stringify(o));
const isDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
const DAY=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const TAGS=['hard','easy','legs','upper','endurance','test'];

/* ---------- the neutral default plan (no calendar dates) ---------- */
const DEFAULT={
  sessions:{
    A:{t:'Strength A · squat + push',d:'About 60 min. Squat, bench, row, split squat, lateral raise, leg raise.',k:'s',tm:'A',min:60,tags:['legs','upper']},
    B:{t:'Strength B · pull + upper body',d:'About 60 min. Pull-ups, incline press, row, shoulder press, face pulls, arms.',k:'s',tm:'B',min:60,tags:['upper']},
    C:{t:'Strength C · hips + full body',d:'About 60 min. RDL, leg press, dips, pulldown, calves, core.',k:'s',tm:'C',min:60,tags:['legs']},
    RUN_E:{t:'Easy run',d:'40–60 min, Zone 2: you can speak in full sentences. Then 10 min mobility.',k:'c',min:45,tags:['easy','endurance']},
    RUN_I:{t:'Run intervals',d:'15 min easy, 5 × 3 min hard / 2 min jog, 10 min cool-down.',k:'c',min:50,tags:['hard'],easy:'RUN_E'},
    RIDE:{t:'Long easy ride',d:'90–180 min in Zone 2, Zwift or road.',k:'c',min:120,tags:['easy','endurance']},
    REST:{t:'Rest day',d:'Walk, mobility, sleep.',k:'r',tags:[]}
  },
  week:['A','RUN_E','B','RUN_I','C','RIDE','REST']
};
function defaultPlan(){return {v:1,auto:true,sessions:{},week:DEFAULT.week.slice(),phases:[],tests:{}};}

/* ---------- tags ---------- */
function inferTags(id,s){
  s=s||{};
  if(s.k==='r')return [];
  const txt=(String(id||'')+' '+(s.t||'')).toLowerCase(),tg=[];
  const push=t=>{if(tg.indexOf(t)<0)tg.push(t);};
  if(Array.isArray(s.tests)&&s.tests.length||/\btest\b|^t\d{4}-/.test(txt))push('test');
  if(s.k==='s'){
    if(s.tm==='A'||s.tm==='C'||/squat|hip|leg|rdl|deadlift|lower|full body|lunge/.test(txt))push('legs');
    if(s.tm==='B'||/pull|upper|push|bench|press|arm/.test(txt))push('upper');
    if(tg.indexOf('test')>=0)push('hard');
    return tg;
  }
  if(tg.indexOf('test')>=0||/interval|sweet|threshold|tempo|vo2|vo₂|ftp|match|football|race|r800|vo4|k5|×/.test(txt))push('hard');
  if(/football|match/.test(txt))push('legs');
  if(tg.indexOf('hard')<0)push('easy');
  if(/run|ride|bike|zwift|swim|row|ski|endurance|long|zw_/.test(txt))push('endurance');
  return tg;
}
function tagsOf(id,s){
  const t=s&&Array.isArray(s.tags)?s.tags.filter(x=>TAGS.indexOf(x)>=0):null;
  return t&&(t.length||(s&&s.k==='r'))?t:inferTags(id,s);
}
function sport(id,s){
  const txt=(String(id||'')+' '+((s&&s.t)||'')).toLowerCase();
  const run=/run|lauf|k5|r800|jog/.test(txt),bike=/ride|zwift|bike|ftp|zw_|vo4|cycl/.test(txt);
  if(run&&(bike||/\bor\b|\boder\b|ski/.test(txt)))return 'other'; /* "long ride, long run or ski": a choice, not a run */
  return run?'run':bike?'bike':'other';
}

/* the name shown in lists: «Flex block (Flex-Block)» → «Flex block». Only a trailing bracket without digits goes
   (a translation or a note); «Run intervals (5 × 3 min)» keeps its numbers. The full title stays in the data. */
function shortTitle(t){const s=String(t==null?'':t),m=s.match(/^(.*\S)\s*\(([^()\d]+)\)\s*$/);return m?m[1]:s;}

/* all session templates: the default ones, overlaid by the plan's own */
function sessionsOf(plan){
  const out={},own=(plan&&plan.sessions)||{};
  Object.keys(DEFAULT.sessions).forEach(k=>{out[k]=cp(DEFAULT.sessions[k]);});
  Object.keys(own).forEach(k=>{const v=own[k];if(v&&v.t)out[k]=Object.assign({},out[k]||{},cp(v));});
  Object.keys(out).forEach(k=>{out[k].id=k;out[k].tags=tagsOf(k,out[k]);});
  return out;
}

/* ---------- which session a date has ---------- */
const valid7=w=>Array.isArray(w)&&w.length===7&&w.every(x=>typeof x==='string'&&x);
const byFrom=(a,b)=>(a.from||'')<(b.from||'')?-1:(a.from||'')>(b.from||'')?1:0;
function phaseAt(plan,s){
  let w=null;
  ((plan&&plan.phases)||[]).filter(p=>p&&valid7(p.week)&&(!p.from||p.from<=s)&&(!p.to||s<=p.to)).slice().sort(byFrom).forEach(p=>{w=p;});
  return w;
}
/* week A / B: with plan.weekB (or a phase's weekB) the weeks alternate. Default: odd ISO week = A. plan.ab[mondayDate]='A'|'B' overrides one week (the switch in the plan). */
function isoWeek(s){const d=pd(s);d.setDate(d.getDate()+3-dow(s));const w1=new Date(d.getFullYear(),0,4);return 1+Math.round(((d-w1)/864e5-3+((w1.getDay()+6)%7))/7);}
/* counted on from one Monday (4 Jan 2027 = A), not by ISO week parity: years with 53 ISO weeks would give two A weeks in a row.
   Same result as "odd ISO week = A" until the end of 2032. */
const AB0='2027-01-04';
function abOf(plan,s){
  const m=monday(s),o=plan&&plan.ab&&plan.ab[m];if(o==='A'||o==='B')return o;
  const w=Math.round((pd(m)-pd(AB0))/(7*864e5));
  return ((w%2)+2)%2===0?'A':'B';
}
function hasAB(plan,s){const ph=phaseAt(plan,s);return valid7((ph||plan||{}).weekB);}
function weekFor(plan,s){
  const ph=phaseAt(plan,s),src=ph||plan||{};
  if(ph||valid7(plan&&plan.week))return (abOf(plan,s)==='B'&&valid7(src.weekB)?src.weekB:src.week).slice();
  return DEFAULT.week.slice();
}
/* second (evening) session of a day: pm / pmB = 7 ids, '' = none. A test replaces the day's sessions, so no evening on a test day. */
const pm7=a=>Array.isArray(a)&&a.length===7&&a.every(x=>typeof x==='string');
function pmFor(plan,s,S){
  S=S||sessionsOf(plan);
  if(testOn(plan,s))return null;
  const ph=phaseAt(plan,s),src=ph||plan||{},a=abOf(plan,s)==='B'&&pm7(src.pmB)?src.pmB:src.pm,id=pm7(a)?a[dow(s)]:'';
  return id&&S[id]&&S[id].k!=='r'?S[id]:null;
}
/* the evening session with the day's own change: day.skipPm drops it, day.planPm swaps it (or puts one on a day without) */
function pmOf(plan,s,day,S){
  S=S||sessionsOf(plan);
  if(testOn(plan,s)||(day&&day.skipPm))return null;
  const o=day&&day.planPm;
  if(o&&S[o]&&S[o].k!=='r')return S[o];
  return pmFor(plan,s,S);
}
const isOpt=(id,S)=>!!(S&&S[id]&&S[id].opt&&S[id].k!=='r');
function testOn(plan,s){
  const t=plan&&plan.tests&&plan.tests[s];
  if(!t||!t.t)return null;
  const o=Object.assign({k:'c'},cp(t),{id:'T'+s});o.tags=tagsOf(o.id,o);if(o.tags.indexOf('test')<0)o.tags.push('test');
  return o;
}
function restId(S){if(S&&S.REST)return 'REST';const k=Object.keys(S||{}).find(x=>S[x]&&S[x].k==='r');return k||'REST';}
/* the planned session without the day's own override */
/* before the first phase of an imported plan there was no plan: the neutral default week must not show up there
   (it would turn past days into "not logged"). Only when the week was never set (weekSet comes with a week from Claude). */
const NOPLAN={id:'NOPLAN',t:'No plan yet',d:'Before the plan started.',k:'r',tags:[]};
function beforePlan(plan,s){
  if(!plan||plan.from==='legacy'||plan.weekSet||!Array.isArray(plan.phases)||!plan.phases.length)return false;
  if(valid7(plan.week)&&plan.week.join()!==DEFAULT.week.join())return false;
  const first=plan.phases.map(p=>p&&p.from).filter(isDate).sort()[0];
  return !!first&&s<first;
}
function planAuto(plan,s,S){
  S=S||sessionsOf(plan);
  const t=testOn(plan,s);if(t)return t;
  if(beforePlan(plan,s))return Object.assign({},NOPLAN);
  const id=weekFor(plan,s)[dow(s)];
  return S[id]||S[DEFAULT.week[dow(s)]]||S[restId(S)];
}
/* day = state.days[s] (optional): its plan override wins, like before */
function planFor(plan,s,day,S){
  S=S||sessionsOf(plan);
  const o=day&&day.plan;
  return (o&&S[o])?S[o]:planAuto(plan,s,S);
}
/* Spec 1: one day plan for the whole app (Today, Coming up, push, Training): the morning session (skipped ones stay in
   the list with skip:true, so a preview can say «Skipped»), the evening session, then added ones; with the day's mode */
function dayPlan(plan,s,day,S){
  S=S||sessionsOf(plan);day=day||{};
  const main=planFor(plan,s,day,S),pm=pmOf(plan,s,day,S),out=[];
  if(main)out.push({key:'main',id:main.id,p:main,t:main.t,k:main.k,at:day.at||null,mode:day.mode||null,opt:isOpt(main.id,S),skip:!!day.skip});
  if(day.skipPm&&!testOn(plan,s)){const q=day.planPm&&S[day.planPm]&&S[day.planPm].k!=='r'?S[day.planPm]:pmFor(plan,s,S);
    if(q)out.push({key:'pm',id:q.id,p:q,t:q.t,k:q.k,at:day.atPm||null,mode:day.modePm||null,opt:isOpt(q.id,S),skip:true});}
  else if(pm)out.push({key:'pm',id:pm.id,p:pm,t:pm.t,k:pm.k,at:day.atPm||null,mode:day.modePm||null,opt:isOpt(pm.id,S),skip:false});
  (Array.isArray(day.extra)?day.extra:[]).forEach((e,i)=>{const q=e&&S[e.id];if(q)out.push({key:'x'+i,id:q.id,p:q,t:q.t,k:q.k,at:e.at||null,mode:null,opt:isOpt(q.id,S),skip:false,extra:i});});
  return out;
}
/* the evening push for a day: the active sessions' names joined, the mode in the title, minutes summed;
   nothing active (all skipped, rest) → k:'r', so the server sends nothing. items: dayPlan entries with min */
const MODE_T={short:'short',easy:'easy',travel:'on the road'};
function pushLine(items){
  const on=(items||[]).filter(x=>x&&!x.skip&&x.k!=='r'&&x.id!=='NOPLAN');
  if(!on.length)return {t:'',desc:'',k:'r'};
  const name=x=>String(x.t||'').split(' · ')[0].trim()+(x.mode&&MODE_T[x.mode]?' ('+MODE_T[x.mode]+')':'')+(x.opt?' (optional)':'');
  const min=on.reduce((a,x)=>a+(+x.min>0?+x.min:0),0);
  return {t:on.map(name).join(' + ').slice(0,80),desc:min?min+' min':'',k:on.some(x=>x.k==='s')?'s':on[0].k||'c'};
}

/* ---------- migration of states from before state.plan ----------
   Until Dec 2026 the plan was code. Every synced device has had state.plan since then (it lives in the private data,
   with its own dates, phases and test days). This public code keeps only the neutral sessions and the old base week,
   no calendar dates and nothing personal: a saved state without state.plan (an old backup) gets its plan from its own
   private data (custom week, custom phases, custom sessions, settings.footballEnd), and days before its first entry
   show as rest, so nothing in the past turns into "missed". */
const LEGACY={
  week:['A','RUN_I','B','ZW_SS','C','RIDE','RUN_E'],
  sessions:{
    A:{t:'Strength A · squat + push',d:'About 60 min. Squat, bench, row, split squat, lateral raise, leg raise.',k:'s',tm:'A'},
    B:{t:'Strength B · pull + upper body',d:'About 60 min. Pull-ups, incline press, row, shoulder press, face pulls, arms.',k:'s',tm:'B'},
    C:{t:'Strength C · hips + full body',d:'About 60 min. RDL, leg press, dips, pulldown, calves, core.',k:'s',tm:'C'},
    RIDE:{t:'Long easy ride (Zwift / road)',d:'90–180 min in Zone 2.',k:'c'},
    RUN_E:{t:'Easy run',d:'40–60 min, Zone 2: you can speak in full sentences. Then 10 min mobility.',k:'c'},
    RUN_I:{t:'Run intervals',d:'15 min easy, 5 × 3 min hard / 2 min jog, 10 min cool-down. Below 0 °C do it indoors.',k:'c',easy:'RUN_E'},
    ZW_SS:{t:'Zwift sweet spot',d:'15 min warm-up, 3 × 10 min at 88–93 % FTP with 5 min easy between, 10 min cool-down.',k:'c',easy:'RIDE'},
    REST:{t:'Rest day',d:'Walk, mobility, sleep.',k:'r'}
  }
};
function hasHistory(st){
  if(!st)return false;
  const n=o=>o&&typeof o==='object'?Object.keys(o).length:0;
  return n(st.days)>0||(st.sessions||[]).length>0||n(st.custom)>0||Object.keys(st.bench||{}).some(k=>(st.bench[k]||[]).length);
}
/* the first date a saved state has an entry for (a day, a session, a weight, a test result) */
function firstEntry(st){
  const d=[];
  Object.keys((st&&st.days)||{}).forEach(k=>d.push(k));
  Object.keys((st&&st.weights)||{}).forEach(k=>d.push(k));
  ((st&&st.sessions)||[]).forEach(x=>{if(x)d.push(x.date);});
  Object.keys((st&&st.bench)||{}).forEach(k=>((st.bench[k])||[]).forEach(x=>{if(x)d.push(x.date);}));
  return d.filter(isDate).sort()[0]||null;
}
/* the plan of an old saved state, as state.plan, built from the state's own private data */
function legacyPlan(st){
  const L=LEGACY,c=(st&&st.custom)||{},fe=(st&&st.settings&&isDate(st.settings.footballEnd))?st.settings.footballEnd:null;
  const S=cp(L.sessions);
  Object.keys(c.sessions||{}).forEach(k=>{const v=c.sessions[k];if(v&&v.t)S[k]=Object.assign({},S[k]||{},cp(v));});
  const oldWeek=s=>{
    const early=!!fe&&s<fe;
    let w=c.week?{week:c.week,weekAfterFootball:c.weekAfterFootball}:null;
    (c.phases||[]).filter(p=>p&&p.from&&p.from<=s).sort(byFrom).forEach(p=>{w=p;});
    const pick=w?(early?w.week:(w.weekAfterFootball||w.week)):null;
    const wk=Array.isArray(pick)&&pick.length===7?pick:L.week;
    return wk.map((id,i)=>S[id]?id:L.week[i]);
  };
  const all=id=>[id,id,id,id,id,id,id];
  const first=firstEntry(st),phases=[];
  if(first)phases.push({from:'2000-01-01',to:add(first,-1),name:'Before the plan',week:all('REST')});
  const pts=[first||'2000-01-01',fe].concat((c.phases||[]).map(p=>p&&p.from)).filter(isDate)
    .filter(d=>!first||d>=first).sort().filter((d,i,a)=>a.indexOf(d)===i);
  pts.forEach((from,i)=>{
    const to=i+1<pts.length?add(pts[i+1],-1):null;
    const ph={from:from,to:to,name:'Base',week:oldWeek(from)};
    const last=phases[phases.length-1];
    if(last&&last.name===ph.name&&last.week.join()===ph.week.join()&&last.to&&add(last.to,1)===from)last.to=to;else phases.push(ph);
  });
  return {v:1,from:'legacy',sessions:S,week:oldWeek('2999-01-01'),phases:phases,tests:{}};
}
/* give a saved state its state.plan; never touches days, sessions, bench, weights or custom */
function migrateState(st){
  if(!st||typeof st!=='object')return st;
  const p=st.plan;
  if(!p||typeof p!=='object'||(p.auto&&hasHistory(st)))st.plan=hasHistory(st)?legacyPlan(st):defaultPlan();
  const q=st.plan;
  if(!q.sessions||typeof q.sessions!=='object')q.sessions={};
  if(!Array.isArray(q.phases))q.phases=[];
  if(!q.tests||typeof q.tests!=='object')q.tests={};
  if(!q.templates||typeof q.templates!=='object'||Array.isArray(q.templates))q.templates={}; /* strength templates (js/lift.js) */
  if(!valid7(q.week))q.week=DEFAULT.week.slice();
  return st;
}

/* ---------- plan blocks from Claude: {"plan":{...}} ---------- */
/* known(id): a known session code; knownTest(id) (optional): a known test id, unknown ones are dropped with a warning */
function parsePlan(o,known,knownTest){
  const warn=[],out={replace:!!o.replace};
  const key=k=>String(k).toUpperCase().replace(/[^A-Z0-9_]/g,'');
  if(o.sessions&&typeof o.sessions==='object'){
    out.sessions={};
    Object.keys(o.sessions).forEach(k=>{
      const v=o.sessions[k]||{},id=key(k);
      if(!id||!v.t){warn.push('Session '+k+' skipped (no title)');return;}
      const s={t:String(v.t).slice(0,80),d:String(v.d||'').slice(0,400),k:['s','c','r'].indexOf(v.k)>=0?v.k:'c'};
      if(v.tm)s.tm=key(v.tm);
      if(isFinite(+v.min)&&+v.min>0)s.min=Math.round(+v.min);
      if(Array.isArray(v.tags))s.tags=v.tags.map(String).filter(t=>TAGS.indexOf(t)>=0);
      if(v.easy)s.easy=key(v.easy);
      if(v.opt)s.opt=1;
      if(Array.isArray(v.steps))s.steps=v.steps.slice(0,12).map(x=>String(x).slice(0,120)).filter(Boolean);
      /* wk: workout steps for the watch and Zwift (js/workout.js). Only a complete list with a target on every step
         is kept; anything else is dropped with the reason, a target is never taken from the text */
      if(v.wk!=null){
        const W=root.LDWorkout||(typeof require==='function'?require('./workout.js'):null);
        const r=W?W.forPlan(v.wk):{err:'workout.js missing'};
        if(r.err)warn.push('Session '+k+': workout steps (wk) skipped, '+r.err);else if(s.k==='c')s.wk=r.wk;else warn.push('Session '+k+': workout steps (wk) only for cardio sessions');
      }
      out.sessions[id]=s;
    });
  }
  const ok=id=>!!((known&&known(id))||(out.sessions&&out.sessions[id]));
  const wk=(a,name)=>{if(!Array.isArray(a))return null;const w=a.map(key);if(w.length!==7||!w.every(ok)){warn.push(name+' skipped (needs 7 known session codes)');return null;}return w;};
  if(o.week){const w=wk(o.week,'week');if(w)out.week=w;}
  const pmk=(a,name)=>{if(!Array.isArray(a))return null;const w=a.map(x=>x?key(x):'');if(w.length!==7||!w.every(x=>!x||ok(x))){warn.push(name+' skipped (needs 7 known session codes or empty)');return null;}return w;};
  if(o.weekB){const w=wk(o.weekB,'weekB');if(w)out.weekB=w;}
  ['pm','pmB'].forEach(f=>{if(o[f]){const w=pmk(o[f],f);if(w)out[f]=w;}});
  if(o.ab&&typeof o.ab==='object'){out.ab={};Object.keys(o.ab).forEach(d=>{if(isDate(d)&&(o.ab[d]==='A'||o.ab[d]==='B'))out.ab[d]=o.ab[d];});}
  if(Array.isArray(o.phases)){
    out.phases=[];
    o.phases.forEach((p,i)=>{
      if(!p||!isDate(p.from)){warn.push('Phase '+(i+1)+' skipped (needs "from")');return;}
      if(p.to!=null&&(!isDate(p.to)||p.to<p.from)){warn.push('Phase '+(i+1)+' skipped (bad "to")');return;}
      const w=wk(p.week,'Phase '+(p.name||i+1));if(!w)return;
      const ph={from:p.from,to:p.to||null,name:String(p.name||'').slice(0,40),week:w};
      if(p.weekB){const b=wk(p.weekB,'Phase '+(p.name||i+1)+' weekB');if(b)ph.weekB=b;}
      ['pm','pmB'].forEach(f=>{if(p[f]){const b=pmk(p[f],'Phase '+(p.name||i+1)+' '+f);if(b)ph[f]=b;}});
      out.phases.push(ph);
    });
  }
  if(o.tests&&typeof o.tests==='object'){
    out.tests={};
    Object.keys(o.tests).forEach(d=>{
      const v=o.tests[d];
      if(v===null&&isDate(d)){out.tests[d]=null;return;}
      if(!isDate(d)||!v||!v.t){warn.push('Test '+d+' skipped');return;}
      const t={t:String(v.t).slice(0,80),d:String(v.d||'').slice(0,400),k:['s','c'].indexOf(v.k)>=0?v.k:'c'};
      if(Array.isArray(v.tests)){
        t.tests=v.tests.map(String).slice(0,12);
        if(knownTest){const bad=t.tests.filter(x=>!knownTest(x));if(bad.length){warn.push('Test '+d+': unknown test '+bad.join(', ')+' skipped');t.tests=t.tests.filter(x=>knownTest(x));}}
      }
      if(Array.isArray(v.tags))t.tags=v.tags.map(String).filter(x=>TAGS.indexOf(x)>=0);
      out.tests[d]=t;
    });
  }
  return {plan:out,warn:warn};
}
/* new state.plan from the current one and a parsed block (replace or add) */
function mergePlan(cur,x,today){
  cur=cp(cur)||defaultPlan();
  const base=x.replace?{v:1,sessions:{},week:DEFAULT.week.slice(),phases:[],tests:{}}:cur;
  delete base.auto;
  /* a new base week applies from today: an open phase from the migration («Base», no end) would hide it (50 agents #09) */
  if(x.week&&!x.replace&&isDate(today)&&base.phases){
    base.phases=base.phases.filter(p=>!(p&&p.name==='Base'&&!p.to&&p.from>=today&&!(x.phases||[]).some(q=>q.from===p.from)));
    base.phases.forEach(p=>{if(p&&p.name==='Base'&&!p.to&&p.from<today&&!(x.phases||[]).some(q=>q.from===p.from))p.to=add(today,-1);});
  }
  if(x.replace&&cur.sessions){ /* sessions that days still point to stay available */
    Object.keys(cur.sessions).forEach(k=>{if(!(x.sessions&&x.sessions[k]))base.sessions[k]=cur.sessions[k];});
  }
  base.sessions=Object.assign({},base.sessions||{},cp(x.sessions||{}));
  if(x.replace&&cur.templates)base.templates=cp(cur.templates); /* strength templates are never dropped by a plan replace */
  if(x.week){base.week=x.week.slice();base.weekSet=1;}
  ['weekB','pm','pmB'].forEach(f=>{if(x[f])base[f]=x[f].slice();});
  if(x.ab)base.ab=Object.assign({},base.ab||{},x.ab);
  if(x.phases&&x.phases.length){
    const keep=(base.phases||[]).filter(p=>!x.phases.some(q=>q.from===p.from));
    base.phases=keep.concat(cp(x.phases)).sort(byFrom);
  }
  if(x.tests){base.tests=Object.assign({},base.tests||{});Object.keys(x.tests).forEach(d=>{if(x.tests[d]===null)delete base.tests[d];else base.tests[d]=cp(x.tests[d]);});}
  return base;
}

/* ---------- flexible week: rebalance after a change ----------
   week: {days:[{d,id,lock,pm}] (Mon..Sun), sessions:{id:{k,t,tags,easy}}, today:'YYYY-MM-DD',
          prev:{id,pm} (Sunday before), next:{id,pm} (Monday after), late:true (today's slot has passed: nothing new goes on today)}
   pm = the day's evening session id ('' = none). Evening sessions stay where they are, but count for every rule.
   change: {type:'swap',d,id} | {type:'move',d,to} | {type:'skip',d}
   rules: {minRest:1, dayName:d=>'Mon'}
   Returns {ok, err, base, result, direct, changes, dropped, warn}: base = the week with only the change,
   result = the suggested week; direct/changes = [{d,from,to,kind,why}] for the day(s) that differ;
   warn = rule breaks the suggestion could not avoid (e.g. the change itself puts a hard run before leg day).
   Past, done (lock) and test days never change. Search: every placement of the sessions on the free days, scored.
   Rules (a day = its main + evening session): never upper body on two days in a row, never legs on two days in a row,
   never a hard run the day before or after legs, no two hard days in a row, not two hard efforts on one day
   (hard cardio or legs strength), legs before/after hard bike only if nothing else fits. */
const COST={restTaken:3,dispDay:4,moveBase:6,moveDay:1,easy:6,dropS:40,dropC:30,hardHard:30,legsRun:80,runLegs:80,sameMuscle:80,upperMix:5,legsHard:20,hardLegs:15,twoHard:40,noRest:60,strLong:25};
const NEVER=60; /* rule breaks at or above this cost are reported in warn */
function easyOf(id,S){
  const s=S[id];if(!s)return null;
  const tg=tagsOf(id,s);if(tg.indexOf('hard')<0||tg.indexOf('test')>=0||s.k!=='c')return null;
  if(s.easy&&S[s.easy]&&S[s.easy].k!=='r')return s.easy;
  const sp=sport(id,s);
  return Object.keys(S).find(k=>k!==id&&S[k].k==='c'&&tagsOf(k,S[k]).indexOf('easy')>=0&&tagsOf(k,S[k]).indexOf('test')<0&&sport(k,S[k])===sp)||null;
}
/* ---------- Today's «Now»: which session is next by the clock ----------
   sl: [{key, at:'HH:MM'|null, mins, done, rest}] sorted by time; now: 'HH:MM'.
   A session is over when it is not done and its end (at + mins) is more than 90 min ago. Returns the next open
   session that is not over (or null) and the open ones that are over (missed: log them or move them). */
const hmMin=s=>{const m=/^(\d{1,2}):(\d{2})/.exec(String(s||''));return m?(+m[1])*60+(+m[2]):null;};
function nowSlot(sl,now){
  const n=hmMin(now),open=(sl||[]).filter(x=>x&&!x.rest&&!x.done);
  const over=x=>{const a=hmMin(x.at);return n!=null&&a!=null&&a+(+x.mins||60)+90<n;};
  return {next:open.find(x=>!over(x))||null,missed:open.filter(over)};
}
const greeting=now=>{const n=hmMin(now);return n==null||n<12*60?'Good morning.':n<18*60?'Good afternoon.':'Good evening.';};

/* the training rules between sessions, shared by rebalanceWeek and changePm */
function ruleKit(S){
  const isRest=id=>!id||!S[id]||S[id].k==='r';
  const has=(id,t)=>!isRest(id)&&tagsOf(id,S[id]).indexOf(t)>=0;
  const okId=id=>id&&S[id]&&S[id].k!=='r'?id:'';
  const ctx=o=>o?[okId(o.id),okId(o.pm)].filter(Boolean):[];
  const isStr=id=>!isRest(id)&&S[id].k==='s';
  const hardRun=id=>has(id,'hard')&&S[id].k!=='s'&&sport(id,S[id])==='run';
  const hardOther=id=>has(id,'hard')&&S[id].k!=='s'&&sport(id,S[id])!=='run';
  const longC=id=>!isRest(id)&&S[id].k!=='s'&&/\blong\b|\blang\b/i.test(String(S[id].t||'')+' '+id);
  const legsS=id=>isStr(id)&&has(id,'legs');
  const any=(L,f)=>L.some(f);
  /* the rule breaks between two days (X then Y), each a list of session ids */
  const pair=(X,Y,out)=>{
    if(any(X,x=>has(x,'hard'))&&any(Y,y=>has(y,'hard')))out.push(['hardHard','two hard days in a row']);
    if(any(X,x=>has(x,'legs'))&&any(Y,hardRun))out.push(['legsRun','hard run the day after legs']);
    if(any(X,hardRun)&&any(Y,legsS))out.push(['runLegs','hard run the day before legs']);
    const up=x=>isStr(x)&&has(x,'upper'),pureUp=x=>up(x)&&!has(x,'legs');
    if(any(X,pureUp)&&any(Y,pureUp))out.push(['sameMuscle','upper body two days in a row']);
    else if(any(X,up)&&any(Y,up)&&!(any(X,legsS)&&any(Y,legsS)))out.push(['upperMix','upper body two days in a row']); /* a full-body day next to an upper day: not ideal, not wrong */
    if(any(X,legsS)&&any(Y,legsS))out.push(['sameMuscle','legs two days in a row']); /* checked on its own, also when both days have upper body too (Audit 1 T8) */
    if(any(X,legsS)&&any(Y,hardOther))out.push(['legsHard','hard ride the day after legs']);
    if(any(X,hardOther)&&any(Y,legsS))out.push(['hardLegs','hard ride the day before legs']);
  };
  const oneDay=(X,out)=>{
    const big=X.filter(x=>hardRun(x)||hardOther(x)||legsS(x)).length+Math.max(0,X.filter(isStr).length-1);
    if(big>=2)out.push(['twoHard','two hard sessions on one day']);
    else if(X.some(isStr)&&X.some(longC))out.push(['strLong','strength on a day with a long session']); /* not a hard rule, but the suggestion avoids it */
  };
  return {isRest:isRest,has:has,okId:okId,ctx:ctx,legsS:legsS,any:any,pair:pair,oneDay:oneDay};
}
/* a change to an evening session (skip, swap, move to another evening). Nothing else in the week moves:
   the morning plan stays, only rule breaks the change brings in are reported (warn).
   week: like rebalanceWeek (days[].pm = the evening id, days[].pmLock = evening done); change: {type, d, id | to} */
function changePm(week,change,rules){
  rules=Object.assign({dayName:null},rules||{});
  const S=(week&&week.sessions)||{},days=(week&&week.days)||[],n=days.length;
  const today=(week&&week.today)||(days[0]&&days[0].d),name=rules.dayName||(d=>DAY[dow(d)]);
  const K=ruleKit(S),R=restId(S),fail=e=>({ok:false,err:e}),title=id=>(S[id]&&shortTitle(S[id].t))||id;
  const ch=change||{},idx=d=>days.findIndex(x=>x.d===d),i=idx(ch.d);
  if(i<0)return fail('That day is not in this week.');
  const am=days.map(x=>x.id||R),pm0=days.map(x=>K.okId(x.pm)),pm=pm0.slice(),direct=[];
  /* a past evening of this week that was not done (days[].pmMissed; for the rules it is free) can be moved or skipped */
  const pastOpen=days[i].d<today&&!days[i].pmLock&&K.okId(days[i].pmMissed)&&(ch.type==='move'||ch.type==='skip');
  if(pastOpen)pm0[i]=pm[i]=K.okId(days[i].pmMissed);
  if((days[i].d<today&&!pastOpen)||days[i].pmLock)return fail('This evening is past or done.');
  if(!pm0[i])return fail('No evening session on this day.');
  if(ch.type==='skip'){
    pm[i]='';direct.push({d:days[i].d,from:pm0[i],to:R,kind:'skip',slot:'pm',why:'skipped'});
  }else if(ch.type==='swap'){
    if(!S[ch.id])return fail('Unknown session.');
    if(ch.id===pm0[i])return fail('That is already the plan.');
    pm[i]=K.okId(ch.id);
    direct.push(pm[i]?{d:days[i].d,from:pm0[i],to:ch.id,kind:'swap',slot:'pm',why:'swapped for '+title(pm0[i])}:{d:days[i].d,from:pm0[i],to:R,kind:'skip',slot:'pm',why:'skipped'});
  }else if(ch.type==='move'){
    const j=idx(ch.to);
    if(j<0||j===i)return fail('Pick another day of this week.');
    if(days[j].d<today||(week&&week.late&&days[j].d===today)||K.has(am[j],'test'))return fail('That day is past or a test day.');
    if(pm0[j])return fail('That evening already has a session.');
    pm[j]=pm0[i];pm[i]='';
    direct.push({d:days[i].d,from:pm0[i],to:R,kind:'moveOut',slot:'pm',toD:days[j].d,why:'moved to '+name(days[j].d)});
    direct.push({d:days[j].d,from:'',to:pm0[i],kind:'moveIn',slot:'pm',fromD:days[i].d,why:'moved from '+name(days[i].d)});
  }else return fail('Unknown change.');
  const before=K.ctx(week&&week.prev),after=K.ctx(week&&week.next);
  const dayL=(a,k)=>[am[k],a[k]].concat((days[k].ex||[]).map(K.okId)).filter(x=>!K.isRest(x));
  const breaks=a=>{
    const out=[],at=(k,list)=>list.forEach(b=>out.push({k:k,rule:b[0],why:b[1],c:COST[b[0]]}));
    for(let k=0;k+1<n;k++){const o=[];K.pair(dayL(a,k),dayL(a,k+1),o);at(k,o);}
    if(n){let o=[];K.pair(before,dayL(a,0),o);at(0,o);o=[];K.pair(dayL(a,n-1),after,o);at(n-1,o);}
    for(let k=0;k<n;k++){const o=[];K.oneDay(dayL(a,k),o);at(k,o);}
    return out;
  };
  /* a manual change gets no rebalance, so also "two hard days in a row" is worth a heads-up */
  const key=b=>b.k+'|'+b.rule;
  /* a hard evening on a day whose morning is already endurance (e.g. the long weekend session): worth a heads-up */
  const longHard=(a,k)=>a[k]&&K.has(a[k],'hard')&&!K.isRest(am[k])&&S[am[k]].k==='c'&&a[k]!==pm0[k];
  const newBreaks=(a,ref)=>{const old=new Set(breaks(ref).map(key));return breaks(a).filter(b=>!old.has(key(b)));};
  const warnOf=a=>newBreaks(a,pm0).filter(b=>b.c>=COST.hardHard).map(b=>({d:days[b.k].d,rule:b.rule,why:b.why}))
    .concat(a.map((x,k)=>longHard(a,k)?{d:days[k].d,rule:'longHard',why:'long or endurance session and a hard one on the same day'}:null).filter(Boolean));
  /* a skipped session that is not optional: suggest a free evening later this week where it breaks no rule (like the morning rebalance) */
  const changes=[],dropped=[],warn=warnOf(pm);
  if(ch.type==='skip'&&!isOpt(pm0[i],S)){
    const late=!!(week&&week.late),id=pm0[i];let best=-1,bestC=Infinity,bestLong=false;
    for(let j=0;j<n;j++){
      if(j===i||pm[j]||days[j].d<today||(late&&days[j].d===today)||days[j].pmLock||K.has(am[j],'test'))continue;
      const a=pm.slice();a[j]=id;
      /* next to an endurance morning only when that morning is optional (the buffer: it can be kept short) */
      const lh=longHard(a,j);if(lh&&!isOpt(am[j],S))continue;
      const nb=newBreaks(a,pm);if(nb.some(b=>b.c>=COST.hardHard))continue;
      let c=Math.abs(j-i)+(lh?10:0);nb.forEach(b=>{c+=b.c;});if(j<i)c+=3; /* later in the week reads more natural than earlier */
      if(c<bestC){bestC=c;best=j;bestLong=lh;}
    }
    if(best>=0){pm[best]=id;changes.push({d:days[best].d,from:'',to:id,kind:'moved',slot:'pm',src:id,fromD:days[i].d,why:'moved from '+name(days[i].d)+(bestLong?', keep the morning short and easy':'')});}
    else dropped.push({id:id,d:days[i].d,opt:false,still:false});
  }
  return {ok:true,slot:'pm',pm:pm,direct:direct,changes:changes,dropped:dropped,warn:warn};
}
function rebalanceWeek(week,change,rules){
  rules=Object.assign({minRest:1,dayName:null,budget:400000},rules||{});
  const S=(week&&week.sessions)||{},days=(week&&week.days)||[],n=days.length;
  const today=(week&&week.today)||(days[0]&&days[0].d);
  const name=rules.dayName||(d=>DAY[dow(d)]);
  const fail=e=>({ok:false,err:e});
  const R=restId(S);
  const K=ruleKit(S),isRest=K.isRest,has=K.has;
  const opt=id=>isOpt(id,S);
  const title=id=>(S[id]&&shortTitle(S[id].t))||id;
  const ch=change||{};
  const ids=days.map(x=>x.id||R);
  const idx=d=>days.findIndex(x=>x.d===d);
  const i=idx(ch.d);
  if(i<0)return fail('That day is not in this week.');
  const locked=days.map((x,k)=>x.d<today||!!x.lock||has(ids[k],'test'));
  /* a past day of this week whose session was not done (days[].missed = its id; for the rules it is rest):
     it can be moved to today or later, or skipped (Audit 1 H1) */
  const pastOpen=days[i].d<today&&!days[i].lock&&days[i].missed&&S[days[i].missed]&&(ch.type==='move'||ch.type==='skip');
  if(pastOpen)ids[i]=days[i].missed;
  if(locked[i]&&!pastOpen)return fail(days[i].d>=today&&days[i].lockWhy||'This day is past, done or a test day.');
  const base=ids.slice(),fixed=locked.slice(),direct=[];
  let disp=null,dfrom=i,pulled=-1;
  if(ch.type==='swap'){
    if(!S[ch.id])return fail('Unknown session.');
    if(ch.id===ids[i])return fail('That is already the plan.');
    base[i]=ch.id;fixed[i]=true;
    direct.push({d:days[i].d,from:ids[i],to:ch.id,kind:'swap',why:isRest(ids[i])?'added':'swapped for '+title(ids[i])});
    if(!isRest(ids[i]))disp=ids[i];
    if(!isRest(ch.id))for(let j=i+1;j<n;j++){if(!fixed[j]&&days[j].d>=today&&base[j]===ch.id){pulled=j;break;}}
  }else if(ch.type==='skip'){
    if(isRest(ids[i]))return fail('Nothing to skip on this day.');
    base[i]=R;fixed[i]=true;disp=ids[i];
    direct.push({d:days[i].d,from:ids[i],to:R,kind:'skip',why:'skipped'});
  }else if(ch.type==='move'){
    const j=idx(ch.to);
    if(j<0||j===i)return fail('Pick another day of this week.');
    if(locked[j]||days[j].d<today)return fail(days[j].d>=today&&days[j].lockWhy||'That day is past, done or a test day.');
    if(isRest(ids[i]))return fail('Nothing to move on this day.');
    base[j]=ids[i];base[i]=R;fixed[j]=true;fixed[i]=days[i].d<=today;
    if(!isRest(ids[j])){disp=ids[j];dfrom=j;}
    /* toD / fromD: the two days of a move belong together (undone together, counted once in the review) */
    direct.push({d:days[i].d,from:ids[i],to:R,kind:'moveOut',toD:days[j].d,why:'moved to '+name(days[j].d)});
    direct.push({d:days[j].d,from:ids[j],to:ids[i],kind:'moveIn',fromD:days[i].d,why:'moved from '+name(days[i].d)});
  }else return fail('Unknown change.');

  const work=base.slice();if(pulled>=0)work[pulled]=R;
  const late=!!(week&&week.late);
  const free=[];for(let k=0;k<n;k++)if(!fixed[k]&&days[k].d>=today&&!(late&&days[k].d===today))free.push(k);
  const isFree=new Array(n).fill(false);free.forEach(k=>{isFree[k]=true;});
  const items=[];free.forEach(k=>{if(!isRest(work[k]))items.push({id:work[k],o:k});});
  if(disp)items.push({id:disp,o:dfrom,disp:true});
  const need=Math.min(rules.minRest,ids.filter(x=>isRest(x)||opt(x)).length);
  const place=(it,k)=>it.disp?COST.dispDay*Math.abs(k-it.o):(k===it.o?0:COST.moveBase+COST.moveDay*Math.abs(k-it.o));
  const drop=it=>opt(it.id)?0:S[it.id]&&S[it.id].k==='s'?COST.dropS:COST.dropC; /* optional sessions (Flex, weekend) are the buffer: dropping them is free */
  /* evening sessions (fixed) and the days around the week */
  const okId=K.okId,pms=days.map(x=>okId(x.pm)),ctx=K.ctx;
  const before=ctx(week&&week.prev),after=ctx(week&&week.next);
  const legsS=K.legsS,any=K.any,pair=K.pair,oneDay=K.oneDay;
  const exs=days.map(x=>(x.ex||[]).map(okId)); /* added sessions of the day (fixed, like the evening) */
  const dayL=(a,k)=>[a[k],pms[k]].concat(exs[k]).filter(x=>!isRest(x));
  /* rule breaks count only where a day is new (a deliberate plan stays as it is) and the pair touches a free or changed day */
  const breaks=a=>{
    const out=[],at=(k,list)=>list.forEach(b=>out.push({k:k,rule:b[0],why:b[1],c:COST[b[0]]}));
    for(let k=0;k+1<n;k++){
      if(a[k]===ids[k]&&a[k+1]===ids[k+1])continue;
      const o=[];pair(dayL(a,k),dayL(a,k+1),o);at(k,o);
    }
    if(n&&a[0]!==ids[0]){const o=[];pair(before,dayL(a,0),o);at(0,o);}
    if(n&&a[n-1]!==ids[n-1]){const o=[];pair(dayL(a,n-1),after,o);at(n-1,o);}
    for(let k=0;k<n;k++)if(a[k]!==ids[k]){const o=[];oneDay(dayL(a,k),o);at(k,o);}
    return out;
  };
  const weekCost=a=>{
    let c=0;breaks(a).forEach(b=>{c+=b.c;});
    for(let k=0;k<n;k++)if(isFree[k]&&isRest(ids[k])&&!isRest(a[k]))c+=COST.restTaken; /* a planned rest day stays rest if it can */
    const r=a.filter(x=>isRest(x)||opt(x)).length; /* an optional day counts as rest */if(r<need)c+=COST.noRest*(need-r);
    return c;
  };
  const variants=items.map(it=>{const v=[{id:it.id,easy:false}],e=easyOf(it.id,S);if(e)v.push({id:e,easy:true});return v;});
  const cur=work.slice(),used=new Array(items.length).fill(false),asg={};
  let best=null,bestC=Infinity,nodes=0;
  const minDrop=items.some(it=>opt(it.id))?0:Math.min(COST.dropS,COST.dropC);
  let left=items.length;
  const rec=(fi,acc)=>{
    /* lower bound: sessions that no longer fit into the days left are dropped */
    if(acc+Math.max(0,left-(free.length-fi))*minDrop>=bestC||++nodes>rules.budget)return;
    if(fi===free.length){
      let c=acc;items.forEach((it,q)=>{if(!used[q])c+=drop(it);});
      c+=weekCost(cur);
      if(c<bestC){bestC=c;best={ids:cur.slice(),asg:Object.assign({},asg)};}
      return;
    }
    const k=free[fi];
    const order=items.map((it,q)=>q).sort((a,b)=>(items[a].o===k?0:1)-(items[b].o===k?0:1)||place(items[a],k)-place(items[b],k));
    const tryItem=q=>{
      used[q]=true;left--;
      variants[q].forEach(v=>{cur[k]=v.id;asg[k]={q:q,easy:v.easy};rec(fi+1,acc+place(items[q],k)+(v.easy?COST.easy:0));});
      used[q]=false;left++;
    };
    if(items.some((it,q)=>!used[q]&&it.o===k)){order.forEach(q=>{if(!used[q]&&items[q].o===k)tryItem(q);});}
    cur[k]=isRest(work[k])?work[k]:R;asg[k]=null;rec(fi+1,acc); /* an empty day keeps its own rest (e.g. deload) */
    order.forEach(q=>{if(!used[q]&&items[q].o!==k)tryItem(q);});
    cur[k]=work[k];delete asg[k];
  };
  rec(0,0);
  if(!best)best={ids:work.slice(),asg:{}};
  const res=best.ids,placed={};
  Object.keys(best.asg).forEach(k=>{const a=best.asg[k];if(a)placed[a.q]=+k;});
  const reason=k=>{
    const why=[];
    const P=k>0?dayL(res,k-1):before,N=k+1<n?dayL(res,k+1):after;
    if(any(P,x=>has(x,'legs')))why.push('legs the day before');
    else if(any(P,x=>has(x,'hard')))why.push('hard day before');
    if(any(N,legsS))why.push('legs the day after');
    else if(any(N,x=>has(x,'hard')))why.push('hard day after');
    if(pms[k]&&has(pms[k],'hard'))why.push('hard session in the evening');
    return why.length?why.join(', '):'lighter week';
  };
  const changes=[];
  free.forEach(k=>{
    if(res[k]===base[k])return;
    const a=best.asg[k],d=days[k].d;
    if(a){
      const it=items[a.q],mv=it.o!==k,src=mv?'moved from '+name(days[it.o].d):'',fd=mv?{fromD:days[it.o].d}:{};
      if(a.easy)changes.push(Object.assign({d:d,from:base[k],to:res[k],kind:'easy',src:it.id,why:(src?src+', ':'')+'easier: '+reason(k)},fd));
      else changes.push(Object.assign({d:d,from:base[k],to:res[k],kind:'moved',src:it.id,why:src||'back to plan'},fd));
    }else{
      const q=items.findIndex(it=>it.o===k&&!it.disp);
      let why,td=null;
      if(k===pulled)why=title(base[k])+' done on '+name(days[i].d)+' instead';
      else if(q>=0&&placed[q]!=null){why=title(items[q].id)+' moved to '+name(days[placed[q]].d);td=days[placed[q]].d;}
      else if(q>=0)why=title(items[q].id)+' dropped this week';
      else why='rest';
      changes.push(Object.assign({d:d,from:base[k],to:R,kind:'rest',why:why},td?{toD:td}:{}));
    }
  });
  /* opt: an optional session (the buffer); still: the same session is still in the week (e.g. a second weekend day) */
  const dropped=items.filter((it,q)=>placed[q]==null).map(it=>({id:it.id,d:days[it.o].d,opt:opt(it.id),still:res.indexOf(it.id)>=0||pms.indexOf(it.id)>=0}));
  /* the same heads-up as for an evening change (from two hard days in a row on, Audit 1 M2), for the suggestion and for
     «Only this change» (warnBase, M3); plus a long session on a work-day morning (over 50 min, Mon–Fri, M15) */
  const longMorning=a=>{const o=[];for(let k=0;k<n;k++){const id=a[k];if(a[k]===ids[k]||isRest(id)||dow(days[k].d)>4)continue;
    const m=+(S[id]&&S[id].min)||0;if(m>50&&!S[id].opt)o.push({d:days[k].d,rule:'longMorning',why:'long session ('+m+' min) on a work-day morning'});}return o;};
  /* the last rest day of the week taken (50 agents #06): named on the day that lost it */
  const restLost=a=>{if(a.filter(x=>isRest(x)||opt(x)).length>=need)return [];let k=a.findIndex((x,i)=>isRest(ids[i])&&!isRest(x));if(k<0)k=0;return n?[{d:days[k].d,rule:'noRest',why:'no rest day left this week'}]:[];};
  const warnOf=a=>breaks(a).filter(b=>b.c>=COST.hardHard).map(b=>({d:days[b.k].d,rule:b.rule,why:b.why})).concat(longMorning(a),restLost(a));
  return {ok:true,base:base,result:res,direct:direct,changes:changes,dropped:dropped,warn:warnOf(res),warnBase:warnOf(base)};
}

const API={
  DEFAULT:DEFAULT,LEGACY:LEGACY,TAGS:TAGS,
  add:add,dow:dow,monday:monday,
  defaultPlan:defaultPlan,shortTitle:shortTitle,inferTags:inferTags,tagsOf:tagsOf,sport:sport,sessionsOf:sessionsOf,
  phaseAt:phaseAt,weekFor:weekFor,abOf:abOf,hasAB:hasAB,isoWeek:isoWeek,pmFor:pmFor,pmOf:pmOf,changePm:changePm,nowSlot:nowSlot,greeting:greeting,isOpt:isOpt,testOn:testOn,restId:restId,planAuto:planAuto,planFor:planFor,
  hasHistory:hasHistory,legacyPlan:legacyPlan,migrateState:migrateState,
  parsePlan:parsePlan,mergePlan:mergePlan,easyOf:easyOf,rebalanceWeek:rebalanceWeek,dayPlan:dayPlan,pushLine:pushLine
};
root.LDPlan=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window!=='undefined'?window:globalThis);
