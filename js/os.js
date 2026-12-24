/* Silas OS pages. Built like the big training apps: one headline, three dials, one panel per topic, lists instead of boxes.
   Today (dials, today's session with weather, coming up, morning brief), Plan (block, this week, tests),
   the top and bottom of Training (recent sessions, load) and Progress (trends you can open).
   Reads the Garmin / intervals.icu rows (garmin.js) and the app state; only the week arrows change ui. */
(function(){
'use strict';
const LD=window.LD;
if(!LD)return;
const esc=LD.esc;
const num=v=>(v==null||v===''||isNaN(+v))?null:+v;
/* Personal normal ranges (from the morning check-ins in the Claude project) */
/* Personal normal ranges live in the private app data (state.custom.normal, sent from Claude),
   never in this public code. Without them: the middle of the last 60 days. */
function normalRange(){
  const c=(LD.state.custom||{}).normal;
  if(c&&Array.isArray(c.rhr)&&Array.isArray(c.hrv))return c;
  const t=LD.T(),h=baseline('hrv',t),r=baseline('rhr',t);
  if(h.m==null||r.m==null||!h.s||!r.s||h.n<14)return null;
  return {rhr:[Math.round(r.m-r.s/2),Math.round(r.m+r.s/2)],hrv:[Math.round(h.m-h.s/2),Math.round(h.m+h.s/2)],auto:1};
}
const TESTS={K5:'5 km test',FTP:'FTP test',R800:'6 × 800 m',VO4:'4 × 4 min VO₂'};
const DAYN=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const WDAY=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const pd=s=>new Date(s+'T12:00:00');
const dw=s=>(pd(s).getDay()+6)%7;
const isoWeek=s=>{const d=pd(s);d.setDate(d.getDate()+3-(d.getDay()+6)%7);const w1=new Date(d.getFullYear(),0,4);return 1+Math.round(((d-w1)/864e5-3+(w1.getDay()+6)%7)/7);};
const longDate=s=>WDAY[dw(s)]+' · '+pd(s).getDate()+' '+MON[pd(s).getMonth()];

function rows(){try{return (window.LDGarmin&&window.LDGarmin.rows&&window.LDGarmin.rows())||{};}catch(e){return {};}}
function series(key,days,end){
  const r=rows(),out=[],t=end||LD.T();
  for(let i=days-1;i>=0;i--){const d=LD.add(t,-i),v=num((r[d]||{})[key]);out.push({d:d,v:v});}
  return out;
}
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
function sd(a){const m=mean(a);return a.length>1?Math.sqrt(a.reduce((x,y)=>x+(y-m)*(y-m),0)/(a.length-1)):null;}
const baseline=(key,t)=>window.LDAmpel.baseline(rows(),key,t); // js/ampel.js, shared with the push function
/* the newest morning: today (any of HRV, resting HR, sleep), else yesterday (the watch may not have synced yet).
   Yesterday's values are only shown as such: they never give today's verdict (see assess). */
const hasNight=x=>!!x&&(num(x.hrv)!=null||num(x.rhr)!=null||num(x.sleep_h)!=null||num(x.sleep_score)!=null);
function morning(t){
  const r=rows();
  if(hasNight(r[t]))return {d:t,x:r[t]};
  const y=r[LD.add(t,-1)];
  return y&&(num(y.hrv)!=null||num(y.rhr)!=null)?{d:LD.add(t,-1),x:y}:null;
}
/* intervals.icu sleep quality: 1 is the best, 4 the worst (Audit 4), so it is shown as a word, not "1 / 4" */
const SLEEPQ={1:'Great',2:'Good',3:'Average',4:'Poor'};
/* when the brief was made, in local time ("Wed 23 Dec · 04:52"), and "outdated" after 30 h (the Action often runs late) */
function briefAt(iso,now){
  const g=new Date(iso);if(isNaN(g))return '';
  const p=n=>String(n).padStart(2,'0'),day=g.getFullYear()+'-'+p(g.getMonth()+1)+'-'+p(g.getDate());
  return LD.fmtS(day)+' · '+p(g.getHours())+':'+p(g.getMinutes())+((now||Date.now())-g>30*3600e3?' · outdated':'');
}
/* how long ago an ISO time was, in words ("12 min ago", "5 h ago", "3 days ago"); '' when unknown */
function agoText(iso,now){
  const ms=(now||Date.now())-Date.parse(iso||'');if(!isFinite(ms))return '';
  const m=Math.max(0,Math.round(ms/60000));
  return m<60?m+' min ago':m<48*60?Math.round(m/60)+' h ago':Math.round(m/1440)+' days ago';
}
/* how fresh the watch data is (Audit 4): the import time next to "Watch data from …", and a warning when the newest
   watch day is older than yesterday, the import has not written for 24 h, loading failed, or workouts come without details */
function freshness(t,now){
  const G=window.LDGarmin,s=G&&G.status?G.status():null;
  if(!s||(!s.last&&!s.imp&&!s.err))return {note:'',warn:''};
  const ago=agoText(s.imp,now),old=s.imp&&(now||Date.now())-Date.parse(s.imp)>24*3600e3,gap=s.last&&s.last<LD.add(t,-1),w=[];
  if(gap||old)w.push((s.last?'No new watch data since '+LD.fmtS(LD.add(s.last,1)):'No watch data')+(ago?' · last import '+ago:'')+'. Open Garmin Connect to sync the watch; if that does not help, the import is stuck (GitHub Action, Settings → Garmin).');
  if(s.shellSince)w.push('Watch details are missing since '+LD.fmtS(s.shellSince)+': workouts arrive without time or heart rate.');
  if(s.err)w.push('Last load failed: '+s.err);
  return {note:ago?'import '+ago:'',warn:w.join(' ')};
}
/* what is missing today for a verdict: '' or e.g. 'HRV missing today' */
function missingToday(x){
  const m=[num(x.hrv)==null?'HRV':null,num(x.rhr)==null?'resting HR':null].filter(Boolean);
  return m.length?m.join(' and ')+' missing today':'';
}
/* the 60-day baseline and its spread (SD); no verdict under 14 days of data */
function ampelFor(x,t){return window.LDAmpel.ampelFor(rows(),x,t||LD.T());}
/* the verdict of the day (js/ampel.js verdict, shared with the push function): last night against the 7-day trend.
   The old readiness number 0–100 (ring and curve) is gone (decision Silas 23.12.): its weights were set by hand and it
   could say 24 on a green day. */
function verdictFor(x,t){return window.LDAmpel.verdict(rows(),x,t||LD.T());}
/* HRV over the 7 nights up to day t as the trend counts it (mean of ln HRV, back in ms); null under TREND_MIN nights */
function hrv7(t,r){
  r=r||rows();const v=[],S=window.LDAmpel.START;
  for(let i=0;i<S.TREND_DAYS;i++){const q=num((r[LD.add(t,-i)]||{}).hrv);if(q>0)v.push(Math.log(q));}
  return v.length>=S.TREND_MIN?Math.exp(mean(v)):null;
}
const ADVICE={
  sick:['Rest today.','You feel ill: no hard training. A walk is fine; below the neck (fever, chest, body aches) means full rest.'],
  go:['Go.','Nothing stands out: last night and your week are fine. Train as planned.'],
  ok:['Go.','Nothing stands out last night. Train as planned.'],
  night:['One bad night.','Your 7-day HRV is still normal. Train as planned, let your first set decide.'],
  slide:['Sliding for days.','Last night looks fine, but your 7-day HRV is below your range. Cut one set per exercise today.'],
  back:['Back off.','Last night and your week are both low. Easy 30 min or rest.'],
  poor:['Poor night.','Easy 30 min or a rest day. No intervals, no heavy sets.'],
  tired:['You feel tired.','Keep the plan, drop one set per exercise or do 4 instead of 5 intervals.']
};
/* what made the night or the week low, said with the value that did it */
const WHY={sleep:'Sleep score under 50 last night.',hrv:'HRV well below your normal last night.',rhr:'Resting HR well above your normal last night.',trend:'7-day HRV below your range.'};
const trendLine=V=>!V?'':V.trend.low==null?'Not enough nights for a trend ('+V.trend.n+' of '+V.trend.of+').':'Based on '+V.trend.n+' of '+V.trend.of+' nights.';
/* on a rest day the second line must not talk about sets and intervals (by colour) */
const ADVICE_REST={sick:ADVICE.sick[1],green:'Rest day. Walk, stretch, sleep well.',yellow:'Rest day. Good timing: walk, eat well, sleep early.',red:'Rest day. Exactly right today: sleep, walk, no extra training.'};
/* one verdict for every page (Today, Progress, the HRV dial): a = colour (green / yellow / red / sick) for the rest of
   the app, v = the verdict (ADVICE), V = night, trend and why; plus where HRV and resting HR are against the normal range.
   Only from today's values: before the watch has synced, there is no verdict and no offer (stale) */
function assess(t){
  const m=morning(t),stale=!!m&&m.d!==t,x=m&&!stale?m.x:{},ci=checkin(t);
  const V=m&&!stale?verdictFor(x,t):null;
  let a=V?V.a:null,v=V?V.v:null;
  /* «Tired» in the check-in (or an old feeling of 1–3 of 10) is never green */
  if(a==='green'&&ci&&(ci.tag==='tired'||(!ci.tag&&ci.feel!=null&&ci.feel<=3))){a='yellow';v='tired';}
  if(ci&&ci.sick){a='sick';v='sick';}
  const miss=m&&!stale&&!a?missingToday(x):'';
  const N=normalRange(),hrv=num(x.hrv),rhr=num(x.rhr),parts=[];let out=0;
  /* «a bit»: outside the range (± 0.5 spreads) but not past the red limit of the verdict (1.5 spreads = one width further) */
  const how=(v,r)=>Math.max(r[0]-v,v-r[1])<(r[1]-r[0])?'a bit ':'';
  const cmp=(v,r,lab,unit)=>{if(v==null||!r)return;if(v<r[0]){parts.push(lab+' '+v+' '+how(v,r)+'below normal');out++;}else if(v>r[1]){parts.push(lab+' '+v+' '+how(v,r)+'above normal');out++;}else parts.push(lab+' '+v+' '+unit+' in range');};
  if(N){cmp(hrv,N.hrv,'HRV','ms');cmp(rhr,N.rhr,'Resting HR','bpm');}
  return {a:a,v:v,V:V,m:m,x:x,ci:ci,N:N,range:parts.join(' · '),out:out,stale:stale,miss:miss};
}
function fmtH(h){if(h==null)return '–';const m=Math.round(h*60);return Math.floor(m/60)+'h '+String(m%60).padStart(2,'0');}

/* ---------- charts: thin white marks on glass ---------- */
function ringSvg(f,label,col,w){
  w=w||140;const r=w/2-9,c=2*Math.PI*r;f=f==null?0:Math.max(0,Math.min(1,f));
  return '<svg width="'+w+'" height="'+w+'" viewBox="0 0 '+w+' '+w+'" role="img" aria-label="'+esc(label)+'"><circle cx="'+w/2+'" cy="'+w/2+'" r="'+r+'" fill="none" stroke="var(--os-track)" stroke-width="7"/><circle cx="'+w/2+'" cy="'+w/2+'" r="'+r+'" fill="none" stroke="'+(col||'var(--os-ink)')+'" stroke-width="7" stroke-linecap="round" stroke-dasharray="'+(c*f).toFixed(1)+' '+c.toFixed(1)+'" transform="rotate(-90 '+w/2+' '+w/2+')"/></svg>';
}
/* chart width in viewBox units: on phones about the real width of the panel, so 12 px text stays 12 px (a 640 wide
   chart squeezed to 310 px made it 5 px); larger screens scale down to 12 px in fitCharts (js/app.js) */
const cw=w=>window.innerWidth<900?Math.max(240,Math.min(w,(window.innerWidth||390)-76)):w;
/* an axis number: whole numbers for wide ranges, one decimal for narrow ones (sleep 7.2–7.9 h, weight) */
const axisFmt=span=>v=>span<4?String(Math.round(v*10)/10):String(Math.round(v));
function lineSvg(sets,o){
  o=o||{};
  const full=o.dates!==false,W=full?cw(o.w||260):(o.w||260),H=o.h||110,L=o.axis===false?4:(o.fy?40:30),R=8,Tp=10,B=full?22:6;
  const all=[].concat.apply([],sets.map(s=>s.pts.filter(p=>p.v!=null)));
  if(all.length<2)return empty('Not enough data yet.');
  let lo=Math.min.apply(null,all.map(p=>p.v)),hi=Math.max.apply(null,all.map(p=>p.v));
  if(o.band){lo=Math.min(lo,o.band[0]);hi=Math.max(hi,o.band[1]);}
  const span=hi-lo,fy=o.fy||axisFmt(span),unit=o.unit||'';
  const pad=span*.18||1;lo-=pad;hi+=pad;
  /* o.invert: the smaller value on top (a faster pace), as in the pace curve */
  const n=sets[0].pts.length,x=i=>L+(W-L-R)*i/Math.max(1,n-1),y=v=>{const f=(v-lo)/(hi-lo);return Tp+(H-Tp-B)*(o.invert?f:1-f);};
  let s='<svg class="os-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(o.label||'')+'">';
  if(o.band)s+='<rect x="'+L+'" width="'+(W-L-R)+'" y="'+Math.min(y(o.band[0]),y(o.band[1])).toFixed(1)+'" height="'+Math.max(1,Math.abs(y(o.band[0])-y(o.band[1]))).toFixed(1)+'" fill="var(--os-ink)" opacity=".08" rx="3"/>';
  if(o.axis!==false)[lo+pad,(lo+hi)/2,hi-pad].forEach(v=>{s+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(v).toFixed(1)+'" y2="'+y(v).toFixed(1)+'" class="os-grid"/><text x="'+(L-6)+'" y="'+(y(v)+4).toFixed(1)+'" text-anchor="end">'+esc(fy(v))+'</text>';});
  if(full)s+='<text x="'+L+'" y="'+(H-4)+'">'+esc(LD.fmtS(sets[0].pts[0].d))+'</text><text x="'+(W-R)+'" y="'+(H-4)+'" text-anchor="end">'+esc(LD.fmtS(sets[0].pts[n-1].d))+'</text>';
  sets.forEach((st,k)=>{
    let path='',pen=false;
    st.pts.forEach((p,i)=>{if(p.v==null){if(!o.connect)pen=false;return;}path+=(pen?'L':'M')+x(i).toFixed(1)+' '+y(p.v).toFixed(1)+' ';pen=true;});
    s+='<path d="'+path+'" fill="none" stroke="'+(st.col||'var(--os-ink)')+'" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"'+(st.dash?' stroke-dasharray="4 4"':'')+'/>';
    if(k===0){const vs=st.pts.map((p,i)=>({p:p,i:i})).filter(q=>q.p.v!=null),lq=vs[vs.length-1];if(!lq)return;
      s+='<circle cx="'+x(lq.i).toFixed(1)+'" cy="'+y(lq.p.v).toFixed(1)+'" r="3.5" fill="'+(st.col||'var(--os-ink)')+'" stroke="var(--os-ring)" stroke-width="2"/>';}
  });
  /* tap, hover or arrow keys: date and value of each day with data (js/app.js chartPick) */
  if(full){const step=(W-L-R)/Math.max(1,n-1),tf=o.ft||fy;
    for(let i=0;i<n;i++){const vals=sets.map(st=>({st:st,v:st.pts[i]&&st.pts[i].v})).filter(q=>q.v!=null);if(!vals.length)continue;
      const tip=LD.fmtD(sets[0].pts[i].d)+' · '+vals.map(q=>(q.st.name?q.st.name+' ':'')+tf(q.v)+unit).join(' · ');
      s+='<g class="os-hit" data-tip="'+esc(tip)+'"><rect x="'+Math.max(0,x(i)-step/2).toFixed(1)+'" y="0" width="'+Math.max(6,step).toFixed(1)+'" height="'+H+'" fill="transparent"/><circle class="os-mk" cx="'+x(i).toFixed(1)+'" cy="'+y(vals[0].v).toFixed(1)+'" r="4.5"/></g>';}
    return LD.chartWrap(s+'</svg>',o.label);}
  return s+'</svg>';
}
function barsSvg(items,o){
  o=o||{};
  const W=cw(o.w||260),H=o.h||96,B=22,Tp=6,n=items.length,gap=n>10?4:Math.min(10,W/n/4),bw=(W-gap*(n-1))/n;
  const mx=Math.max(o.min||1,Math.max.apply(null,items.map(i=>i.v||0)));
  const y=v=>Tp+(H-Tp-B)*(1-v/mx);
  /* o.every: only every n-th label (and the last); narrow phones show fewer labels so they do not run into each other */
  const every=o.every||(W/n<34?Math.ceil(34/(W/n)):1);
  let s='<svg class="os-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(o.label||'')+'">';
  if(o.ref!=null&&o.ref<=mx)s+='<line x1="0" x2="'+W+'" y1="'+y(o.ref).toFixed(1)+'" y2="'+y(o.ref).toFixed(1)+'" stroke="var(--os-ink)" stroke-dasharray="2 5" opacity=".45"/>';
  items.forEach((it,i)=>{
    const x0=i*(bw+gap),v=it.v||0,top=y(v);
    s+='<g class="os-hit" data-tip="'+esc(it.tip||'')+'"><rect x="'+x0.toFixed(1)+'" y="0" width="'+bw.toFixed(1)+'" height="'+(H-B)+'" fill="transparent"/><rect class="os-bar" x="'+x0.toFixed(1)+'" y="'+(v?top:H-B-4).toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+(v?Math.max(4,H-B-top):4).toFixed(1)+'" rx="'+Math.min(6,bw/2).toFixed(1)+'" fill="var(--os-ink)" opacity="'+(v?(it.dim?.38:.92):.18)+'"><title>'+esc(it.tip||'')+'</title></rect></g>';
    if(it.l&&i%every===(n-1)%every)s+='<text x="'+(x0+bw/2).toFixed(1)+'" y="'+(H-4)+'" text-anchor="middle">'+esc(it.l)+'</text>';
  });
  return LD.chartWrap(s+'</svg>',o.label);
}

/* ---------- training data ---------- */
const KIND_COL={Strength:'#eef1f6',Run:'#8fb8ff',Ride:'#7fd6c2',Other:'#f2b38c'};
function kindOf(z){
  if(z.type!=='cardio')return 'Strength';
  const k=String(z.kind||'');
  return /run|lauf/i.test(k)?'Run':/ride|bike|zwift|rad|cycl/i.test(k)?'Ride':'Other';
}
/* a strength day without Finish: first to last set (as Finish counts it), else 50 min (50 agents #45) */
function sessMin(z){
  if(z.type==='cardio')return num(z.min)||0;
  const m=num(z.min);if(m)return m;
  if(z.start&&z.last&&z.date<LD.T()){const d=Math.round((z.last-z.start)/60000);if(d>=5&&d<=240)return d;}
  return 50;
}
/* Strength sessions the watch recorded (Garmin → intervals.icu). They count as done on days without sets logged in the app. */
/* an activity counts as deleted when any id of it is (the same workout can come from two sources, js/watch.js dedupe) */
const idsOf=a=>(a.ids||[a.id]).map(String),gone=(a,gd)=>idsOf(a).some(i=>gd[i]);
function watchLifts(from,to){
  const r=rows(),out=[],gd=LD.state.gdel||{};
  Object.keys(r).forEach(d=>{if(d<from||d>to)return;(r[d].activities||[]).forEach(a=>{
    if(window.LDWatch.sportOfActivity(a.type)==='strength'&&!gone(a,gd))out.push({id:'w'+a.id,gid:String(a.id),date:d,type:'watch',watch:1,min:num(a.min)!=null?Math.round(a.min):null,hr:num(a.hr)!=null?Math.round(a.hr):null,load:num(a.load)});});});
  return out;
}
function done(from,to){
  const own=LD.state.sessions.filter(z=>z.date>=from&&z.date<=to&&LD.sessHasData(z));
  const lifted=new Set(own.filter(z=>z.type!=='cardio').map(z=>z.date));
  return own.concat(watchLifts(from,to).filter(z=>!lifted.has(z.date))).sort((a,b)=>a.date<b.date?1:a.date>b.date?-1:0);
}
function weekMinutes(m){
  return LD.weekDays(m).map((d,i)=>{
    const v=done(d,d).reduce((a,z)=>a+sessMin(z),0);
    return {l:DAYN[i].slice(0,1),v:v,d:d,tip:DAYN[i]+' · '+v+' min'};
  });
}
/* a test: a known test session (TESTS) or a test day of state.plan.tests (tag test) */
function testName(p){return p?(TESTS[p.id]||((p.tags||[]).indexOf('test')>=0?p.t:null)):null;}
function nextTests(t,n){
  const out=[];
  for(let i=0;i<=150&&out.length<(n||2);i++){const d=LD.add(t,i),p=LD.planFor(d),nm=testName(p);if(nm)out.push({d:d,n:nm,p:p,in:i});}
  return out;
}
function sessTitle(z){
  if(z.watch)return 'Strength (watch)';
  if(z.type==='cardio')return z.kind||'Cardio';
  return (LD.TNAME&&LD.TNAME[z.type])||z.type;
}
/* the name of a logged session as the plan calls it ("Upper body A"), else the short title */
const logName=z=>z.type!=='cardio'&&!z.watch&&LD.PT&&LD.PT[z.type]?LD.planName(LD.PT[z.type]):sessTitle(z);
function sessMeta(z){
  if(z.watch)return [z.min?z.min+' min':null,z.hr?z.hr+' bpm':null,'sets not logged'].filter(Boolean).join(' · ');
  if(z.type==='cardio')return [z.dist?z.dist+' km':null,z.min?z.min+' min':null,z.hr?z.hr+' bpm':null,z.w?z.w+' W':null].filter(Boolean).join(' · ');
  const ex=LD.EXALL||{},ids=Object.keys(z.sets||{}).filter(k=>(z.sets[k]||[]).some(x=>x&&x.reps!=null));
  return ids.length+' exercises · '+ids.reduce((a,k)=>a+z.sets[k].filter(x=>x&&x.reps!=null).length,0)+' sets';
}
const ICO={Strength:'<path d="M3 8v4M6 6v8M14 6v8M17 8v4M6 10h8"/>',Run:'<circle cx="12" cy="4" r="1.6"/><path d="M9 18l2-5 3 2 1 4M11 13l1-5-3 1-2 3M12 8l3 3 2-1"/>',Ride:'<circle cx="5" cy="14" r="3"/><circle cx="15" cy="14" r="3"/><path d="M5 14l3-6h5l2 6M8 8l2 6h5"/>',Other:'<circle cx="10" cy="10" r="6"/><path d="M10 7v3l2 2"/>'};
const ico=k=>'<span class="os-ico" aria-hidden="true"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'+(ICO[k]||ICO.Other)+'</svg></span>';
function typeOf(p){
  if(!p||p.k==='r')return {t:'Rest',c:'rest'};
  if(TESTS[p.id])return {t:'Test',c:'test'};
  if(p.k==='s')return {t:'Lift',c:'lift'};
  const sp=window.LDPlan.sport(p.id,p); /* one rule for the sport (js/plan.js): a "ride, run or ski" choice is Endurance */
  if(sp==='run')return {t:'Run',c:'run'};
  if(sp==='bike')return {t:'Bike',c:'bike'};
  return {t:/long|endurance|ski|ausdauer/i.test((p.t||'')+' '+(p.id||''))?'Endurance':'Cardio',c:'endu'};
}

/* ---------- layout pieces: few surfaces, clear hierarchy (Whoop / Oura / Apple Fitness / Hevy) ---------- */
function hero(kick,title,dim,sub,act){
  return '<header class="os-hero"><div class="os-hl"><div class="os-kick">'+kick+'</div><h1 class="os-title">'+title+(dim?' <span>'+dim+'</span>':'')+'</h1>'
    /* the separator ends the item before, so a wrapped line never starts with «·» (at most it ends with one) */
    +(sub&&sub.filter(Boolean).length?'<div class="os-sub">'+sub.filter(Boolean).map((x,i,L)=>'<span>'+x+(i<L.length-1?'<i aria-hidden="true">·</i>':'')+'</span>').join('')+'</div>':'')+'</div>'
    +(act?'<div class="os-act">'+act+'</div>':'')+'</header>';
}
const sec=(title,body,right,cls)=>'<section class="os-sec'+(cls?' '+cls:'')+'"><div class="os-sh"><h2 class="os-h2">'+title+'</h2>'+(right||'')+'</div>'+body+'</section>';
const empty=t=>'<p class="os-empty">'+t+'</p>';
const COLS={green:'#8fe3b0',yellow:'#f4cf7a',red:'#ff9a8f'};
function dial(f,val,unit,lab,sub,col,act){
  return '<button class="os-dial" '+(act||'')+'><span class="os-dr">'+ringSvg(f,lab+' '+val,col)+'<span class="c"><b>'+val+'</b>'+(unit?'<small>'+unit+'</small>':'')+'</span></span><span class="os-dl">'+lab+'</span><span class="os-ds">'+sub+'</span></button>';
}
function row(left,right,sub,cls,attrs){
  return '<div class="os-r'+(cls?' '+cls:'')+'"'+(attrs||'')+'><span class="os-rl">'+left+(sub?'<small>'+sub+'</small>':'')+'</span><span class="os-rr">'+right+'</span></div>';
}

/* ================= TODAY ================= */
/* red or yellow light: the day's morning session can be made easier with one tap (existing modes, with Undo); never automatic */
/* the session the offer is for: the hardest open one of the day, morning or evening (Audit 1 M7); a done morning
   leaves the evening (Spec 1) */
function hardestOpen(t,sls){
  const W=sl=>{const tg=sl.p.tags||[];return (tg.indexOf('hard')>=0?3:0)+(sl.p.k==='s'&&tg.indexOf('legs')>=0?2:sl.p.k==='s'?1:0)+planMins(sl.p)/1000;};
  return sls.filter(q=>(q.key==='main'||q.key==='pm')&&q.p.k!=='r'&&!isDone(t,q)).sort((x,y)=>W(y)-W(x))[0]||null;
}
/* v: the verdict. Back off / poor night: Easy or Rest; sliding or tired: Short; one bad night: train as planned, no offer */
function ampelOffer(t,v,sls){
  const a=v==='back'||v==='poor'?'red':v==='slide'||v==='tired'?'yellow':null;
  if(!a)return '';
  const sl=hardestOpen(t,sls);
  if(!sl)return '';
  const md=slotMode(t,sl),ev=sl.key==='pm'?' tonight':' today';
  if(md)return '<div class="os-ao"><span class="os-muted">'+(a==='yellow'&&md==='short'?'Shorter session'+ev+', as you are a bit tired.':esc(MODE[md])+' is on'+ev+'.')+'</span><span class="os-aob"><button class="btn ghost" data-a="osModeOff" data-k="'+sl.key+'">Turn off</button></span></div>'; /* back to the full session in one tap (50 agents #04) */
  const b=(v,l)=>'<button class="btn ghost" data-a="osAmpel" data-v="'+v+'" data-k="'+sl.key+'">'+l+'</button>';
  return '<div class="os-ao"><span class="os-muted">'+(a==='red'?'Recovery is low. Make '+esc(LD.planName(sl.p))+' easier?':(v==='slide'?'Your week is low. Shorten ':'A bit tired. Shorten ')+esc(LD.planName(sl.p))+'?')+'</span><span class="os-aob">'+(a==='red'?b('easy','Easy')+b('rest','Rest'):b('short','Short'))+'</span></div>';
}
/* «Something hurts» in the check-in: the hardest open session can be made easy with one tap; nothing changes by itself */
function painOffer(t,ci,sls){
  if(!ci||!ci.pain||ci.sick)return '';
  const sl=hardestOpen(t,sls);if(!sl||slotMode(t,sl))return '';
  return '<div class="os-ao"><span class="os-muted">'+esc(PAIN_AREAS[ci.pain]||'Something')+' hurts. Make '+esc(LD.planName(sl.p))+' easy? Stop if it gets worse.</span><span class="os-aob"><button class="btn ghost" data-a="osAmpel" data-v="easy" data-k="'+sl.key+'">Easy</button></span></div>';
}
function today(){
  const t=LD.T(),A=assess(t),m=A.m,x=A.x,ci=A.ci,a=A.a,V=A.V;
  const hrv=num(x.hrv),rhr=num(x.rhr),sl=num(x.sleep_h),ss=num(x.sleep_score);
  const B=window.LDBrief,p=LD.planFor(t),ty=typeOf(p),tests=nextTests(t,1);
  const mon=LD.monday(t),wk=weekMinutes(mon),tot=wk.reduce((s,i)=>s+i.v,0);
  const WS=weekStats(mon),planned=WS.mins;
  const sl0=slots(t),restDay=!sl0.some(sl=>sl.p.k!=='r'),P=window.LDPlan,hmNow=String(new Date().toTimeString()).slice(0,5);
  /* one verdict, no number: last night against the week (js/ampel.js verdict), with the data it stands on */
  const adv=A.v?ADVICE[A.v]:null;
  let h=hero(longDate(t)+' · Week '+isoWeek(t),
    adv?adv[0]:A.stale?'Waiting for last night’s data.':P.greeting(hmNow),
    a?'':A.stale?'No verdict until the watch has synced.':A.miss?esc(A.miss)+', so no verdict.':m?'Your normal ranges show up after 14 days of data.':'No recovery data yet.',
    [adv?(restDay?ADVICE_REST[a]:adv[1]):A.stale?'Newest watch data: '+esc(LD.fmtD(m.d))+'. Open the Garmin app to sync.':A.miss?'HRV, resting HR and sleep are below.':'Wear the watch tonight, then the verdict shows up here.',
     V&&V.why&&V.why!=='trend'&&A.v!=='sick'?WHY[V.why]:null,V&&A.v!=='sick'?trendLine(V):null,A.out?esc(A.range):null,ciLine(ci)],null);
  // Now: a running workout first, else the next open session with its one main action, and how fresh the watch data is
  /* by the clock: a morning session that is over (not logged) gives way to the evening one and shows as "not logged" */
  const NS=P.nowSlot(sl0.map(sl=>({key:sl.key,at:sl.at,mins:planMins(sl.p),done:isDone(t,sl),rest:sl.p.k==='r',sl:sl})),hmNow);
  const nxt=NS.next&&NS.next.sl,miss=NS.missed.map(x=>x.sl),run=LD.activeWorkout&&LD.activeWorkout();
  const missHtml=miss.map(sl=>'<span class="os-nowm"><span>'+esc(LD.planName(sl.p))+(sl.at?' · '+esc(sl.at):'')+' · not logged</span>'
    +(sl.p.k==='s'?'<button class="os-link" data-a="nav" data-id="train">Log</button>':'<button class="os-link" data-a="osDone" data-d="'+t+'" data-k="'+sl.key+'">Done</button>')
    +'<button class="os-link" data-a="osSheet" data-t="adjust" data-d="'+t+'" data-k="'+(sl.key==='pm'?'pm':'main')+'">Move</button></span>').join('');
  /* what was done today: logged sessions and watch activities, with name and length */
  const dnList=done(t,t).filter(z=>!(z.type==='cardio'&&z.gid)).map(z=>logName(z)+' ✓'+(z.min?' · '+z.min+' min':'')+(z.type!=='cardio'&&!z.watch?' · '+sessMeta(z).split(' · ')[1]:''))
    .concat(acts(t).map(a=>actName(a)+' ✓ · '+hm(a.min)+(a.km?' · '+LD.r1(a.km)+' km':'')))
    /* a session ticked off by hand (Done, no log or watch activity) counts too */
    .concat(sl0.filter(sl=>sl.p.k!=='r'&&!autoDone(t,sl)&&(dayOf(t).done||{})[sl.key]).map(sl=>LD.planName(sl.p)+' ✓'));
  const FR=freshness(t);let aoNow='';
  h+='<section class="os-nowb" aria-label="Now"><div class="os-nowl"><span class="os-nowt">Now</span><span class="os-muted">'+(m?'Watch data from '+(m.d===t?'today':esc(LD.fmtD(m.d))):'No watch data yet')+(FR.note?' · '+esc(FR.note):'')+'</span></div>';
  if(FR.warn)h+='<div class="os-nowms os-fresh"><span class="os-nowm"><span style="color:var(--warn)">'+esc(FR.warn)+'</span><button class="os-link" data-a="osRefresh">Check now</button></span></div>';
  if(run){const ns=Object.keys(run.sets||{}).reduce((s,k)=>s+(run.sets[k]||[]).filter(q=>q&&q.reps!=null).length,0),rl=LD.restLeft?LD.restLeft():0;
    h+='<div class="os-nowr"><div><b>Workout running · '+esc(LD.PT[run.type]?LD.planName(LD.PT[run.type]):(LD.TNAME[run.type]||'Strength'))+'</b><small>'+ns+' set'+(ns===1?'':'s')+' logged'+(rl?' · rest '+LD.fmtT(rl):'')+'</small></div><button class="btn os-go" data-a="nav" data-id="train">Back to log <span aria-hidden="true">→</span></button></div>';}
  else if(nxt){const q=typeOf(nxt.p),mn=slotMins(t,nxt),md=slotMode(t,nxt),sa=nxt.key==='main'||nxt.key==='pm'?' data-slot="'+nxt.key+'"':'';
    /* red or yellow: the offer (Easy / Rest / Short) sits in the Now card, Start steps back to a plain button (Audit 2 #11) */
    /* Easy / Short: the shortened minutes and the mode; ill: Start is no gold button (50 agents #01) */
    aoNow=ampelOffer(t,A.v,sl0)||painOffer(t,ci,sl0);const ask=aoNow.indexOf('data-a="osAmpel"')>=0||a==='sick',cls=ask?'btn ghost':'btn os-go';
    const go='<button class="'+cls+'" data-a="nav" data-id="train"'+sa+'>'+(nxt.p.k==='s'?'Start':'Open')+' <span aria-hidden="true">→</span></button>';
    h+='<div class="os-nowr"><div><b>'+(nxt.key==='pm'?'Tonight · ':'')+esc(LD.planName(nxt.p))+'</b><small>'+(nxt.at?esc(nxt.at)+' · ':'')+q.t+(mn?' · '+mn+' min':'')+(md&&MODE[md]?' · '+esc(MODE[md]):'')+'</small></div>'+go+'</div>'+aoNow;}
  else h+='<div class="os-nowr"><div><b>'+(miss.length?'Not logged yet':dnList.length?'Done for today':restDay&&sl0.length?'Nothing planned today':sl0.length?'Done for today':'Skipped today')+'</b><small>'
    +(dnList.length?esc(dnList.join(' · ')):miss.length?'Log it if you trained, or move it.':restDay&&sl0.length?'Walk, stretch, sleep early.':sl0.length?'Nothing else planned.':'Nothing to catch up.')+'</small></div></div>';
  if(!run&&nxt&&dnList.length)h+='<div class="os-nowd">'+esc(dnList.join(' · '))+'</div>';
  if(!run&&miss.length)h+='<div class="os-nowms">'+missHtml+'</div>';
  /* yesterday's session that was not done (same week): move it to a free day or let it go (Audit 1 H1) */
  {const y=LD.add(t,-1),ym=missedSlots(y);if(ym.length)h+='<div class="os-nowms">'+ym.map(sl=>'<span class="os-nowm"><span>Yesterday: '+esc(LD.planName(sl.p))+' · not logged</span>'
    +'<button class="os-link" data-a="osSheet" data-t="adjust" data-d="'+y+'" data-k="'+sl.key+'">Move or skip</button></span>').join('')+'</div>';}
  h+='</section>';
  if(window.LDSync&&window.LDSync.signedOutHint)h+=window.LDSync.signedOutHint(); /* e.g. the session expired */
  const wxc=wxCard(t,new Date());
  h+=ciCard(t,A)+lightsCard(t,new Date())+wxc;
  if(new Date().getHours()<12&&!window.LDReview.hasWeightThisWeek(LD.state.weights,t)&&LD.state.settings.wDismiss!==mon)h+='<div class="os-wq"><label for="os-wq-i"><b>Weight</b><small>None logged this week. Fasted, if you can.</small></label><input class="in" id="os-wq-i" inputmode="decimal" placeholder="kg" aria-label="Weight in kg"><button class="btn" data-a="osWSave">Save</button><button class="os-link" data-a="osWSkip">Not now</button></div>';
  // three dials
  h+='<div class="os-dials">'
    /* HRV over 7 nights (no score, no filled ring): the value the trend uses, last night and resting HR under it */
    +dial(0,hrv7(LD.add(t,-1))!=null?Math.round(hrv7(LD.add(t,-1))):'–','ms','HRV · 7 days',m?'last '+(hrv!=null?hrv:'–')+' · RHR '+(rhr!=null?rhr:'–'):'no data','var(--os-ink)',goD('rd'))
    +dial(sl!=null?sl/(sleepPrefs().need/60):null,sl!=null?fmtH(sl).replace(' ',''):'–','','Sleep',(ss!=null?'score '+Math.round(ss)+' · ':'')+'need '+fmtH(sleepPrefs().need/60),'#a9c1ff',goD('sleep'))
    +dial(planned?tot/planned:null,(tot/60).toFixed(1),'h','This week','of '+(planned/60).toFixed(1)+' h planned'+(WS.optMins?' + '+(WS.optMins/60).toFixed(1)+' optional':''),'var(--os-acc)',goD('week',null,mon))
    +'</div>';
  // today's sessions + weather
  const sls=slots(t),w=B?B.weatherInfo(t,sls.map(sl=>({p:sl.p,at:sl.at,done:isDone(t,sl)||dayOf(t)[WHERE(sl.key)]==='in'}))):null; /* run hint at the run's own time; a run moved indoors needs none */
  if(w&&wxc)w.run=''; /* the weather card says it already */
  let tp=sls.length?sls.map((sl,i)=>slotHtml(t,sl,i===0)).join(''):'<p class="os-desc">Skipped. Nothing to catch up.</p>';
  if(w&&!w.fail)tp+='<div class="os-wx"><span><b>'+w.mx+'°</b> / '+w.mn+'° · '+esc(w.label)+' · rain '+(w.rain!=null?w.rain+' %':'–')+'</span>'+(w.run?'<span class="os-muted">'+esc(w.run)+'</span>':'')+'</div>';
  else if(w&&w.fail)tp+='<div class="os-wx"><span class="os-muted">Weather unavailable right now.</span></div>'; /* said, not left out (50 agents #24) */
  const dn=p.k==='c'?doneToday(t):null,open=sls.some(sl=>sl.p.k!=='r'&&!isDone(t,sl));
  tp+='<div class="os-cta">'+(dn?'<span class="os-done">'+esc(dn)+'</span><button class="os-link" '+goD('act',acts(t)[0].id,t)+'>All stats →</button>':'')
    +'<button class="btn ghost" data-a="osSheet" data-t="adjust" data-d="'+t+'">Adjust day</button>'
    +(open&&a==='sick'&&!dayOf(t).skip?'<button class="btn ghost" data-a="osSick">Skip today (ill)</button>':'')+'</div>'
    +(aoNow?'':ampelOffer(t,A.v,sls));
  // coming up
  let cu='<div class="os-list">';
  /* the whole day (Spec 1): both sessions, «Skipped» where skipped, «optional» where it is */
  for(let i=1;i<=4;i++){const d=LD.add(t,i),its=dayItems(d).filter(x=>x.k!=='r'||x.skip),on=its.find(x=>!x.skip),q=on?on.p:its.length?((LD.PT||{}).REST||{k:'r',t:'Rest'}):LD.planFor(d),tq=typeOf(q);
    const txt=its.length?its.map(x=>x.skip?'<s>'+esc(LD.planName(x.p))+'</s> <em>Skipped</em>':esc(LD.planName(x.p))+(x.mode&&MODE[x.mode]?' <em>'+esc(MODE[x.mode])+'</em>':'')+(x.opt?' <em>optional</em>':'')).join(' + '):esc(LD.planName(q));
    cu+=row('<span class="os-when">'+(i===1?'Tomorrow':DAYN[dw(d)])+'</span><span class="os-chip '+tq.c+'">'+tq.t+'</span>',txt,'','os-cu');}
  if(tests[0])cu+=row('<span class="os-when">Next test</span>',esc(tests[0].n)+' <em>in '+tests[0].in+' d</em>','','os-cu');
  cu+='</div>';
  // morning brief
  let br='';
  if(B){
    const it=B.items(t),list=[].concat(it.news.slice(0,3).map(x=>['SRF',x]),it.sport.slice(0,2).map(x=>['Sport',x]),it.science.slice(0,1).map(x=>['Study',x]));
    if(list.length)br=sec('Morning brief','<div class="os-list">'+list.map(q=>{const x=q[1],ok=/^https?:\/\//.test(x.l||'');
      return '<a class="os-r os-news"'+(ok?' href="'+esc(x.l)+'" target="_blank" rel="noopener"':'')+'><span class="os-src">'+q[0]+'</span><span class="os-rl">'+esc(x.t)+'</span></a>';}).join('')+'</div>',
      it.at?'<span class="os-muted">'+esc(briefAt(it.at))+'</span>':'');
  }
  const gc=goalCard(t),xc=window.LDExam&&window.LDExam.card?window.LDExam.card(t):''; /* aptitude test card: only when switched on in Settings */
  h+='<div class="os-main"><div>'+sec('Today','<div class="os-panel os-hero-panel">'+tp+'</div>')+(dw(t)===6?sec('Week review',reviewHtml(mon)):'')+br+'</div><div>'+(gc?sec('Season goal',gc):'')+(xc?sec('Aptitude test',xc):'')+sec('Coming up','<div class="os-panel">'+cu+'</div>')
    +(!gc?'<button class="os-link os-addgoal" data-a="osSheet" data-t="goal">+ Set a season goal</button>':'')+'</div></div>';
  return h+sheet();
}

/* ================= SESSION DETAILS: steps, duration, fueling, week frame ================= */
function ftpNow(){const b=(LD.state.bench||{}).ftp||[],l=b[b.length-1];return l&&num(l.v)?num(l.v):null;}
/* «88–93 % FTP» → «88–93 % FTP (188–198 W)» when an FTP test exists */
function withWatts(x){
  const f=ftpNow();if(!f)return x;
  return x.replace(/(\d{2,3})(?:\s*[–-]\s*(\d{2,3}))?\s*%\s*FTP/g,(m,a,b)=>m+' ('+Math.round(f*a/100)+(b?'–'+Math.round(f*b/100):'')+' W)');
}
/* the parts of a cardio session in order: from "steps" if the plan has them, else the description split at commas */
function stepsOf(p){
  if(!p||p.k!=='c')return [];
  if(Array.isArray(p.steps)&&p.steps.length)return p.steps.map(withWatts);
  const parts=String(p.d||'').split(/,\s+|;\s+|\.\s+(?=[A-Z0-9])/).map(x=>x.replace(/\.$/,'').trim()).filter(Boolean);
  const timed=parts.filter(x=>/\d\s*(min|km|m\b|×|x\s)/i.test(x));
  return timed.length>=2&&/warm|cool|×|\d\s?x\s?\d|interval|jog|easy between|recover/i.test(p.d||'')?parts.map(withWatts):[];
}
/* planned minutes: «3 × 10 min … 5 min easy» counts 3 × 15; a single «90 min» or «40–60 min» takes the first value */
function planMins(p){
  if(!p||p.k==='r')return 0;
  if(p.min>0)return +p.min;
  const txt=(Array.isArray(p.steps)&&p.steps.length?p.steps.join(', '):String(p.d||''))+' '+(p.t||'');
  const st=stepsOf(p);
  if(st.length){let s=0;st.forEach(x=>{const r=x.match(/(\d+)\s*[×x]\s*(\d+)\s*min(?:[^\d]*?(\d+)\s*min)?/i);
      if(r)s+=(+r[1])*((+r[2])+(r[3]?+r[3]:0));else{const m=x.match(/(\d+)\s*(?:[–-]\s*\d+\s*)?min/);if(m)s+=+m[1];}});
    if(s>=15&&s<=360)return s;}
  const m=txt.match(/(\d+)\s*(?:[–-]\s*\d+\s*)?min/);
  return m?+m[1]:p.k==='s'?50:45;
}
/* fueling for one session: 🟢 water only under ~60 min; 30–60 g carbs/h for 1–2.5 h; drink about 500–750 ml/h */
function fuelFor(p){
  if(!p||p.k==='r')return null;
  const min=planMins(p);
  if(p.k==='s')return {min:min,pre:'Normal meal 2–3 h before.',during:'Water.',after:'20–40 g protein within a few hours.'};
  if(min<60)return {min:min,pre:'Nothing special. Small snack if you are hungry.',during:'Water if you want.',after:'Normal meal.'};
  const h=min/60,g=Math.round((min>=150?60:40)*h/5)*5,ml=Math.round(600*h/50)*50,bottles=Math.max(1,Math.round(ml/750));
  return {min:min,g:g,ml:ml,
    pre:'Carb-rich meal 2–3 h before (rice, pasta, bread).',
    during:g+' g carbs over the session (about '+(min>=150?60:40)+' g per hour), '+(ml/1000).toFixed(1).replace('.0','')+' l to drink. Start after 20 min, then every 15–20 min.',
    mix:'Drink mix: max 45 g carbs per 750 ml bottle (about 6 %), plus a pinch of salt. Stronger feels slimy and dries the mouth. Carry '+bottles+' mix bottle'+(bottles>1?'s':'')+' + 1 water bottle.',
    after:'Carbs + 20–40 g protein within 1–2 h.'};
}
function fuelHtml(p,d,k){
  const f=fuelFor(p);if(!f||(d&&!f.g))return '';
  if(d)return '<p class="os-fuel"><b>Fuel</b> '+esc(f.g+' g carbs · '+(f.ml/1000).toFixed(1).replace('.0','')+' l')+' <button class="os-link" data-a="osSheet" data-t="fuel" data-d="'+d+'" data-k="'+(k||'main')+'">Plan →</button></p>';
  return '<div class="os-list">'+[['Before',f.pre],['During',f.during],f.mix?['Bottles',f.mix]:null,['After',f.after]].filter(Boolean).map(q=>row('<span class="os-when">'+q[0]+'</span>',esc(q[1]),'','os-fuelrow')).join('')+'</div>';
}
function stepsHtml(p){
  const st=stepsOf(p);if(!st.length)return '';
  return '<ol class="os-steps">'+st.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol>';
}
const WXI={clear:'☀',cloudy:'☁',fog:'≋',rain:'☂',snow:'❄',storm:'ϟ'};
function wxTile(d){
  const B=window.LDBrief,w=B&&B.dayWx?B.dayWx(d):null;
  return w?'<span class="os-dwx" title="'+esc(w.label)+(w.rain!=null?' · rain '+w.rain+' %':'')+'"><i aria-hidden="true">'+(WXI[w.k]||'')+'</i> '+w.mx+'° <small>'+w.mn+'°</small></span>':'';
}
/* week focus and frame: what the week is about, and what is in it */
function weekKind(m){
  const ps=LD.weekDays(m).map(d=>LD.planFor(d)||{}),ph=window.LDPlan.phaseAt(LD.state.plan,m)||{};
  const real=ps.filter(p=>p.k!=='r'&&!p.opt).length;
  if(ps.every(p=>p.id==='NOPLAN'))return 'Log'; /* a week before the plan: a logbook of what was trained */
  return ps.some(p=>p.id==='DELOAD')||/deload/i.test(ph.name||'')?'Deload':ps.some(p=>testName(p))?'Tests':real===0?'Rest':real<=3&&ps.filter(p=>p.k==='r').length>=4?'Light':'Build';
}
const KIND_LAB={Build:'Build week',Deload:'Deload',Tests:'Test week',Rest:'Rest week',Light:'Light week',Log:'Before the plan'};
const FOCUS_DEF={Log:'Before the plan started. The days show what you trained.',Build:'Build week. Easy days really easy, the key sessions done properly. Sleep before 22:00.',Deload:'Deload. Less volume, keep a little intensity, walk a lot. You come back fresher.',Tests:'Test week. Rested legs before each test, same conditions as last time.',Rest:'Rest week. Move every day, no training pressure.',Light:'Light week. Do the few planned sessions well, move easy on the other days.'};
/* the one count of a week, used by Today (dial) and Plan (week stats): all slots incl. evening sessions;
   optional sessions are counted apart (an optional one that was done counts as done) */
function weekStats(m){
  const o={mins:0,optMins:0,doneN:0,allN:0,optN:0,n:{Lift:0,Run:0,Bike:0,Rest:0},keys:[],log:true};
  const KN={Strength:'Lift',Run:'Run',Ride:'Bike'};
  LD.weekDays(m).forEach(d=>{const sls=slots(d);
    /* a day before the plan: what was logged counts (time, sessions, kinds), so a past week is a logbook, not "0 / 0" */
    if(sls.length&&sls.every(sl=>sl.p.id==='NOPLAN')){const ds=done(d,d);if(!ds.length)o.n.Rest++;
      ds.forEach(z=>{o.allN++;o.doneN++;o.mins+=sessMin(z);const k=KN[kindOf(z)];if(k)o.n[k]++;});return;}
    o.log=false;
    if(!sls.length||sls.every(sl=>sl.p.k==='r'||(sl.p.opt&&!isDone(d,sl))))o.n.Rest++; /* a done optional session makes it no rest day */
    sls.forEach(sl=>{const p=sl.p,dn=isDone(d,sl);if(p.k==='r')return;
      if(p.opt&&!dn){o.optN++;o.optMins+=slotMins(d,sl);return;}
      o.allN++;if(dn)o.doneN++;o.mins+=slotMins(d,sl); /* «Short» / «Easy» count with their own minutes (Audit 1 T4) */const ty=typeOf(p).t;if(o.n[ty]!=null)o.n[ty]++;
      if(testName(p)||/interval|sweet|threshold|vo2|×|test/i.test((p.t||'')+' '+(p.id||'')))o.keys.push(DAYN[dw(d)]+' · '+LD.planName(p));});});
  return o;
}
function weekFrame(m){
  const c=(LD.state.custom||{}).focus||{},kind=weekKind(m),W=weekStats(m),n=W.n,ph=window.LDPlan.phaseAt(LD.state.plan,m);
  const own=c[m];
  const st=statsGrid([stat(W.log?'Trained':'Planned',(W.mins/60).toFixed(1),'h'+(W.optMins?' + '+(W.optMins/60).toFixed(1)+' optional':'')),stat('Sessions',W.doneN+' / '+W.allN,'done'+(W.optN?' · +'+W.optN+' optional':'')),stat('Lift · Run · Bike',n.Lift+' · '+n.Run+' · '+n.Bike,''),stat('Rest days',n.Rest,'')]);
  return '<div class="os-panel os-pad os-focus"><div class="os-focus-t"><span class="os-goal-k">'+esc(KIND_LAB[kind]+(ph&&ph.name&&!/^REST$/i.test(ph.name)&&!new RegExp(kind,'i').test(ph.name)?' · '+ph.name:''))+'</span><p>'+esc(own||FOCUS_DEF[kind])+'</p>'+(m>=LD.monday(LD.T())?'<button class="os-link" data-a="osSheet" data-t="focus" data-d="'+m+'">Edit focus</button>':'')+'</div>' /* a past week is a record, its focus is not edited */
    +st+(W.keys.length?'<div class="os-subh">Key sessions</div><div class="os-keys">'+W.keys.slice(0,5).map(k=>'<span>'+esc(k)+'</span>').join('')+'</div>':'')+'</div>';
}

/* ================= DAY: sessions, check-in, feedback, adjust (after the VO2Nik reel) ================= */
const dayOf=d=>LD.state.days[d]||{};
function setDay(d,patch){
  const st=LD.state,o=Object.assign({},st.days[d]||{},patch);
  Object.keys(o).forEach(k=>{if(o[k]==null)delete o[k];});
  st.days[d]=o;LD.save();
}
function timeOf(p){const m=String((p&&p.d)||'').match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);return m?m[0].padStart(5,'0'):null;}
/* every session of a day: the planned one (unless skipped) plus added ones, by time */
function slots(d){
  const P=window.LDPlan,two=P.pmFor(LD.state.plan,d,LD.PT||{}); /* 06:00 only on the plan's own two-session days, not where an evening was moved to */
  /* one day plan for the whole app (js/plan.js dayPlan); a swapped or moved-in session keeps the slot's time (the planned one's), unless it has its own */
  const out=dayPlanOf(d).filter(e=>!e.skip).map(e=>e.key==='main'?{key:'main',p:e.p,at:e.at||timeOf(e.p)||timeOf(LD.planAuto(d))||(two?'06:00':null)}
    :e.key==='pm'?{key:'pm',p:e.p,at:e.at||timeOf(e.p)||'18:00'}:{key:e.key,p:e.p,at:e.at||timeOf(e.p),extra:e.extra});
  const k=s=>s.at||(s.key==='main'?'00':'99');return out.sort((a,b)=>k(a)<k(b)?-1:1);
}
const dayPlanOf=d=>window.LDPlan.dayPlan(LD.state.plan,d,dayOf(d),LD.PT||{});
/* Lights out (report 09): settings.sleep = {lead: minutes up before the first session, need: minutes of sleep,
   def: the usual start on weekdays for a morning session without a time, null = none}; defaults are start values */
function sleepPrefs(){
  const s=((LD.state.settings||{}).sleep)||{},S=window.LDAmpel.START,n=(v,lo,hi)=>typeof v==='number'&&v>=lo&&v<=hi;
  return {lead:n(s.lead,0,180)?s.lead:S.LEAD0,need:n(s.need,300,660)?s.need:S.NEED0,def:s.def===null?null:/^\d\d:\d\d$/.test(s.def||'')?s.def:'06:00'};
}
LD.sleepPrefs=sleepPrefs;
/* tonight's lights out for the session(s) of day d (tomorrow): js/ampel.js wakeAt + lightsOut, the same as the push */
function lightsFor(d){
  const P=sleepPrefs(),st=dayStart(d),on=slots(d).filter(sl=>sl.p&&sl.p.k!=='r'&&sl.p.id!=='NOPLAN');
  const at=window.LDAmpel.wakeAt({d:d,at:st.at,am:st.am,k:on.length?'x':'r'},P.def);if(!at)return null;
  const lo=window.LDAmpel.lightsOut(at,P.lead,P.need);if(!lo)return null;
  const first=on.find(sl=>sl.at===at)||on.find(sl=>sl.key==='main')||on[0];
  return Object.assign(lo,{name:first?LD.planName(first.p):'',usual:!st.at||st.at!==at});
}
/* the evening card on Today (from 18:00): the time, how it is counted, and after it how much sleep is left */
function lightsCard(t,now){
  const h=now.getHours();if(h<18)return '';
  const lo=lightsFor(LD.add(t,1));
  if(!lo)return '<p class="os-note os-off">No early start tomorrow.</p>';
  const nm=h*60+now.getMinutes(),outAbs=lo.outMin+1440,upAbs=window.LDAmpel.hmMin(lo.up)+1440,need=fmtH(lo.need/60);
  const how='Up '+lo.up+' · '+esc(lo.name)+' at '+lo.at+(lo.usual?' (your usual start)':'')+' · '+need+' sleep + '+lo.fall+' min to fall asleep';
  if(nm<outAbs)return '<section class="os-lo" aria-label="Lights out"><b>Lights out '+lo.out+'</b><small>'+how+'</small></section>';
  return '<section class="os-lo" aria-label="Lights out"><b>Lights out was '+lo.out+'</b><small>If you switch off now: '+fmtH(Math.max(0,upAbs-nm-lo.fall)/60)+' of sleep. '+how+'.</small></section>';
}
/* Weather plan (reports «Dry Slot», «Outside or Zwift»): at most one card, on the day and from 18:00 for tomorrow, when
   the forecast at the session's hours is bad for outside (js/endure.js wxCheck: ≤ 0 °C, thunderstorms, rain or snow from
   70 %, a ride in the dark; start values). One tap does the same session indoors (treadmill or Zwift: days[d].where /
   wherePm = 'in', with Undo); «Go anyway» ('out') hides the card. Strength and tests never, nothing is moved, on the road,
   with no forecast or one older than 6 h: no card. A session without a time: the usual start on weekdays, else daytime. */
const WHERE=k=>k==='pm'?'wherePm':'where';
function wxSport(d,sl){
  const p=sl.p,P=window.LDPlan;if(!p||p.k!=='c'||!P||(sl.key!=='main'&&sl.key!=='pm'))return null;
  if(P.tagsOf(p.id,p).indexOf('test')>=0||testName(p))return null;
  if(slotMode(d,sl)==='travel'||isDone(d,sl)||dayOf(d)[WHERE(sl.key)])return null;
  const sp=P.sport(p.id,p),txt=String(p.t||'')+' '+String(p.d||'');
  if(sp==='run')return /treadmill|indoor/i.test(p.t||'')?null:'run';
  if(sp==='bike')return /zwift|indoor|trainer/i.test(p.t||'')&&!/road|outdoor|outside/i.test(txt)?null:'ride';
  return null;
}
function wxFor(d,sl,now){
  const B=window.LDBrief,E=window.LDEndure,W=B&&B.wx?B.wx():null,sp=E&&W?wxSport(d,sl):null;if(!sp)return null;
  const at=sl.at||(sl.key==='main'&&dw(d)<5?sleepPrefs().def:null);
  const r=E.wxCheck(W.d,{d:d,at:at,mins:slotMins(d,sl),sport:sp,now:now.getTime(),fetched:W.at});
  return r&&!r.stale&&r.bad?Object.assign(r,{sp:sp,at:at,from:W.at}):null;
}
function wxWhy(r){
  const w=[];if(r.cold)w.push(String(r.t).replace('-','−')+'°');if(r.storm)w.push('thunderstorms');if(r.wet)w.push((r.snow?'snow':'rain')+' likely ('+r.p+' %)');
  if(r.dark)w.push(r.at&&r.sunrise&&r.at<r.sunrise?'dark until '+r.sunrise:'dark from '+r.sunset);
  return w.join(', ');
}
function wxCard(t,now){
  const days=[t].concat(now.getHours()>=18?[LD.add(t,1)]:[]);
  for(const d of days)for(const sl of slots(d)){const r=wxFor(d,sl,now);if(!r)continue;
    const k=sl.key==='pm'?'pm':'main',fr=new Date(r.from),ft=String(fr.getHours()).padStart(2,'0')+':'+String(fr.getMinutes()).padStart(2,'0');
    const head=(d===t?'Today':'Tomorrow')+(r.allDay?'':' '+r.at)+' · '+LD.planName(sl.p)+': '+wxWhy(r)+(r.allDay?' all day':'')+'.';
    return '<section class="os-wxc" aria-label="Weather"><b>'+esc(head)+'</b><small>'+(r.sp==='run'?'Same session on the treadmill':'Same ride on Zwift')+'. Forecast from '+ft+'.</small>'
      +'<div class="os-cta"><button class="btn" data-a="osWxIn" data-d="'+d+'" data-k="'+k+'">'+(r.sp==='run'?'Treadmill instead':'Zwift instead')+'</button><button class="os-link" data-a="osWxOut" data-d="'+d+'" data-k="'+k+'">Go anyway</button></div></section>';}
  return '';
}
/* the start of a day for the push and Lights out: at = the first session with a time (not rest, not skipped),
   am = a morning session without a time (Lights out then uses the usual start, settings.sleep.def, on weekdays) */
function dayStart(d){
  const s=slots(d).filter(sl=>sl.p&&sl.p.k!=='r'&&sl.p.id!=='NOPLAN'),tm=s.filter(sl=>/^\d\d:\d\d$/.test(sl.at||''));
  return {at:tm.length?tm[0].at:null,am:s.some(sl=>sl.key==='main'&&!sl.at)};
}
/* the day for the evening push and previews: every session with its minutes and mode (skipped ones flagged) */
/* Training on a day with two sessions: which one is shown. ui.slot when chosen (only for that day), else the evening
   once the morning is done or it is 14:00, else the morning */
function trainSlots(d){
  const sl=slots(d).filter(x=>(x.key==='main'||x.key==='pm')&&x.p&&x.p.k!=='r');
  if(sl.length<2)return {list:sl,cur:sl[0]||null};
  const u=LD.ui.slot&&LD.ui.slot.d===d?LD.ui.slot.k:null,main=sl.find(x=>x.key==='main'),pm=sl.find(x=>x.key==='pm');
  const now=new Date(),late=d<LD.T()||(d===LD.T()&&now.getHours()>=14);
  const run=d===LD.T()&&LD.activeWorkout?LD.activeWorkout():null,lifting=run&&main.p.k==='s'&&main.p.tm===run.type;
  const cur=u?sl.find(x=>x.key===u):!lifting&&(isDone(d,main)||late)?pm:main;
  return {list:sl,cur:cur||main};
}
function dayItems(d){
  return dayPlanOf(d).map(e=>{const sl={key:e.key,p:e.p};return Object.assign({},e,{min:e.skip?0:slotMins(d,sl)});});
}
/* which sessions of a day are done by data (js/watch.js): each logged session or watch activity ticks off one slot of its sport;
   the start time decides morning or evening. A tick from the watch can be undone (days[d].unauto, by activity id); nothing is ever moved. */
function autoMap(d){
  const sls=slots(d),W=window.LDWatch,PL=window.LDPlan,x=dayOf(d);
  const own=LD.state.sessions.filter(z=>z.date===d&&LD.sessHasData(z)),lifts=own.filter(z=>z.type!=='cardio'&&!z.watch);
  const gdel=LD.state.gdel||{},acts=((rows()[d]||{}).activities||[]).filter(a=>!gone(a,gdel)); /* a watch session deleted in the app ticks nothing */
  const un=Object.assign({},x.unauto);acts.forEach(a=>{if(idsOf(a).some(i=>un[i]))un[String(a.id)]=true;}); /* a tick taken off holds for every id of the workout */
  const list=acts.map(a=>({id:a.id,type:a.type,start:a.start,min:a.min}))
    .concat(lifts.map(z=>({id:'s'+z.id,type:'strength',own:true,min:z.min})))
    .concat(own.filter(z=>z.type==='cardio'&&!(z.gid&&acts.some(a=>[String(z.gid)].concat(z.gids||[]).some(g=>idsOf(a).indexOf(String(g))>=0)))).map(z=>({id:'s'+z.id,type:/ride|zwift|bike/i.test(z.kind||'')?'cycling':/run/i.test(z.kind||'')?'running':'other',own:true,min:z.min})));
  const r=W.matchWatch({slots:sls.map(sl=>({key:sl.key,at:sl.at,sport:W.sportOfSlot(sl.p,PL.sport),mins:slotMins(d,sl),easy:slotMode(d,sl)==='easy'})),acts:list,lifted:lifts.length>0,skip:un});
  const out=new Map();Object.keys(r.ticks).forEach(k=>out.set(k,r.ticks[k]));
  return out;
}
/* sessions of a past day of this week that were planned, not done and not optional: they can still be moved or skipped */
function missedSlots(d){
  const t=LD.T();if(d>=t||LD.monday(d)!==LD.monday(t))return [];
  return slots(d).filter(sl=>(sl.key==='main'||sl.key==='pm')&&sl.p.k!=='r'&&!sl.p.opt&&sl.p.id!=='NOPLAN'&&!isDone(d,sl));
}
const autoDone=(d,sl)=>autoMap(d).has(sl.key);
const isDone=(d,sl)=>autoDone(d,sl)||!!((dayOf(d).done||{})[sl.key]);
const checkin=d=>((LD.state.checkins||{})[d])||null;
/* the check-in of a day in words. Ill and pain are separate (checkins[d].sick / .pain = body area); an old entry with a
   feeling 1–10 and the one tick «Pain or feeling ill» still reads as it was meant */
const PAIN_AREAS={knee:'Knee',shin:'Shin',back:'Back',shoulder:'Shoulder',other:'Something'};
function ciText(ci){
  if(!ci)return '';
  const p=[];
  if(ci.sick)p.push(ci.feel!=null?'ill or pain':'ill');
  if(ci.pain)p.push((PAIN_AREAS[ci.pain]||'Something')+' hurts');
  if(ci.tag==='tired')p.push('tired');
  if(ci.feel!=null)p.push('feeling '+ci.feel+'/10');
  if(!p.length)p.push('feeling fine');
  const s=p.join(' · ');return s.charAt(0).toUpperCase()+s.slice(1);
}
const ciLine=ci=>ci?'<button class="os-link" data-a="osCiOpen">'+esc(ciText(ci))+' · change</button>':null;
/* Quiet morning (reports 02 / 16): the check-in only asks when something is off (a verdict other than Go, or no verdict
   because last night's data is missing), in the morning; otherwise a small «Something off?», reachable all day.
   One tap saves: Fine, Tired, Ill, or Something hurts → where. Ill and pain are kept apart (sick / pain). */
const ciAsk=A=>!A.ci&&(!A.a||A.v==='night'||A.v==='slide'||A.v==='back'||A.v==='poor');
function ciCard(t,A){
  const ci=A.ci,open=LD.ui.ciOpen===t,V=A.V;
  if(!open&&!(ciAsk(A)&&new Date().getHours()<12))return ci?'':'<p class="os-note os-off"><button class="os-link" data-a="osCiOpen">Something off?</button></p>';
  const why=!A.m||A.stale?'No watch data from last night.':A.miss?A.miss+'.':!V?'No verdict yet: the baseline needs 14 days.':V.why&&WHY[V.why]?WHY[V.why]:(A.range||'');
  const q=open&&!ciAsk(A)?'Something off?':A.a?'Anything off today?':'How do you feel?';
  const cur=ci||{},on=(k,b)=>' aria-pressed="'+!!b+'"'+(b?' class="on"':'');
  const b=(v,l,sel,x)=>'<button data-a="osCi" data-v="'+v+'"'+(x||'')+on(v,sel)+'>'+l+'</button>';
  let h='<section class="os-ci2" aria-label="Check-in"><div class="os-ci2t"><b>'+esc(q)+'</b>'+(why&&!(open&&!ciAsk(A))?'<small>'+esc(why)+'</small>':'<small>One tap. It changes today’s advice, nothing else.</small>')+'</div>'
    +'<div class="os-cib">'+b('fine','Fine',cur.tag==='fine')+b('tired','Tired',cur.tag==='tired')+b('sick','Ill',!!cur.sick)+b('pain','Something hurts',!!cur.pain||LD.ui.ciPain===t)+'</div>';
  if(LD.ui.ciPain===t||cur.pain)h+='<div class="os-cib os-cip" role="group" aria-label="Where does it hurt?"><span class="os-muted">Where?</span>'+Object.keys(PAIN_AREAS).map(k=>b('pain',k==='other'?'Other':PAIN_AREAS[k],cur.pain===k,' data-p="'+k+'"')).join('')+'</div>';
  if(open)h+='<button class="os-link" data-a="osCiClose">'+(ci?'Done':'Not now')+'</button>';
  return h+'</section>';
}
const fbOf=(d,k)=>((LD.state.fb||{})[d+'|'+k])||null;
/* ---------- Thumb debrief (report 13): where it hurt after a session, asked again before the next one of that sport ----------
   fb[date|slot] gets area (knee, shin, back, shoulder, other), sport (js/watch.js sportOfSlot), and later cleared (the
   date you said «All good») or still (the date you said «Yes»). Nothing in the plan changes by itself. */
const slotSport=p=>window.LDWatch&&window.LDPlan?window.LDWatch.sportOfSlot(p,window.LDPlan.sport):null;
const SPORT_W={strength:'strength session',run:'run',ride:'ride',ski:'ski session',any:'session'};
const PAIN_DAYS=21; /* start value: a pain older than 3 weeks is not asked about any more */
function openPain(d,sp){
  if(!sp)return null;const fb=LD.state.fb||{},from=LD.add(d,-PAIN_DAYS);let best=null;
  Object.keys(fb).forEach(k=>{const f=fb[k],dd=k.slice(0,10);if(!f||!f.area||f.cleared||dd>=d||dd<from||f.sport!==sp)return;if(!best||k>best.k)best={k:k,d:dd,f:f};});
  return best;
}
const areaW=a=>(PAIN_AREAS[a]||'Something');
/* the question (or, after «Yes», the offer) in today's open session of the same sport */
function painAsk(d,sl,mode){
  if(d!==LD.T()||(sl.key!=='main'&&sl.key!=='pm'))return '';
  const sp=slotSport(sl.p),op=openPain(d,sp);if(!op)return '';
  if(op.f.still===d)return mode?'':'<div class="os-ao"><span class="os-muted">'+esc(areaW(op.f.area))+' still hurts. Make it easy? Stop if it gets worse.</span><span class="os-aob"><button class="btn ghost" data-a="osAmpel" data-v="easy" data-k="'+sl.key+'">Easy instead</button></span></div>';
  const b=(v,l)=>'<button class="btn ghost" data-a="osPainAns" data-id="'+esc(op.k)+'" data-v="'+v+'">'+l+'</button>';
  return '<div class="os-ao"><span class="os-muted">Last '+SPORT_W[sp]+' ('+esc(LD.fmtS(op.d))+'): '+esc(areaW(op.f.area).toLowerCase())+' hurt. Still there?</span><span class="os-aob">'+b('ok','All good')+b('yes','Yes')+'</span></div>';
}
/* after a session (today or yesterday): one tap says where it hurt */
function hurtRow(d,sl,fb){
  const cur=fb&&fb.area;
  return '<div class="os-hurt" role="group" aria-label="Something hurt?"><span class="os-muted">Something hurt?</span>'+Object.keys(PAIN_AREAS).map(k=>'<button data-a="osHurt" data-d="'+d+'" data-k="'+sl.key+'" data-v="'+k+'" aria-pressed="'+(cur===k)+'"'+(cur===k?' class="on"':'')+'>'+(k==='other'?'Other':PAIN_AREAS[k])+'</button>').join('')+'</div>';
}
const MODE={short:'Short on time',travel:'On the road',easy:'Easy instead'};
/* the mode of a slot (main: days[d].mode, evening: modePm) and its minutes (Spec 4): strength «Short» 25, endurance
   «Short» half, «Easy» 40 (30 + 10 mobility), «On the road» 20; without a mode the planned minutes */
const slotMode=(d,sl)=>sl.key==='main'?dayOf(d).mode||null:sl.key==='pm'?dayOf(d).modePm||null:null;
function modeMins(p,mode){
  const m=planMins(p);if(!mode||!p||p.k==='r')return m;
  return mode==='short'?(p.k==='s'?25:Math.round(m/2)):mode==='easy'?40:mode==='travel'?20:m;
}
const slotMins=(d,sl)=>modeMins(sl.p,slotMode(d,sl));
function modeText(p,mode){
  if(mode==='short')return p.k==='s'?'Short version (~25 min): only the first 3 exercises, 2 working sets each.':'Half the time, same intensity. Warm-up and cool-down stay.';
  if(mode==='travel')return '20 min, no equipment: 3 rounds of 10 push-ups, 15 squats, 10 lunges per leg, 10 dead bugs, 30 s rest.';
  if(mode==='easy')return '30 min easy Zone 2 or a walk, then 10 min mobility. No intervals, no heavy sets.';
  return '';
}
/* ---------- flexible week: swap, move, skip, then a suggested rebalance of the rest of the week (js/plan.js) ---------- */
/* the week of day d for rebalanceWeek: past days, days with something done and days of another phase (e.g. a deload) are locked */
function weekInput(d){
  const t=LD.T(),S=Object.assign({},LD.PT||{}),R=window.LDPlan.restId(S),P=window.LDPlan,ph=p=>{const x=P.phaseAt(LD.state.plan,p);return x?x.from+'|'+x.name:'';},own=ph(d);
  const pmOf=x=>{const q=P.pmOf(LD.state.plan,x,dayOf(x),LD.PT||{});if(q&&q.id&&!S[q.id])S[q.id]=q;return q&&q.id?q.id:'';};
  /* a past session that was not done counts as rest for the rules (Audit 1 M1) and is kept as missed / pmMissed,
     so it can still be moved to today or later (H1); only a done morning locks the morning (M9) */
  const days=LD.weekDays(LD.monday(d)).map(x=>{
    const p=LD.planFor(x)||{},y=dayOf(x);if(p.id&&!S[p.id])S[p.id]=p;
    const sl=slots(x),mainSl=sl.find(q=>q.key==='main'),pmSl=sl.find(q=>q.key==='pm');
    const mDone=!!(mainSl&&mainSl.p.k!=='r'&&isDone(x,mainSl)),pDone=!!(pmSl&&isDone(x,pmSl)),past=x<t,pmId=pmOf(x);
    const id=y.skip?R:p.id,o={d:x,id:past&&!mDone?R:id,pm:past&&!pDone?'':pmId,lock:ph(x)!==own||mDone,pmLock:pDone};
    if(past&&!mDone&&!y.skip&&p.k!=='r'&&p.id!=='NOPLAN')o.missed=p.id;
    if(past&&!pDone&&pmId)o.pmMissed=pmId;
    if(!mDone&&ph(x)!==own){const q=P.phaseAt(LD.state.plan,x);o.lockWhy='Another plan phase'+(q&&q.name?' ('+q.name+')':'')+' starts on this day.';} /* said as it is (50 agents #09) */
    /* added sessions («Add a second session») count for the rules too (50 agents #05/#06) */
    const ex=(y.extra||[]).map(e=>e&&e.id).filter(q=>q&&S[q]);if(ex.length)o.ex=ex;
    return o;
  });
  const near=x=>{const p=LD.planFor(x)||{};if(p.id&&!S[p.id])S[p.id]=p;return {id:dayOf(x).skip?R:p.id,pm:pmOf(x)};};
  /* evening sessions count for the rules; the Sunday before and the Monday after too; from 16:00 nothing new is put on today */
  return {days:days,sessions:S,today:t,prev:near(LD.add(LD.monday(d),-1)),next:near(LD.add(LD.monday(d),7)),late:new Date().getHours()>=16};
}
/* sessions that are in the plan from today on (week, A/B, evening, current and coming phases), grouped for a select.
   Old built-in sessions the plan does not use any more are left out; with no phases at all the whole list is used. */
function currentIds(){
  const pl=LD.state.plan||{},t=LD.T(),ids=new Set(),PT=LD.PT||{};
  const addAll=a=>(Array.isArray(a)?a:[]).forEach(x=>{if(x&&PT[x])ids.add(x);});
  const ph=(pl.phases||[]).filter(p=>p&&(!p.to||p.to>=t));
  ph.forEach(p=>{addAll(p.week);addAll(p.weekB);addAll(p.pm);addAll(p.pmB);});
  if(!ph.length||pl.weekSet||pl.from==='legacy'){addAll(pl.week);addAll(pl.weekB);addAll(pl.pm);addAll(pl.pmB);}
  Object.keys(pl.sessions||{}).forEach(k=>{if(PT[k]&&!/^(PREP|TRIP)$/.test(k)&&(pl.sessions[k].tm||pl.sessions[k].opt))ids.add(k);}); /* own strength templates and optional blocks */
  if(!ids.size)Object.keys(PT).forEach(k=>ids.add(k));
  ids.add(window.LDPlan.restId(PT)); /* a rest day can always be chosen */
  return Array.from(ids).filter(k=>PT[k]&&!/^(PREP|TRIP|NOPLAN)$/.test(k));
}
/* sel undefined: a placeholder without preselection (swap); sel '' or an id: the first option is a real choice (Plan: auto) */
function sessionOptions(keep,ph,sel){
  const PT=LD.PT||{},G=[['Strength',p=>p.k==='s'],['Run',p=>p.k==='c'&&typeOf(p).c==='run'],['Bike',p=>p.k==='c'&&typeOf(p).c==='bike'],['Other',p=>p.k==='c'&&['run','bike'].indexOf(typeOf(p).c)<0],['Rest',p=>p.k==='r']];
  const ids=currentIds().filter(k=>PT[k]&&keep(k));
  if(sel&&PT[sel]&&ids.indexOf(sel)<0)ids.push(sel); /* the day's own choice stays visible, even an old session */
  const first=sel===undefined?'<option value="" selected disabled>'+esc(ph)+'</option>':'<option value=""'+(sel?'':' selected')+'>'+esc(ph)+'</option>';
  return first+G.map(g=>{const xs=ids.filter(k=>g[1](PT[k]));return xs.length?'<optgroup label="'+g[0]+'">'+xs.map(k=>'<option value="'+k+'"'+(k===sel?' selected':'')+'>'+esc(LD.planName(PT[k]))+'</option>').join('')+'</optgroup>':'';}).join('');
}
/* Training: the day's session, the same grouped list of current sessions as Swap */
const planSelect=s=>'<select class="sel os-sel" data-chg="planSel" aria-label="Change session">'+sessionOptions(()=>true,'Plan: auto',dayOf(s).plan||'')+'</select>';
/* change.slot 'pm': an evening session (no rebalance of the week, only the heads-up); else the main session with the rebalance */
const lateNow=k=>new Date().getHours()>=(k==='pm'?20:16); /* the morning slot counts as passed from 16:00, the evening one from 20:00 */
function rebal(change){
  const w=weekInput(change.d),P=window.LDPlan;if(change.slot==='pm')w.late=lateNow('pm');
  const o={dayName:d=>DAYN[dw(d)]},r=change.slot==='pm'?P.changePm(w,change,o):P.rebalanceWeek(w,change,o);
  if(!r.ok){LD.toast(r.err);return;}
  LD.ui.osSheet={t:'rebal',d:change.d,r:r,S:w.sessions,w:w.days.map(x=>({d:x.d,pm:x.pm}))};LD.render();
}
/* preview lines: "Tomorrow: Strength A (moved from today)" */
function rebLines(sh){
  const r=sh.r,S=sh.S||{},t=LD.T(),tm=LD.add(t,1),inWk=LD.monday(t)===LD.monday(sh.d);
  const nm=id=>S[id]?LD.planName(S[id]):id,isR=id=>!S[id]||S[id].k==='r';
  const lab=d=>d===t?'Today':d===tm?'Tomorrow':DAYN[dw(d)]+' '+pd(d).getDate()+'.';
  const rel=s=>inWk?String(s).replace(new RegExp('\\b'+DAYN[dw(t)]+'\\b'),'today').replace(new RegExp('\\b'+DAYN[dw(tm)]+'\\b'),'tomorrow'):s;
  /* a morning that becomes free keeps its evening session: say so (no "rest" on a day that still has a run in the evening) */
  const pmOn=d=>{const x=(sh.w||[]).find(q=>q.d===d);return x&&x.pm&&!isR(x.pm)?x.pm:'';};
  const stays=c=>c.slot!=='pm'&&pmOn(c.d)?', evening '+nm(pmOn(c.d))+' stays':'';
  const line=c=>{const L=lab(c.d)+(c.slot==='pm'?' evening':'');
    return c.kind==='skip'?L+': '+nm(c.from)+' skipped'+stays(c)
    :c.kind==='swap'?L+': '+nm(c.to)+(isR(c.from)?'':' instead of '+nm(c.from))
    :c.kind==='easy'?L+': '+nm(c.to)+' instead of '+nm(c.src)+(/moved from/.test(c.why)?' ('+rel(c.why.split(',')[0])+')':'')
    :isR(c.to)?L+': '+(c.slot==='pm'||pmOn(c.d)?'free':'rest')+' ('+rel(c.why)+')'+stays(c)
    :L+': '+nm(c.to)+(c.kind==='moveIn'&&!isR(c.from)?' instead of '+nm(c.from):'')+' ('+rel(c.why)+')';};
  /* only what really drops out: an optional session that gave way (named in a line above) or is still in the week is no loss */
  const named=x=>r.direct.concat(r.changes).some(c=>c.d===x.d&&c.from===x.id);
  const drop=r.dropped.filter(x=>!x.opt).map(x=>nm(x.id)),optOut=r.dropped.filter(x=>x.opt&&!x.still&&!named(x)).map(x=>nm(x.id));
  const wl=a=>(a||[]).map(w=>lab(w.d)+': '+w.why);
  /* «Only this change» onto a day that has a session: that session is not placed anywhere (report 07) */
  const onlyDrop=r.direct.filter(c=>c.kind==='moveIn'&&c.from&&!isR(c.from)).map(c=>nm(c.from));
  return {onlyDrop:onlyDrop,head:r.direct.map(line),sug:r.changes.map(line),drop:drop,optOut:optOut,warn:wl(r.warn),warnBase:r.warnBase?wl(r.warnBase):wl(r.warn)};
}
/* the day fields a plan change touches (all of them go into the undo snapshot).
   movedTo / movedFrom (and …Pm for the evening): a move is a pair of days, undone together and counted once */
const PLAN_KEYS=['plan','why','skip','mode','at','skipPm','planPm','modePm','atPm','whyPm','movedTo','movedFrom','movedToPm','movedFromPm','where','wherePm'];
/* Undo of the last plan change (Audit 1 H2): the snapshot holds the values before the change (before) and right after
   it (after, sealed once the change is done). Undo puts a field back only where it still has the value of the change,
   so ticks, extra sessions or other days changed later stay as they are. */
const sameV=(a,b)=>JSON.stringify(a==null?null:a)===JSON.stringify(b==null?null:b);
function snapUndo(d,keys){const snap={};LD.weekDays(LD.monday(d)).forEach(q=>{const x=dayOf(q),s={};keys.forEach(k=>{s[k]=x[k]==null?null:x[k];});snap[q]=s;});
  LD.state.planUndo={at:new Date().toISOString(),w:LD.monday(d),days:snap};
  Promise.resolve().then(sealUndo);}
/* keeps only the days and fields the change really changed, with their new value */
function sealUndo(){
  const u=LD.state.planUndo;if(!u||u.after)return;
  const before={},after={};
  Object.keys(u.days||{}).forEach(d=>{const x=dayOf(d);Object.keys(u.days[d]).forEach(k=>{const now=x[k]==null?null:x[k];if(!sameV(now,u.days[d][k])){(before[d]=before[d]||{})[k]=u.days[d][k];(after[d]=after[d]||{})[k]=now;}});});
  u.days=before;u.after=after;LD.saveLocal();
}
/* the other day of a move (source ↔ target) back to its plan as well: no doubled and no lost session (Audit 1 M4) */
function unlinkMove(d,pm){
  const x=dayOf(d),to=pm?'movedToPm':'movedTo',from=pm?'movedFromPm':'movedFrom',back={};
  if(x[to]&&dayOf(x[to])[from]===d)back[x[to]]=pm?{planPm:null,modePm:null,atPm:null,whyPm:null,movedFromPm:null}:{plan:null,mode:null,at:null,why:null,movedFrom:null};
  if(x[from]&&dayOf(x[from])[to]===d)back[x[from]]=pm?{skipPm:null,whyPm:null,movedToPm:null}:{skip:null,why:null,movedTo:null};
  Object.keys(back).forEach(q=>setDay(q,back[q]));
  return Object.keys(back);
}
function applyReb(full){
  const sh=LD.ui.osSheet,r=sh.r,S=sh.S||{},list=r.direct.concat(full?r.changes:[]);
  snapUndo(sh.d,PLAN_KEYS);
  list.forEach(c=>{
    const isR=!S[c.to]||S[c.to].k==='r';
    if(c.slot==='pm'){ /* evening: skipPm / planPm (null when it is the plan's own evening again) */
      const auto=window.LDPlan.pmFor(LD.state.plan,c.d,LD.PT||{});
      if(c.kind==='skip'||c.kind==='moveOut')setDay(c.d,{skipPm:auto?true:null,planPm:null,modePm:null,atPm:null,whyPm:c.why,movedToPm:null});
      else setDay(c.d,{planPm:auto&&auto.id===c.to?null:c.to,skipPm:null,modePm:null,whyPm:c.why,movedFromPm:null});
      return;
    }
    if(c.kind==='skip'||(c.kind==='moveOut'&&isR))setDay(c.d,{skip:true,mode:null,why:c.why,movedTo:null});
    else{const a=LD.planAuto(c.d);setDay(c.d,{plan:a&&a.id===c.to?null:c.to,skip:null,mode:null,why:c.why,movedFrom:null});}
  });
  /* the pairs: a session that left a day (toD) or came from one (fromD) */
  list.forEach(c=>{const pm=c.slot==='pm',T=pm?'movedToPm':'movedTo',F=pm?'movedFromPm':'movedFrom';
    if(c.fromD&&c.fromD!==c.d){setDay(c.d,{[F]:c.fromD});setDay(c.fromD,{[T]:c.d});}
    if(c.toD&&c.toD!==c.d&&list.some(q=>q.d===c.toD&&(q.slot==='pm')===pm)){setDay(c.d,{[T]:c.toD});setDay(c.toD,{[F]:c.d});}});
  sealUndo();
  LD.toast(full&&r.changes.length?'Week updated':'Day changed',{a:'osUndo',l:'Undo'});closeSheet();
}
/* the evening's own note says so («Evening skipped», «Evening moved to Sat»), so it never reads as the morning's */
const whyPmHtml=x=>x&&x.whyPm?whyHtml({why:'Evening '+x.whyPm}):'';
const ON_SUB='On. Tap again to turn it off';
const whyHtml=x=>x&&x.why?'<span class="os-why" title="Changed: '+esc(x.why)+'"><i aria-hidden="true"></i>'+esc(x.why)+'</span>':'';
const undoBtn=m=>{const u=LD.state.planUndo;return u&&u.w===m?'<button class="os-link" data-a="osUndo">Undo last change</button>':'';};
function goalCard(t){
  const g=(LD.state.custom||{}).goal;
  if(!g||!g.t)return '';
  const left=g.date?LD.diff(t,g.date):null,b=g.b?(LD.BM||[]).find(x=>x.id===g.b):null,es=g.b?(LD.state.bench[g.b]||[]):[],l=es[es.length-1];
  const now=l?(b&&b.time?LD.fmtT(l.v):LD.r1(l.v)+(b&&b.u&&b.u!=='m:ss'?' '+b.u:'')):null;
  return '<button class="os-panel os-goal" data-a="osSheet" data-t="goal"><span class="os-goal-k">Season goal</span><span class="os-goal-t">'+esc(g.t)+'</span>'
    +'<span class="os-goal-m">'+(g.date?esc(LD.fmtS(g.date))+(left!=null&&left>=0?' · <b>'+left+'</b> days to go':''):'')+(now?' · last '+esc(now)+(l.date?' ('+esc(LD.fmtS(l.date))+')':''):'')+'</span></button>'; /* with its date: an old test is not «now» (50 agents #50) */
}
const WATCH_ICO='<svg class="os-wico" viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><rect x="3" y="2.5" width="6" height="7" rx="2"/><path d="M4.5 2.5L5 .8h2l.5 1.7M4.5 9.5L5 11.2h2l.5-1.7M6 4.7V6l1 .7"/></svg>';
function slotHtml(d,sl,big){
  const p=sl.p,ty=typeOf(p),x=dayOf(d),dn=isDone(d,sl),tk=autoMap(d).get(sl.key),auto=!!tk,wt=tk&&!tk.own?tk:null,fb=fbOf(d,sl.key),mode=sl.key==='main'?x.mode:sl.key==='pm'?x.modePm:null;
  /* each planned session of the day has its own Change (morning and evening) */
  const chg=(sl.key==='main'||sl.key==='pm')&&p.k!=='r'&&!dn&&d>=LD.T()?'<button class="os-link os-schg" data-a="osSheet" data-t="adjust" data-d="'+d+'" data-k="'+sl.key+'" aria-label="Change this session">Change</button>':'';
  const desc=mode?modeText(p,mode):(p.d&&p.k!=='r'?String(p.d).slice(0,160):p.k==='r'?(p.d?String(p.d).slice(0,160):'Sleep, walk, stretch.'):'');
  return '<div class="os-slot'+(dn?' done':'')+'">'
    +(p.k!=='r'?'<button class="os-chk'+(dn?' on':'')+(wt?' wt':'')+'" '+(wt?'data-a="osUnwatch" data-d="'+d+'" data-id="'+esc(wt.id)+'" aria-label="Done from the watch. Tap to undo" title="From watch. Tap to undo"':'data-a="osDone" data-d="'+d+'" data-k="'+sl.key+'" aria-label="'+(dn?'Done':'Mark as done')+'"'+(auto?' disabled title="Done: logged"':''))+'>'+(dn?'✓':'')+(wt?WATCH_ICO:'')+'</button>':'<span class="os-chk rest" aria-hidden="true"></span>')
    +'<div class="os-slot-b"><div class="os-today-top"><span class="os-chip '+ty.c+'">'+ty.t+'</span>'+(sl.at?'<span class="os-muted">'+esc(sl.at)+'</span>':'')+(mode?'<span class="os-chip mode">'+esc(MODE[mode])+'</span>':'')
    +(p.k==='c'&&(sl.key==='main'||sl.key==='pm')&&x[WHERE(sl.key)]==='in'?'<span class="os-chip mode">'+(window.LDPlan.sport(p.id,p)==='run'?'Treadmill':'Zwift')+'</span>'+(!dn?'<button class="os-link" data-a="osWxBack" data-d="'+d+'" data-k="'+sl.key+'">Outside after all</button>':''):'') /* the weather card's choice */
    +(wt?'<span class="os-from">'+WATCH_ICO+' from watch</span>':'')+(sl.extra!=null?'<button class="os-x" data-a="osDelExtra" data-d="'+d+'" data-i="'+sl.extra+'" aria-label="Remove this session">×</button>':'')+chg+'</div>'
    +(p.k==='r'&&/^rest/i.test(LD.planName(p))?'':'<div class="'+(big?'os-big':'os-mid')+'">'+esc(LD.planName(p))+'</div>')+ /* a rest day: the headline says it already, the card only says what to do */(!mode&&stepsOf(p).length?stepsHtml(p):desc?'<p class="os-desc">'+esc(desc)+'</p>':'')+(!mode&&!dn?fuelHtml(p,d,sl.key):'')
    +(p.k==='c'&&easySport(p,mode)?(!dn?capBefore(easySport(p,mode)):wt?capAfter(tickAct(d,sl)):''):'') /* report 08 «Easy Cap»: the cap before, kept or not after */
    +(window.LDBelt?window.LDBelt.offer(d,sl,mode,dn):'') /* «Belt Mode»: intervals on the treadmill, only when they read clearly */
    +(!dn&&window.LDWko?window.LDWko.slotLine(d,sl):'') /* workouts to watch and Zwift: Sent / Waiting / the reason (off by default) */
    +(!dn&&p.k!=='r'?painAsk(d,sl,mode):'') /* «Last run: knee hurt. Still there?» (report 13) */
    +(fb&&(fb.feel!=null||fb.note||fb.area||fb.pain)?'<p class="os-fb">'+[fb.feel!=null?'Felt '+fb.feel+'/10':null,fb.area?areaW(fb.area)+' hurt'+(fb.cleared?' · gone by '+esc(LD.fmtS(fb.cleared)):''):fb.pain?'pain':null,fb.note?esc(fb.note):null].filter(Boolean).join(' · ')+'</p>':'')
    +(dn&&p.k!=='r'&&d>=LD.add(LD.T(),-1)?hurtRow(d,sl,fb):'')
    +(dn&&p.k!=='r'&&(!fb||fb.feel==null)?'<button class="os-link" data-a="osSheet" data-t="after" data-d="'+d+'" data-k="'+sl.key+'">How did it go? →</button>':'')
    +'</div></div>';
}

/* ---------- evening sessions in the adjust sheet ---------- */
/* the day's evening: the session (or null when skipped), the plan's own one, and whether the day has an evening at all */
function pmState(d){
  const x=dayOf(d),P=window.LDPlan,auto=P.pmFor(LD.state.plan,d,LD.PT||{}),cur=P.pmOf(LD.state.plan,d,x,LD.PT||{});
  return auto||cur||x.skipPm?{auto:auto,cur:cur,sl:slots(d).find(q=>q.key==='pm')||null}:null;
}
const pmTag=n=>{const q=slots(n).find(s=>s.key==='pm');return q?'<small class="os-mvpm">Evening: '+esc(LD.planName(q.p))+'</small>':'';};
/* Morning | Evening: which session of the day the sheet changes */
function slotPick(d,k){
  const ps=pmState(d);if(!ps)return '';
  const x=dayOf(d),am=x.skip?'skipped':LD.planName(LD.planFor(d)),pm=ps.cur?LD.planName(ps.cur):'skipped';
  const b=(key,lab,sub)=>'<button class="'+(k===key?'on':'')+'" data-a="osSlot" data-k="'+key+'" aria-pressed="'+(k===key)+'"><b>'+lab+'</b><small>'+esc(sub)+'</small></button>';
  return '<div class="seg os-slotpick">'+b('main','Morning',am)+b('pm','Evening',pm)+'</div>';
}
function adjustPm(d){
  const x=dayOf(d),ps=pmState(d),p=ps.cur,t=LD.T(),sl=ps.sl,dn=sl&&isDone(d,sl),changed=!!(x.skipPm||x.planPm||x.modePm||x.atPm);
  const opt=(v,tt,sub,on)=>'<button class="os-opt'+(on?' on':'')+'" data-a="osAdjPm" data-v="'+v+'"><b>'+tt+'</b><small>'+sub+'</small></button>';
  let h='<h2>Adjust the evening</h2><p class="os-muted">'+esc(longDate(d))+' · '+esc(p?LD.planName(p)+(sl&&sl.at?' · '+sl.at:''):'Evening skipped')+'</p>'+slotPick(d,'pm')
    +(x.whyPm?'<p class="os-note">'+whyPmHtml(x)+'</p>':'');
  if(dn)return h+'<p class="os-note">Done. Nothing to change.</p>';
  h+='<div class="os-opts">'+opt('orig','Original plan','Undo the changes for this evening',!changed);
  if(p)h+=opt('short','Short on time',x.modePm==='short'?ON_SUB:'Shorter version, keep the key part',x.modePm==='short')
    +opt('travel','On the road',x.modePm==='travel'?ON_SUB:'20 min without equipment',x.modePm==='travel')
    +opt('easy','Easy instead',x.modePm==='easy'?ON_SUB:'Recovery: easy 30 min or a walk',x.modePm==='easy');
  h+=opt('skip','Skip',x.skipPm?'Skipped. Tap to bring it back':p&&!p.opt?'Drop it; the app suggests where it can go':'Drop it for today',!!x.skipPm)+'</div>';
  if(p){
    h+='<label class="os-fl" for="os-sw-id">Swap session</label><div class="os-addx"><select class="sel" id="os-sw-id">'+sessionOptions(k=>k!==p.id,'Swap for …')+'</select><button class="btn ghost" data-a="osSwap">Swap</button></div>';
    const mv=LD.weekDays(LD.monday(d)).filter(n=>n!==d&&n>=t&&!(n===t&&lateNow('pm'))); /* late in the evening today is over */
    h+='<label class="os-fl">Move «'+esc(LD.planName(p))+'» to another evening</label>'
      +(mv.length?'<div class="os-movers">'+mv.map(n=>{const busy=slots(n).find(s=>s.key==='pm');
        return '<button class="os-mv" data-a="osMove" data-to="'+n+'"'+(busy?' disabled':'')+'><b>'+DAYN[dw(n)]+' '+pd(n).getDate()+'.</b><small>'+esc(dayOf(n).skip?'Skipped':LD.planName(LD.planFor(n)))+'</small><small class="os-mvpm">'+(busy?'Evening: '+esc(LD.planName(busy.p)):'Evening free')+'</small></button>';}).join('')+'</div>':'<p class="os-muted">No other day left this week.</p>');
    h+='<label class="os-fl" for="os-at">Time of the evening session</label><div class="os-addx"><input class="in" id="os-at" type="time" value="'+esc((sl&&sl.at)||'18:00')+'"><button class="btn ghost" data-a="osSetAt">Set time</button></div>';
  }
  return h+undoBtn(LD.monday(d));
}

/* ---------- sheets (modal cards) ---------- */
function scale(id,v,lo,hi){
  return '<div class="os-scale" id="'+id+'" role="group" aria-label="'+esc('1 '+lo+' to 10 '+hi)+'">'+[1,2,3,4,5,6,7,8,9,10].map(n=>'<button class="'+(v===n?'on':'')+'" aria-pressed="'+(v===n)+'" data-a="osPick" data-g="'+id+'" data-v="'+n+'">'+n+'</button>').join('')+'</div><div class="os-scale-l"><span>'+lo+'</span><span>'+hi+'</span></div>';
}
function sheet(){
  const S=LD.ui.osSheet;if(!S)return '';
  const t=LD.T();let h='';
  if(S.t==='after'){
    const sl=slots(S.d).find(q=>q.key===S.k),f=fbOf(S.d,S.k)||{};
    h='<h2>After training</h2><p class="os-muted">'+esc(sl?LD.planName(sl.p):'Session')+' · '+esc(longDate(S.d))+'</p>'
      +'<label class="os-fl">How do you feel after the session?</label>'+scale('fb-feel',S.feel!=null?S.feel:f.feel,'Exhausted','Top')
      +'<label class="os-fl" for="os-fb-note">Note</label><textarea id="os-fb-note" class="in" rows="2" placeholder="Legs, mood, anything special">'+esc(S.note!=null?S.note:(f.note||''))+'</textarea>'
      /* where it hurt (report 13): asked again before the next session of this sport */
      +'<label class="os-fl">Something hurt?</label>'+(sl?hurtRow(S.d,sl,{area:S.area!==undefined?S.area:f.area}).replace(/data-a="osHurt"/g,'data-a="osPickArea"'):'')
      +'<div class="os-sheet-b"><button class="btn os-go" data-a="osSaveFb">Save</button></div>';
  }else if(S.t==='adjust'&&S.k==='pm'&&pmState(S.d)){
    h=adjustPm(S.d);
  }else if(S.t==='adjust'){
    const d=S.d,x=dayOf(d),p=LD.planFor(d),PT=LD.PT||{},isRest=p.k==='r'&&!x.skip,changed=!!(x.mode||x.skip||x.plan||(x.extra||[]).length);
    const opt=(v,t,sub,on)=>'<button class="os-opt'+(on?' on':'')+'" data-a="osAdj" data-v="'+v+'"><b>'+t+'</b><small>'+sub+'</small></button>';
    h='<h2>'+(isRest?'Rest day':'Adjust the day')+'</h2><p class="os-muted">'+esc(longDate(d))+' · '+esc(LD.planName(p))+'</p>'+slotPick(d,'main');
    if(!isRest||changed){
      h+='<div class="os-opts">'+opt('orig','Original plan','Undo all changes for this day',!changed);
      if(!isRest)h+=opt('short','Short on time',x.mode==='short'?ON_SUB:'Shorter version, keep the key part',x.mode==='short')
        +opt('travel','On the road',x.mode==='travel'?ON_SUB:'20 min without equipment',x.mode==='travel')
        +opt('easy','Easy instead',x.mode==='easy'?ON_SUB:'Recovery: easy 30 min or a walk',x.mode==='easy');
      if(!isRest||x.skip)h+=opt('skip','Skip',x.skip?'Skipped. Tap to bring it back':'Drop it; the app suggests where it can go',!!x.skip);
      h+='</div>';
    }
    const t2=LD.T();
    h+=(x.why?'<p class="os-note">'+whyHtml(x)+'</p>':'')
      +'<label class="os-fl" for="os-sw-id">'+(isRest?'Add a session':'Swap session')+'</label><div class="os-addx"><select class="sel" id="os-sw-id">'+sessionOptions(k=>k!==p.id,isRest?'Choose a session':'Swap for …')+'</select><button class="btn ghost" data-a="osSwap">'+(isRest?'Add':'Swap')+'</button></div>';
    if(p.k!=='r'&&!x.skip){
      const mv=LD.weekDays(LD.monday(d)).filter(n=>n!==d&&n>=t2&&!(n===t2&&lateNow()));
      h+='<label class="os-fl">Move «'+esc(LD.planName(p))+'» to another day</label>'
        +(mv.length?'<div class="os-movers">'+mv.map(n=>'<button class="os-mv" data-a="osMove" data-to="'+n+'"><b>'+DAYN[dw(n)]+' '+pd(n).getDate()+'.</b><small>'+esc(dayOf(n).skip?'Skipped':LD.planName(LD.planFor(n)))+'</small>'+pmTag(n)+'</button>').join('')+'</div>':'<p class="os-muted">No other day left this week.</p>');
    }
    h+=undoBtn(LD.monday(d));
    if(!isRest)h+='<label class="os-fl" for="os-x-id">Add a second session</label><div class="os-addx os-addx2"><select class="sel" id="os-x-id">'+sessionOptions(k=>PT[k].k!=='r','Choose a session')+'</select><input class="in" id="os-x-at" type="time" value="17:00" aria-label="Time"><button class="btn ghost" data-a="osAddExtra">Add</button></div>'
      +'<label class="os-fl" for="os-at">Time of the planned session</label><div class="os-addx"><input class="in" id="os-at" type="time" value="'+esc(x.at||timeOf(p)||'')+'"><button class="btn ghost" data-a="osSetAt">Set time</button></div>';
  }else if(S.t==='rebal'){
    const L=rebLines(S),any=L.sug.length||L.drop.length;
    h='<h2>'+(S.r.slot==='pm'?'Evening session':'Rest of the week')+'</h2><ul class="os-reb os-reb-h">'+L.head.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>'
      +(L.sug.length?'<label class="os-fl">Suggested</label><ul class="os-reb">'+L.sug.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':!L.drop.length&&!L.optOut.length?'<p class="os-note">'+(S.r.slot==='pm'?'The rest of the week stays as planned.':'Nothing else needs to change this week.')+'</p>':'')
      +(L.drop.length?'<p class="os-note">No good day left for: '+esc(L.drop.join(', '))+'. '+(L.drop.length>1?'They drop':'It drops')+' out this week.</p>':'')
      +(L.optOut.length?'<p class="os-note">Optional '+esc(L.optOut.join(', '))+' is left out this week.</p>':'')
      +(L.warn.length?'<p class="os-note os-warn">Heads-up. '+esc(L.warn.join(' · '))+'.</p>':'')
      +(any&&L.onlyDrop.length?'<p class="os-note">With «Only this change» '+esc(L.onlyDrop.join(', '))+' drops out this week.</p>':'')
      +(any&&L.warnBase.length&&L.warnBase.join()!==L.warn.join()?'<p class="os-note os-warn">With «Only this change»: '+esc(L.warnBase.join(' · '))+'.</p>':'')
      +'<div class="os-sheet-b"><button class="btn os-go" data-a="osRebApply">Apply</button>'+(any?'<button class="btn ghost" data-a="osRebOnly">Only this change</button>':'')+'<button class="os-link" data-a="osClose">Cancel</button></div>';
  }else if(S.t==='fuel'){
    const sl=slots(S.d).find(q=>q.key===S.k)||{p:LD.planFor(S.d)},f=fuelFor(sl.p);
    h='<h2>Fueling</h2><p class="os-muted">'+esc(LD.planName(sl.p))+' · about '+(f?f.min:'–')+' min</p>'+(f?fuelHtml(sl.p):'')
      +'<p class="os-note">🟢 1–2.5 h: 30–60 g carbs per hour (ACSM). Under an hour, water is enough.</p>';
  }else if(S.t==='focus'){
    const c=(LD.state.custom||{}).focus||{},kind=weekKind(S.d);
    h='<h2>Week focus</h2><p class="os-muted">Week '+isoWeek(S.d)+' · '+esc(LD.fmtS(S.d))+'</p><label class="os-fl" for="os-f-t">What is this week about?</label><textarea id="os-f-t" class="in" rows="3" placeholder="'+esc(FOCUS_DEF[kind])+'">'+esc(c[S.d]||'')+'</textarea>'
      +'<div class="os-sheet-b"><button class="btn os-go" data-a="osSaveFocus">Save</button></div>';
  }else if(S.t==='goal'){
    const g=(LD.state.custom||{}).goal||{};
    h='<h2>Season goal</h2><label class="os-fl" for="os-g-t">Goal</label><input class="in" id="os-g-t" value="'+esc(g.t||'')+'" placeholder="e.g. 5 km under 21:00">'
      +'<label class="os-fl" for="os-g-d">Date</label><input class="in" id="os-g-d" type="date" value="'+esc(g.date||'')+'">'
      +'<label class="os-fl" for="os-g-b">Show the latest test result</label><select class="sel" id="os-g-b"><option value="">none</option>'+(LD.BM||[]).map(b=>'<option value="'+b.id+'"'+(g.b===b.id?' selected':'')+'>'+esc(b.n)+'</option>').join('')+'</select>'
      +'<div class="os-sheet-b"><button class="btn os-go" data-a="osSaveGoal">Save</button>'+(g.t?'<button class="os-link" data-a="osDelGoal">Remove goal</button>':'')+'</div>';
  }
  return '<div class="os-sheet-bg" data-a="osClose"></div><div class="os-sheet" role="dialog" aria-modal="true" aria-labelledby="os-sheet-h" tabindex="-1"><button class="os-sheet-x" data-a="osClose" aria-label="Close">×</button>'+h.replace('<h2>','<h2 id="os-sheet-h" tabindex="-1">')+'</div>';
}

/* ================= PLAN ================= */
/* the block timeline comes from state.plan.phases: from the start of the current phase (max. 12 weeks back)
   to the end of the phases ahead (at least 6 weeks ahead, at most 26 weeks in all) */
function blockSpan(t){
  const plan=LD.state.plan||{},cur=window.LDPlan.phaseAt(plan,t);
  const from=cur&&cur.from&&cur.from>LD.add(t,-84)?LD.monday(cur.from):LD.add(LD.monday(t),-14);
  let end=LD.add(t,41);
  (plan.phases||[]).forEach(p=>{if(!p||!p.from)return;const e=p.to||LD.add(p.from,27);if(e>=t&&p.from<=LD.add(from,181)&&e>end)end=e;});
  if(end>LD.add(from,181))end=LD.add(from,181);
  end=LD.add(LD.monday(end),6);
  return {from:from,to:end,span:LD.diff(from,end)+1};
}
const segCls=n=>/deload|travel|trip/i.test(n)?'deload':/test/i.test(n)?'tests':/before|prep/i.test(n)?'pre':/rest|off|break/i.test(n)?'rest':'build';
const MARK_GAP=24; /* % of the block: a mark is up to 90 px wide, the block about 330 px on a phone */
function blockHtml(t){
  const B=blockSpan(t),from=B.from,to=B.to,span=B.span,plan=LD.state.plan||{};
  const seg=[];
  for(let i=0;i<span;i++){
    const d=LD.add(from,i),ph=window.LDPlan.phaseAt(plan,d),key=ph?ph.from+'|'+ph.name:'-',l=seg[seg.length-1];
    if(l&&l.key===key)l.n++;else seg.push({key:key,name:ph?(ph.name||'Phase'):'Base',m:d,n:1});
  }
  const pos=d=>Math.max(0,Math.min(100,LD.diff(from,d)/span*100));
  /* labels only in segments wide enough (about 4 weeks); every phase is in the legend below with its dates */
  let h='<div class="os-block"><div class="os-track">';
  seg.forEach(s=>{const wide=s.n>=14&&s.n/span>=Math.min(.3,Math.max(.12,(s.name.length*7+24)/340));h+='<div class="os-seg '+segCls(s.name)+(wide?'':' narrow')+'" style="left:'+pos(s.m).toFixed(2)+'%;width:'+(s.n/span*100).toFixed(2)+'%" title="'+esc(s.name+' · '+LD.fmtS(s.m))+'">'+(wide?'<span>'+esc(s.name)+'</span>':'')+'</div>';});
  h+='<div class="os-now" style="left:'+pos(t).toFixed(2)+'%"><b>Now</b></div></div>';
  /* two tests close together (e.g. a week apart) go on two rows instead of overlapping, each with its date (Audit 2 #18) */
  const last=[-99,-99];let two=false,mk='';
  let mL=false,mR=false;
  for(let i=0;i<span;i++){const d=LD.add(from,i),nm=testName(LD.planFor(d));if(nm){const x=pos(d);if(x<12)mL=true;if(x>88)mR=true;
    const row=x-last[0]>=MARK_GAP?0:x-last[1]>=MARK_GAP?1:0;last[row]=x;if(row)two=true;
    mk+='<div class="os-mark'+(row?' r2':'')+'" style="left:'+x.toFixed(2)+'%"><i></i><b>'+esc(nm)+'</b><small>'+esc(LD.fmtS(d))+'</small></div>';}}
  h+='<div class="os-marks'+(two?' two':'')+'">'+mk;
  /* a test mark close to an end already says its date: the end label would sit right under it */
  h+='</div><div class="os-ends"><span'+(mL?' class="os-endh"':'')+'>'+esc(LD.fmtS(from))+'</span><span'+(mR?' class="os-endh"':'')+'>'+esc(LD.fmtS(to))+'</span></div>';
  h+='<ul class="os-phl">'+seg.map(s=>{const e=LD.add(s.m,s.n-1),cur=s.m<=t&&t<=e;return '<li'+(cur?' class="cur"':'')+'><i class="os-seg-dot '+segCls(s.name)+'" aria-hidden="true"></i><b>'+esc(s.name)+'</b><span>'+esc(LD.fmtS(s.m))+' – '+esc(LD.fmtS(e))+' · '+(s.n>=14?Math.round(s.n/7)+' wk':s.n+' d')+'</span></li>';}).join('')+'</ul></div>';
  return h;
}
const TEST_BENCH={FTP:'ftp',K5:'k5',VO4:'vo2'};
/* ================= WEEK REVIEW (js/review.js): numbers of the week + three quick inputs, saved per ISO week in state.wreviews ================= */
function reviewInput(m){
  const t=LD.T(),days=LD.weekDays(m),RV=window.LDReview,r=rows(),ci=LD.state.checkins||{};
  const code=p=>LD.planName(p); /* one kind of name in the list (the Copy text), not codes next to names */
  /* one count with the states done, moved, skipped (Audit 1 M5): a session moved away counts on the day it moved to;
     a skipped evening and a session swapped for rest without a new day count as skipped */
  const P=window.LDPlan,PT=LD.PT||{};
  const rdays=days.map(d=>{
    const x=dayOf(d),auto=LD.planAuto(d),out=[],autoPm=P.pmFor(LD.state.plan,d,PT);
    const gone=(p,to)=>{if(!p||p.k==='r')return;out.push(to?{code:code(p),plannedCode:code(p),state:'moved',to:DAYN[dw(to)],opt:!!p.opt}:{code:code(p),plannedCode:code(p),state:'skipped',opt:!!p.opt});};
    if(x.skip)gone(auto,x.movedTo);
    else if(x.plan&&PT[x.plan]&&PT[x.plan].k==='r')gone(auto,x.movedTo);
    if(x.skipPm&&x.whyPm!=='not in the week before the switch')gone(autoPm,x.movedToPm);
    slots(d).forEach(sl=>{
      if(sl.p.k==='r')return;
      const from=sl.key==='main'?x.movedFrom:sl.key==='pm'?x.movedFromPm:null;
      const planned=from?code(sl.p):sl.key==='main'&&auto&&auto.k!=='r'?code(auto):code(sl.p);
      const st=isDone(d,sl)?'done':d>t?'open':d===t&&!lateNow(sl.key)?'open':'missed';
      out.push(Object.assign({code:code(sl.p),plannedCode:planned,state:st,opt:!!sl.p.opt},from?{from:DAYN[dw(from)]}:{}));
    });
    return {d:d,slots:out};
  });
  const mins={Strength:0,Run:0,Ride:0,Other:0};
  done(m,LD.add(m,6)).forEach(z=>{mins[kindOf(z)]+=sessMin(z);});
  const amp={};
  days.forEach(d=>{if(d>t)return;const x=r[d],V=x?verdictFor(x,d):null;let a=V?V.a:null;if((ci[d]||{}).sick)a='sick';if(a)amp[d]=a;}); /* the colour of the day's verdict */
  const hb=baseline('hrv',m);
  return {mon:m,days:rdays,mins:mins,rows:r,hrvBase:hb.m!=null?{mean:hb.m}:null,ampel:amp,weights:LD.state.weights,checkins:ci};
}
function reviewHtml(m,compact){
  const RV=window.LDReview;if(!RV)return '';
  const R=RV.weekReview(reviewInput(m)),k=RV.weekKey(m),sv=(LD.state.wreviews||{})[k]||{};
  /* first start: nothing logged or synced yet, so no «2 skipped» for the built-in plan (Audit 2 #33) */
  if(!R.done&&!(LD.state.sessions||[]).length&&!Object.keys(rows()).length&&!sv.note&&!sv.good&&!sv.change)
    return '<p class="os-empty">The review starts with your first logged or synced session.</p>';
  /* on a weekday this week's review is one line; the full one comes at the weekend or on request */
  if(compact&&!LD.ui.revOpen)return '<div class="os-panel os-pad os-revc"><span><b>'+R.done+' / '+R.planned+'</b> done'+(R.skipped?' · '+R.skipped+' skipped':'')+' · '+(R.mins.total/60).toFixed(1)+' h</span><button class="os-link" data-a="osRevOpen">Full review</button></div>';
  const dot=(c,n)=>n?'<span class="os-ad '+c+'"><i></i>'+n+'</span>':'';
  const sg=v=>(v>=0?'+':'')+String(v),sgk=v=>(v>=0?'+':'')+v.toFixed(1); /* decimal point in the English screen; weight with one decimal */
  const st=statsGrid([
    stat('Sessions',R.done+' / '+R.planned,'done',[R.moved?R.moved+' moved':'',R.swapped?R.swapped+' swapped':'',R.skipped?R.skipped+' skipped':''].filter(Boolean).join(' · ')||(R.optDone?R.optDone+' optional':'')),
    stat('Time',(R.mins.total/60).toFixed(1),'h','Lift '+Math.round(R.mins.Strength)+' · Run '+Math.round(R.mins.Run)+' · Bike '+Math.round(R.mins.Ride)+' min'),
    stat('Sleep',R.sleepAvg!=null?fmtH(R.sleepAvg).replace(' ',''):'–','','average'),
    stat('HRV',R.hrvAvg!=null?R.hrvAvg:'–','ms',R.hrvPct!=null?sg(R.hrvPct)+' % vs your baseline':'average'),
    stat('Traffic light',{h:R.ampelN?dot('g',R.ampel.green)+dot('y',R.ampel.yellow)+dot('r',R.ampel.red)+dot('s',R.ampel.sick):'–'},'',R.ampelN+' days'),
    stat('Weight',R.weight!=null?String(R.weight):'–','kg',R.weightDelta!=null?sgk(R.weightDelta)+' kg vs last week':'average'),
    stat('Check-in',R.feelAvg!=null?String(R.feelAvg):'–','/10','average')]);
  const mk='data-m="'+m+'"';
  return '<div class="os-panel os-pad os-rev">'+st
    +'<div class="os-subh">How was the week? <small>1–10</small></div><div class="os-scale" role="group" aria-label="Week grade">'+[1,2,3,4,5,6,7,8,9,10].map(n=>'<button class="'+(+sv.note===n?'on':'')+'" aria-pressed="'+(+sv.note===n)+'" data-a="osRevNote" '+mk+' data-v="'+n+'">'+n+'</button>').join('')+'</div>'
    +'<label class="os-fl" for="os-rv-g">Good</label><input class="in" id="os-rv-g" data-bind="wreviews|'+k+'|good" value="'+esc(sv.good||'')+'" placeholder="What went well?" maxlength="200">'
    +'<label class="os-fl" for="os-rv-c">Change</label><input class="in" id="os-rv-c" data-bind="wreviews|'+k+'|change" value="'+esc(sv.change||'')+'" placeholder="What to change next week?" maxlength="200">'
    +'<div class="btns"><button class="btn" data-a="osRevCopy" '+mk+'>Copy for Claude</button></div></div>';
}

function plan(){
  const t=LD.T(),ui=LD.ui,st=LD.state;
  if(!ui.osw)ui.osw=LD.monday(t);
  const m=ui.osw,days=LD.weekDays(m),tests=nextTests(t,4);
  let h=hero('Plan · Week '+isoWeek(t),
    tests[0]?esc(tests[0].n)+' in '+tests[0].in+' days.':'Train, recover, repeat.',
    tests[1]?'Then '+tests.slice(1).map(q=>esc(q.n)).join(', ')+'.':'',
    ['Rewritten after every test'],null);
  h+=sec('Block',blockHtml(t),'<span class="os-muted">'+Math.round(blockSpan(t).span/7)+' weeks</span>','os-flat');
  let w='<div class="os-days">';
  days.forEach(d=>{
    const x=dayOf(d),logged=done(d,d),any=slots(d).some(sl=>isDone(d,sl)),work=slots(d).some(sl=>sl.p.k!=='r'&&!sl.p.opt); /* skipping an optional session is never "not logged" */
    /* before the plan: the day shows what was logged, by name, instead of "No plan yet" */
    const KC={Strength:['lift','Lift'],Run:['run','Run'],Ride:['bike','Bike'],Other:['endu','Cardio']};
    const noPlan=slots(d).every(sl=>sl.p.id==='NOPLAN'),sls=noPlan&&logged.length?logged.map(z=>({key:'log',p:{k:'x',t:logName(z)},log:KC[kindOf(z)]||KC.Other,min:sessMin(z)})):noPlan&&d<t?[]:slots(d); /* a past day before the plan without a log: «No training logged», not «No plan yet» */
    w+='<div class="os-day'+(d===t?' today':'')+(d<t?' past':'')+(x.why||x.whyPm?' chg':'')+'" role="button" tabindex="0" data-a="osDay" data-date="'+d+'"><span class="os-dh"><b>'+DAYN[dw(d)]+'</b><small>'+(d===t?'Today':pd(d).getDate()+' '+MON[pd(d).getMonth()])+'</small>'+(d>=t?wxTile(d):'')+'</span>'
      +'<span class="os-dsl">'+(sls.length?sls.map(sl=>{if(sl.log)return '<span class="os-dsi ok"><span class="os-chip '+sl.log[0]+'">'+sl.log[1]+'</span><span class="os-dt">'+esc(sl.p.t)+'</span><small>'+sl.min+' min</small></span>';
        const ty=typeOf(sl.p),op=sl.p.opt&&sl.p.k!=='r',md=sl.key==='main'?x.mode:sl.key==='pm'?x.modePm:null;return '<span class="os-dsi'+(isDone(d,sl)?' ok':'')+(op?' opt':'')+'"><span class="os-chip '+ty.c+'">'+ty.t+'</span><span class="os-dt">'+esc(LD.planName(sl.p))+'</span>'+(op?'<span class="os-optb">optional</span>':'')+(sl.at?'<small>'+esc(sl.at)+'</small>':'')+(md?'<span class="os-chip mode">'+esc(MODE[md])+'</span>':'')+'</span>';}).join(''):'<span class="os-dt os-skip">'+(noPlan?'No training logged':'Skipped')+'</span>')
      +whyHtml(x)+whyPmHtml(x)
      +(d>=t?'<button class="os-link os-dedit" data-a="osSheet" data-t="adjust" data-d="'+d+'" aria-label="Change '+DAYN[dw(d)]+'">Change</button>'
        :missedSlots(d).length?'<button class="os-link os-dedit" data-a="osSheet" data-t="adjust" data-d="'+d+'" data-k="'+missedSlots(d)[0].key+'" aria-label="Move the missed session of '+DAYN[dw(d)]+'">Move</button>':'')+'</span>'
      +(logged.length?'<span class="os-ok">✓'+(sls[0]&&sls[0].log?'':' '+logged.map(z=>sessMin(z)+' min').join(' + '))+'</span>':any?'<span class="os-ok">✓ done</span>':x.skip?'<span class="os-miss">skipped</span>':d<t&&work?'<span class="os-miss">not logged</span>':'<span></span>')+'</div>';
  });
  /* Week stats sits under the days, so the header keeps one line on 390 px (title + ‹ This week ›) */
  w+='</div><div class="os-undo">'+undoBtn(m)+'<button class="os-link" '+goD('week',null,m)+'>Week stats →</button></div>';
  const nav='<span class="os-wnav"><button class="ib" data-a="osWeekPrev" aria-label="Previous week">‹</button>'+(m!==LD.monday(t)?'<button class="ib t" data-a="osWeekNow">This week</button>':'')+'<button class="ib" data-a="osWeekNext" aria-label="Next week">›</button></span>';
  h+=sec(m===LD.monday(t)?'This week':'Week '+isoWeek(m),w,nav,'os-flat');
  h+=sec('Week focus',weekFrame(m)+(window.LDPlan.hasAB(st.plan,m)?'<div class="os-undo"><button class="os-link" data-a="osAB" data-d="'+m+'">Week '+window.LDPlan.abOf(st.plan,m)+' · switch to '+(window.LDPlan.abOf(st.plan,m)==='A'?'B':'A')+'</button></div>':''));
  h+=sec('Week review',reviewHtml(m,m===LD.monday(t)&&dw(t)<5));
  // tests: date, countdown and the last result
  let tl='';
  tests.forEach(q=>{const bid=TEST_BENCH[q.p.id],b=(LD.BM||[]).find(x=>x.id===bid),es=bid?(st.bench[bid]||[]):[],l=es[es.length-1];
    tl+=row(esc(q.n),esc(LD.fmtS(q.d))+' <em>in '+q.in+' d</em>',l?'last '+(b&&b.time?LD.fmtT(l.v):LD.r1(l.v)+(b&&b.u&&b.u!=='m:ss'?' '+b.u:''))+' · '+LD.fmtS(l.date):'');});
  h+=sec('Tests',tests.length?'<div class="os-panel"><div class="os-list">'+tl+'</div></div>':empty('No tests in the plan yet.'));
  return h+sheet();
}

/* ================= TRAINING ================= */
function trainTop(s){
  const t=LD.T(),p=LD.planFor(s),ty=typeOf(p);
  const nav='<span class="os-wnav"><button class="ib" data-a="dprev" aria-label="Previous day">‹</button>'+(s!==t?'<button class="ib t" data-a="osToday">Today</button>':'')+'<button class="ib" data-a="dnext" aria-label="Next day">›</button></span>';
  const w=watchLifts(s,s)[0],x=dayOf(s),sls=slots(s),main=sls.find(q=>q.key==='main'),fb=fbOf(s,'main');
  /* during a running workout the header shrinks to one line, so the open set sits higher up (Audit 2 #12) */
  const run=s===t&&LD.activeWorkout&&LD.activeWorkout();
  if(run&&LD.ui.tmode!=='hist'&&LD.ui.tmode!=='cardio')return '<header class="os-hero os-hero-run"><div class="os-hl"><div class="os-kick">Training · today · workout running</div><h1 class="os-title">'+esc(LD.planName(p))+'.</h1></div><div class="os-act">'+nav+'</div></header>'+sheet();
  /* «How did it go?» only once there is something to rate: done, logged, or a day that is over */
  const has=main&&p.k!=='r'&&s<=t&&(isDone(s,main)||s<t||LD.state.sessions.some(z=>z.date===s&&LD.sessHasData(z)));
  const skipped=x.skip&&!main&&p.k!=='r';
  let h=hero('Training · '+(s===t?'today':esc(longDate(s))),(skipped?'Skipped: ':'')+esc(LD.planName(p))+'.','',[p.k!=='r'?'<span class="os-chip '+ty.c+'">'+ty.t+'</span>':null,p.d&&p.k!=='r'?esc(String(p.d).split(/[.]/)[0].slice(0,90)):null,w?'Watch: <b>'+esc(w.min)+' min</b>'+(w.hr?' · '+esc(w.hr)+' bpm':''):null],nav);
  if(x.mode)h+='<p class="os-intro"><span class="os-chip mode">'+esc(MODE[x.mode])+'</span> '+esc(modeText(p,x.mode))+'</p>';
  if(x.why||x.whyPm)h+='<p class="os-intro">'+whyHtml(x)+whyPmHtml(x)+' '+undoBtn(LD.monday(s))+'</p>';
  const others=sls.filter(q=>q.key!=='main');
  if(others.length)h+='<p class="os-intro">Also today: '+others.map(q=>'<b>'+esc(LD.planName(q.p))+'</b>'+(q.at?' at '+esc(q.at):'')+(q.key==='pm'&&x.modePm?' <span class="os-chip mode">'+esc(MODE[x.modePm])+'</span> '+esc(modeText(q.p,x.modePm)):'')).join(', ')+(others.some(q=>q.key==='pm'&&x.modePm)?'':'.')+'</p>'; /* the mode text ends with its own full stop */
  h+='<div class="os-trainbar"><button class="btn ghost" data-a="osSheet" data-t="adjust" data-d="'+s+'">Adjust day</button>'+planSelect(s)
    /* a place noted by one tap has no feeling yet: no «Felt undefined/10», «How did it go?» stays (review) */
    +(main&&p.k!=='r'&&fb&&fb.feel!=null?'<span class="os-fb">Felt '+fb.feel+'/10'+(fb.area?' · '+areaW(fb.area).toLowerCase()+' hurt':fb.pain?' · pain':'')+'</span><button class="os-link" data-a="osSheet" data-t="after" data-d="'+s+'" data-k="main">Edit</button>':has?'<button class="btn ghost" data-a="osSheet" data-t="after" data-d="'+s+'" data-k="main">How did it go?</button>':'')+'</div>';
  return h+sheet();
}
function trainBottom(){
  const t=LD.T(),list=done(LD.add(t,-13),t);
  const recent=list.length?'<div class="os-list">'+list.slice(0,8).map(z=>{const k=kindOf(z);
    return row(ico(k)+'<span class="os-rt"><b>'+esc(sessTitle(z))+'</b><small>'+esc(DAYN[dw(z.date)]+' '+LD.fmtS(z.date))+'</small></span>',esc(sessMeta(z))+' <span class="os-chev" aria-hidden="true">›</span>','','os-wo os-tap',' '+(z.gid&&acts(z.date).some(q=>String(q.id)===z.gid)?goD('act',z.gid,z.date):'data-a="osDay" data-date="'+esc(z.date)+'"'));}).join('')+'</div>':empty('Nothing logged in the last 14 days.');
  // load: share by sport (one stacked bar) and hours per week
  const m28=done(LD.add(t,-27),t),mix={};m28.forEach(z=>{const k=kindOf(z);mix[k]=(mix[k]||0)+sessMin(z);});
  const parts=['Strength','Run','Ride','Other'].map(k=>({l:k,v:mix[k]||0,col:KIND_COL[k]})).filter(p=>p.v),tot=parts.reduce((a,p)=>a+p.v,0);
  const w8=[];for(let i=7;i>=0;i--){const mo=LD.add(LD.monday(t),-7*i),v=done(mo,LD.add(mo,6)).reduce((a,z)=>a+sessMin(z),0);w8.push({l:'W'+isoWeek(mo),v:v/60,dim:i===0,tip:'Week '+isoWeek(mo)+' · '+(v/60).toFixed(1)+' h'});}
  let ld='';
  if(tot)ld+='<div class="os-mixbar">'+parts.map(p=>'<i style="flex:'+p.v+';background:'+p.col+'" title="'+p.l+'"></i>').join('')+'</div><div class="os-legend">'+parts.map(p=>'<span><i class="os-dot" style="background:'+p.col+'"></i>'+p.l+' '+Math.round(p.v/tot*100)+' %</span>').join('')+'</div>';
  ld+='<div class="os-subh">Hours per week</div>'+barsSvg(w8,{label:'Training hours per week',min:3,h:150,w:460});
  return '<div class="os-two">'+sec('Last 14 days','<div class="os-panel">'+recent+'</div>')+sec('Load · 28 days','<div class="os-panel">'+ld+'</div>')+'</div>';
}

/* ---------- cardio from Garmin (via intervals.icu): nothing to type in ---------- */
const NOT_CARDIO=/strength|yoga|pilates|breath|meditation|stretch|mobility/;
function acts(s){const r=rows()[s]||{},gd=LD.state.gdel||{};return (r.activities||[]).filter(a=>!gone(a,gd)&&!NOT_CARDIO.test(String(a.type||'').toLowerCase())&&window.LDWatch.sportOfActivity(a.type)!=='strength');}
function actName(a){const t=String(a.type||'');return /virtual_ride|indoor/.test(t)?'Zwift ride':/cycl|ride/.test(t)?'Ride':/run/.test(t)?(a.trainer?'Treadmill run':'Run'):/swim/.test(t)?'Swim':/walk|hik/.test(t)?'Walk':(a.name||'Cardio');}
function actKind(a){const n=actName(a);return /ride/i.test(n)?'Ride':/run/i.test(n)?'Run':'Other';}
function pace(min,km){const x=Math.round(min*60/km);return Math.floor(x/60)+':'+String(x%60).padStart(2,'0');}
/* ---------- endurance (js/endure.js): easy cap before and after, same heartbeat in Progress ---------- */
/* every watch activity with its day, oldest first */
function allActs(){const out=[];Object.keys(rows()).sort().forEach(d=>acts(d).forEach(a=>out.push(Object.assign({d:d},a))));return out;}
/* an easy run or ride: «Easy instead», or a session the plan calls easy (not hard, not a test) → 'run' | 'ride', else null */
function easySport(p,mode){
  if(!p||p.k!=='c'||!window.LDPlan)return null;
  const P=window.LDPlan,tg=P.tagsOf(p.id,p),sp=P.sport(p.id,p);
  if(mode!=='easy'&&(tg.indexOf('easy')<0||tg.indexOf('hard')>=0||tg.indexOf('test')>=0))return null;
  return sp==='run'?'run':sp==='bike'?'ride':null;
}
/* before: «Keep it under 148 bpm» from the newest zones of that sport in intervals.icu */
function capBefore(sp){
  const E=window.LDEndure,c=E&&sp?E.capOf(allActs(),sp):null;
  return c?'<p class="os-cap"><b>Keep it under '+c.bpm+' bpm</b><small>Top of Zone 2 from your intervals.icu zones. Set it as a heart-rate alert on the watch.</small></p>':'';
}
/* after: «Easy kept. 41 of 44 min under 148.» or «Not easy: 17 min above 148. Start slower next time.» */
function capAfter(a){
  const v=a&&window.LDEndure?window.LDEndure.capVerdict(a):null;if(!v)return '';
  return '<p class="os-cap '+(v.kept?'ok':'no')+'">'+(v.kept?'<b>Easy kept.</b> '+v.under+' of '+v.tot+' min under '+v.cap+'.':'<b>Not easy:</b> '+v.above+' min above '+v.cap+'. Start slower next time.')+'</p>';
}
/* the activity that ticked a slot off (watch), or null */
function tickAct(d,sl){const tk=autoMap(d).get(sl.key);return tk&&!tk.own?acts(d).find(a=>String(a.id)===String(tk.id))||null:null;}
/* easy sessions of the last 4 weeks with a watch activity: how many stayed under the cap */
function capWeeks(t){
  let n=0,k=0;if(!window.LDEndure)return {n:0,k:0};
  for(let i=27;i>=0;i--){const d=LD.add(t,-i);slots(d).forEach(sl=>{if(sl.key!=='main'&&sl.key!=='pm')return;if(!easySport(sl.p,slotMode(d,sl)))return;
    const a=tickAct(d,sl),v=a&&window.LDEndure.capVerdict(a);if(v){n++;if(v.kept)k++;}});}
  return {n:n,k:k};
}
/* «After an easy run today: 5:29 /km at 145 bpm · inside your usual range» (needs the curve, 6 easy runs) */
function beatLine(a,s){
  const E=window.LDEndure;if(!E||actKind(a)!=='Run')return '';
  const r=E.sameBeat(allActs().filter(q=>q.d<=s),a.trainer?'belt':'out',s),p=r.line&&r.pts.find(q=>String(q.id)===String(a.id));if(!p)return '';
  const band=r.line[r.pts.indexOf(p)],inside=Math.abs(p.v-band)<=r.band;
  return '<p class="os-note">Same heartbeat: <b>'+paceMS(p.v)+' /km at '+r.ref+' bpm</b> · '+(inside?'inside your usual range':p.v<band?'faster than your usual range':'slower than your usual range (cold, wind, a hill or a tired day can do that)')+'.</p>';
}
/* the curve: one dot per easy run, the median of the last 4 as a line, the usual scatter as a band; faster on top */
function beatSvg(r){
  const W=cw(420),H=150,L=40,R=8,Tp=10,B=22,n=r.pts.length,lab='Pace at '+r.ref+' bpm';
  const vs=r.pts.map(p=>p.v).concat(r.line.map(v=>v-r.band),r.line.map(v=>v+r.band));
  let lo=Math.min.apply(null,vs),hi=Math.max.apply(null,vs);const pad=(hi-lo)*.08||2;lo-=pad;hi+=pad;
  const x=i=>L+(W-L-R)*i/Math.max(1,n-1),y=v=>Tp+(H-Tp-B)*(v-lo)/(hi-lo),f=v=>v.toFixed(1);
  let s='<svg class="os-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(lab)+'">';
  s+='<path d="'+r.line.map((v,i)=>(i?'L':'M')+f(x(i))+' '+f(y(v-r.band))).join(' ')+' '+r.line.map((v,i)=>i).reverse().map(i=>'L'+f(x(i))+' '+f(y(r.line[i]+r.band))).join(' ')+' Z" fill="var(--os-ink)" opacity=".08"/>';
  [lo+pad,hi-pad].forEach(v=>{s+='<text x="'+(L-6)+'" y="'+f(y(v)+4)+'" text-anchor="end">'+esc(paceMS(v))+'</text>';});
  s+='<path d="'+r.line.map((v,i)=>(i?'L':'M')+f(x(i))+' '+f(y(v))).join(' ')+'" fill="none" stroke="var(--os-ink)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
  r.pts.forEach((p,i)=>{const tip=LD.fmtD(p.d)+' · '+paceMS(p.v)+' /km at '+r.ref+' bpm (ran '+paceMS(p.raw)+' at '+p.hr+')';
    s+='<g class="os-hit" data-tip="'+esc(tip)+'"><circle cx="'+f(x(i))+'" cy="'+f(y(p.v))+'" r="10" fill="transparent"/><circle class="os-dotc" cx="'+f(x(i))+'" cy="'+f(y(p.v))+'" r="2.6" fill="var(--os-ink2)"><title>'+esc(tip)+'</title></circle></g>';});
  s+='<text x="'+L+'" y="'+(H-4)+'">'+esc(LD.fmtS(r.pts[0].d))+'</text><text x="'+(W-R)+'" y="'+(H-4)+'" text-anchor="end">'+esc(LD.fmtS(r.pts[n-1].d))+'</text>';
  return LD.chartWrap(s+'</svg>',lab);
}
/* Progress: «Am I getting fitter?» outdoor and treadmill apart, and how many easy days stayed easy */
function enduranceHtml(t){
  const E=window.LDEndure;if(!E)return '';
  const all=allActs(),out=[];
  [['out','Outdoor runs'],['belt','Treadmill runs']].forEach(q=>{
    const r=E.sameBeat(all,q[0],t);if(!r.n)return;
    if(!r.line){out.push('<div class="os-subh">'+q[1]+'</div><p class="os-note">'+r.n+' of '+r.need+' easy runs collected. The curve starts at '+r.need+'.</p>');return;}
    const d=Math.round(Math.abs(r.delta)),when=r.since?'since '+LD.fmtS(r.thenD):'than 8 weeks ago';
    out.push('<div class="os-subh">'+q[1]+'</div><div class="os-beat"><b>At '+r.ref+' bpm you run '+paceMS(r.now)+' /km</b><small>'
      +esc(r.level?'Level · within normal scatter ('+d+' s, scatter ±'+Math.round(r.s)+' s)':d+' s per km '+(r.delta>0?'faster':'slower')+' '+when)+' · '+r.n+' easy runs</small></div>'+beatSvg(r));
  });
  const cw4=capWeeks(t);
  if(cw4.n)out.push('<div class="os-subh">Easy days kept easy · 4 weeks</div><div class="os-beat"><b>'+cw4.k+' of '+cw4.n+'</b><small>at least 80 % of the time under the top of Zone 2</small></div>');
  if(!out.length)return '';
  return sec('Am I getting fitter?','<div class="os-panel os-pad">'+out.join('')
    +'<p class="os-note os-foot2">Easy runs only: from 25 min, 70 % of the time in Zone 1–2, outdoor at most 15 m climb per km. The pace is scaled to one heart rate, an estimate for a narrow range. Dot: one run · line: median of the last 4 · band: your usual scatter. Cold, wind, snow and the wrist sensor move single dots. On the treadmill the pace comes from the watch and can be off. Zwift rides join once power data arrives.</p></div>');
}
const hm=m=>m==null?'–':Math.floor(m/60)+':'+String(Math.round(m%60)).padStart(2,'0');
const planMin=p=>{const v=planMins(p);return v||null;};
function zoneBar(z,title){
  const tot=(z||[]).reduce((a,v)=>a+(v||0),0);if(!tot)return '';
  const col=['#9aa6b8','#8fb8ff','#7fd6c2','#f4cf7a','#f2a37a','#ff8a80','#d39cff'];
  return '<div class="os-zone"><div class="os-zh"><span>'+title+'</span><span class="os-muted">'+z.map((v,i)=>v?'Z'+(i+1)+' '+Math.round(v/tot*100)+'%':null).filter(Boolean).join(' · ')+'</span></div>'
    +'<div class="os-zb">'+z.map((v,i)=>v?'<i style="flex:'+v+';background:'+col[i]+'" title="Zone '+(i+1)+': '+Math.round(v)+' min"></i>':'').join('')+'</div></div>';
}
/* val may be pre-built HTML only when passed as {h:'...'}; everything else is escaped */
function stat(lab,val,unit,sub){return '<div class="os-st"><span>'+esc(lab)+'</span><b>'+(val&&val.h!=null?val.h:esc(val))+(unit?'<small>'+esc(unit)+'</small>':'')+'</b>'+(sub?'<em>'+esc(sub)+'</em>':'')+'</div>';}
function actHtml(a,p,s,easy){
  const k=actKind(a),run=k==='Run',z=LD.state.sessions.find(q=>q.gid===String(a.id)),pm=planMin(p);
  const tm=a.start&&a.start.length>15?a.start.slice(11,16):'';
  let h='<div class="os-act-h">'+ico(k)+'<span class="os-rt"><b>'+esc(actName(a))+'</b><small>'+(tm?esc(tm)+' · ':'')+'from Garmin</small></span>'
    +(pm&&a.min?'<span class="os-pill">'+(a.min>=pm*.9?'✓ ':'')+Math.round(a.min)+' of '+pm+' min planned</span>':'')+'</div>';
  const more='<button class="os-link os-more2" '+goD('act',a.id,s)+'>All stats, zones and trend →</button>';
  h+='<div class="os-stats">'
    +stat('Time',hm(a.min),'')
    +(a.km?stat('Distance',LD.r1(a.km),'km'):'')
    +(run&&a.km&&a.min?stat('Pace',pace(a.min,a.km),'/km'):(a.kmh?stat('Speed',a.kmh,'km/h'):''))
    +(a.watts?stat('Power',Math.round(a.watts),'W',a.np?'NP '+Math.round(a.np):''):'')
    +(a.hr?stat('Heart rate',Math.round(a.hr),'bpm',a.hr_max?'max '+a.hr_max:''):'')
    +(a.load!=null?stat('Load',Math.round(a.load),'',a['if']?'IF '+a['if']:''):'')
    +(a.cad?stat('Cadence',a.cad,run?'spm':'rpm'):'')
    +(a.elev?stat('Climb',a.elev,'m'):'')
    +(a.kcal?stat('Energy',a.kcal,'kcal'):'')
    +(a.stride?stat('Step length',a.stride,'m'):'')
    +(a.gct?stat('Ground contact',a.gct,'ms'):'')
    +(a.vert?stat('Vertical osc.',a.vert,'cm'):'')
    +'</div>';
  if(easy)h+=capAfter(a);
  h+=beatLine(a,s);
  if(a.intv&&a.intv.length)h+='<p class="os-note">Intervals: <b>'+esc(a.intv.join(' · '))+'</b>'+(a.laps?' · '+a.laps+' laps':'')+'</p>';
  h+=zoneBar(a.hrz,'Heart-rate zones')+zoneBar(a.pz,'Power zones');
  if(a.decoup!=null)h+='<p class="os-note">Aerobic decoupling <b>'+esc(a.decoup)+' %</b>'+(Math.abs(a.decoup)<5?' · heart rate stayed steady, solid base.':' · heart rate drifted, the base still needs work.')+'</p>';
  // the one thing to add by hand: how it felt
  const fv=z&&z.feel!=null?z.feel:null;
  h+=more;
  h+='<div class="os-feel"><span>How did it feel?</span><div>'+[1,2,3,4,5,6,7,8,9,10].map(v=>'<button class="'+(fv===v?'on':'')+'" data-a="osFeel" data-id="'+esc(String(a.id))+'" data-date="'+s+'" data-v="'+v+'">'+v+'</button>').join('')+'</div></div>';
  return '<section class="os-panel os-actp">'+h+'</section>';
}
function cardioDay(s,sl){
  /* sl: one session of a two-session day (Training «Morning | Evening»): its plan, and only the activity that ticked it */
  const p=sl?sl.p:LD.planFor(s),t=LD.T(),tk=sl?autoMap(s).get(sl.key):null;
  const list=sl?acts(s).filter(a=>tk&&String(a.id)===tk.id):acts(s);
  const easy=!!easySport(p,slotMode(s,sl||{key:'main'}));
  if(list.length)return list.map(a=>actHtml(a,p,s,easy)).join('');
  const g=window.LDGarmin,last=g&&g.latest?g.latest():null,imp=g&&g.status?agoText(g.status().imp):'';
  /* Easy / Short / On the road: the planned steps and fueling no longer fit, the mode says what to do (50 agents #04) */
  const md=slotMode(s,sl||{key:'main'});
  const st=md?'':stepsHtml(p),fu=md?null:fuelFor(p);
  let h=(md?'<section class="os-panel os-pad os-plan-c"><div class="os-subh">'+esc(MODE[md]||md)+'</div><p class="os-desc">'+esc(modeText(p,md))+'</p></section>':'')+(st||(fu&&fu.g)?'<section class="os-panel os-pad os-plan-c">'+(st?'<div class="os-subh">The session</div>'+st:'')+(fu&&fu.g?'<div class="os-subh">Fueling · about '+fu.min+' min</div>'+fuelHtml(p):'')+'</section>':'')
    +'<section class="os-panel os-wait"><div class="os-big sm">'+(s>t?'Planned.':'Waiting for Garmin.')+'</div><p class="os-desc">'
    +(s>t?'After the session, time, heart rate, power and zones show up here by themselves.':'Garmin → intervals.icu → here, automatically several times a day; the import can run hours late. Nothing to type in.'+(imp?' Last import '+esc(imp)+'.':'')+(last?' Newest watch day: '+esc(LD.fmtS(last))+'.':''))+'</p>'
    +'<div class="os-cta"><button class="btn ghost" data-a="osRefresh">Check now</button><button class="os-link" data-a="tmode" data-m="cardio">Log by hand instead</button></div></section>';
  if(easy&&s>=t){const cb=capBefore(easySport(p,md));if(cb)h='<section class="os-panel os-pad os-plan-c">'+cb+'</section>'+h;}
  {const bs=sl||slots(s).find(x=>x.key==='main'),bo=window.LDBelt&&bs?window.LDBelt.offer(s,bs,md,isDone(s,bs)):'';if(bo)h='<section class="os-panel os-pad os-plan-c">'+bo+'</section>'+h;} /* report 08 «Easy Cap»: the one number before an easy session */
  return h;
}
function doneToday(t){const a=acts(t)[0];return a?'✓ Done · '+hm(a.min)+(a.km?' · '+LD.r1(a.km)+' km':'')+(a.watts?' · '+Math.round(a.watts)+' W':'')+(a.hr?' · '+Math.round(a.hr)+' bpm':''):null;}

/* ================= PROGRESS ================= */
function trend(key,lab,unit,pts,o){
  o=o||{};
  const vals=pts.filter(p=>p.v!=null);
  const last=vals.length?vals[vals.length-1].v:null,first=vals.length?vals[0].v:null;
  const fmt=o.fmt||(v=>Math.round(v*10)/10);
  const dl=last!=null&&first!=null&&vals.length>1?last-first:null,good=dl==null||dl===0||o.neutral?'':((o.lowGood?dl<0:dl>0)?' up':' down');
  let h='<button class="os-tr" '+(o.go||goD('m',key))+'><span class="os-tl"><b>'+lab+'</b><small>'+(o.sub||'')+'</small></span>'
    +'<span class="os-ts">'+(vals.length>1?lineSvg([{pts:pts}],{label:lab,w:90,h:36,axis:false,dates:false,connect:1,band:o.band}):'')+'</span>'
    +'<span class="os-tv"><b>'+(last!=null?fmt(last):'–')+'</b>'+(unit?'<small>'+unit+'</small>':'')+(dl!=null?'<em class="'+good+'">'+(dl>0?'+':dl<0?'−':'±')+fmt(Math.abs(dl))+'</em>':'')+'</span><span class="os-chev" aria-hidden="true">›</span></button>';
  return h;
}
/* ================= PERFORMANCE: volume by sport ================= */
function stackSvg(items,o){
  o=o||{};const W=cw(o.w||760),H=o.h||190,B=22,Tp=8,L=30,n=items.length,gap=n>14?3:Math.min(8,(W-L)/n/4),bw=(W-L-gap*(n-1))/n;
  const mx=Math.max(1,Math.max.apply(null,items.map(i=>i.parts.reduce((a,q)=>a+q.v,0))));
  const sc=v=>(H-Tp-B)*v/mx,every=W/n<34?Math.ceil(34/(W/n)):1;
  let s='<svg class="os-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(o.label||'')+'">';
  /* a scale: lines at round hours (2, 5 or 10 h apart) with their value */
  const st=mx>20?10:mx>8?5:mx>3?2:1;
  for(let v=st;v<=mx;v+=st){const yy=(H-B-sc(v)).toFixed(1);s+='<line x1="'+L+'" x2="'+W+'" y1="'+yy+'" y2="'+yy+'" class="os-grid"/><text x="'+(L-6)+'" y="'+(+yy+4).toFixed(1)+'" text-anchor="end">'+v+' h</text>';}
  items.forEach((it,i)=>{
    const x0=L+i*(bw+gap);let y=H-B,tot=0,g='';
    it.parts.forEach(q=>{if(!q.v)return;const hh=sc(q.v);y-=hh;tot+=q.v;
      g+='<rect x="'+x0.toFixed(1)+'" y="'+(y+1).toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(1,hh-2).toFixed(1)+'" rx="3" fill="'+q.col+'" opacity="'+(it.dim?.5:.95)+'"><title>'+esc(it.tip+' · '+q.l+' '+q.v.toFixed(1)+' h')+'</title></rect>';});
    if(!tot)g+='<rect x="'+x0.toFixed(1)+'" y="'+(H-B-4)+'" width="'+bw.toFixed(1)+'" height="4" rx="2" fill="var(--os-ink)" opacity=".18"/>';
    const tip=it.tip+(tot?' · '+it.parts.filter(q=>q.v).map(q=>q.l+' '+q.v.toFixed(1)+' h').join(', '):'');
    s+='<g class="os-hit" data-tip="'+esc(tip)+'"><rect x="'+x0.toFixed(1)+'" y="0" width="'+bw.toFixed(1)+'" height="'+(H-B)+'" fill="transparent"/>'+g+'</g>';
    if(it.l&&i%every===(n-1)%every)s+='<text x="'+(x0+bw/2).toFixed(1)+'" y="'+(H-4)+'" text-anchor="middle">'+esc(it.l)+'</text>';
  });
  return LD.chartWrap(s+'</svg>',o.label);
}
function perf(t){
  const R=LD.ui.osPR||84,from=LD.add(t,-R+1),list=done(from,t),r=rows();
  const K=['Strength','Run','Ride','Other'],min={},km={Run:0,Ride:0};let load=0,bestRun=null,bestRide=null;
  list.forEach(z=>{const k=kindOf(z),m=sessMin(z);min[k]=(min[k]||0)+m;const d=num(z.dist);
    if(d&&km[k]!=null)km[k]+=d;
    if(k==='Run'&&d&&(!bestRun||d>bestRun.v))bestRun={v:d,d:z.date};
    if(k==='Ride'&&m&&(!bestRide||m>bestRide.v))bestRide={v:m,d:z.date,km:d};});
  Object.keys(r).forEach(d=>{if(d>=from&&d<=t)(r[d].activities||[]).forEach(a=>{if(num(a.load))load+=num(a.load);});});
  const tot=K.reduce((a,k)=>a+(min[k]||0),0);
  const weeks=Math.ceil(R/7),wk=[];let bestWk=null;
  for(let i=weeks-1;i>=0;i--){const mo=LD.add(LD.monday(t),-7*i),ds=done(mo,LD.add(mo,6)),mm={};ds.forEach(z=>{const k=kindOf(z);mm[k]=(mm[k]||0)+sessMin(z);});
    const h=K.reduce((a,k)=>a+(mm[k]||0),0)/60;if(!bestWk||h>bestWk.v)bestWk={v:h,m:mo};
    wk.push({l:weeks>14?(i%4===0?'W'+isoWeek(mo):''):weeks>6?(i%2===0?'W'+isoWeek(mo):''):'W'+isoWeek(mo),dim:i===0,tip:'Week '+isoWeek(mo)+' · '+h.toFixed(1)+' h',parts:K.map(k=>({l:k,v:(mm[k]||0)/60,col:KIND_COL[k]}))});}
  const legend='<div class="os-legend">'+K.filter(k=>min[k]).map(k=>'<span><i class="os-dot" style="background:'+KIND_COL[k]+'"></i>'+k+' '+(min[k]/60).toFixed(1)+' h</span>').join('')+'</div>';
  let h=statsGrid([stat('Time',(tot/60).toFixed(1),'h',(tot/60/weeks).toFixed(1)+' h per week'),stat('Sessions',list.length,'',Math.round(list.length/weeks*10)/10+' per week'),
    km.Run?stat('Run',LD.r1(km.Run),'km'):null,km.Ride?stat('Ride',LD.r1(km.Ride),'km'):null,load?stat('Load',Math.round(load),'',Math.round(load/weeks)+' per week'):null]);
  h+='<div class="os-subh">Hours per week, by sport</div>'+stackSvg(wk,{label:'Training hours per week by sport'})+legend;
  const rec=[bestWk&&bestWk.v?row('<span class="os-when">Biggest week</span>','Week '+isoWeek(bestWk.m)+' · <b>'+bestWk.v.toFixed(1)+' h</b>',''):'',
    bestRun?row('<span class="os-when">Longest run</span>',esc(LD.fmtS(bestRun.d))+' · <b>'+LD.r1(bestRun.v)+' km</b>',''):'',
    bestRide?row('<span class="os-when">Longest ride</span>',esc(LD.fmtS(bestRide.d))+' · <b>'+hm(bestRide.v)+'</b>'+(bestRide.km?' · '+LD.r1(bestRide.km)+' km':''),''):''].join('');
  if(rec)h+='<div class="os-subh">Records in this range</div><div class="os-list">'+rec+'</div>';
  return '<div class="os-panel os-pad">'+h+'</div>';
}
function prRange(){const r=LD.ui.osPR||84;return '<div class="seg os-range">'+[[28,'4 weeks'],[84,'12 weeks'],[182,'6 months']].map(v=>'<button class="'+(r===v[0]?'on':'')+'" data-a="osPRange" data-v="'+v[0]+'">'+v[1]+'</button>').join('')+'</div>';}
/* ================= PROGRESS: records, form, curves (data from the daily import; every block hides itself without data) ================= */
const ff=sec2=>{sec2=Math.round(sec2);const h=Math.floor(sec2/3600),m=Math.floor(sec2%3600/60),x=sec2%60;return h?h+':'+String(m).padStart(2,'0')+':'+String(x).padStart(2,'0'):m+':'+String(x).padStart(2,'0');};
const GX=()=>window.LDGarmin||{};
function curveAt(set,x){const i=set&&set.x?set.x.indexOf(x):-1;return i<0?null:{v:set.v[i],d:set.d?set.d[i]:null};}
function recordsHtml(){
  const g=GX(),cv=(g.curves&&g.curves())||{},rc=(g.records&&g.records())||{},pw=cv.power||{},pc=cv.pace||{},out=[];
  const best=(c,x)=>curveAt(c.all,x)||curveAt(c.year,x);
  const add=(lab,val,d,sub)=>out.push(row('<span class="os-when">'+lab+'</span>',(d?esc(LD.fmtS(d))+' · ':'')+'<b>'+val+'</b>',sub||''));
  [[5000,'5 km'],[10000,'10 km']].forEach(q=>{const b=best(pc,q[0]);if(b&&b.v)add(q[1],ff(b.v),b.d,pace(b.v/60,q[0]/1000)+' /km');});
  if(rc.ftp&&rc.ftp.w)add('FTP',rc.ftp.w+' W',rc.ftp.since,rc.ftp.since?'current, unchanged since then':'current');
  [[300,'Best 5 min'],[1200,'Best 20 min'],[3600,'Best 60 min']].forEach(q=>{const b=best(pw,q[0]);if(b&&b.v)add(q[1],b.v+' W',b.d);});
  if(rc.long_ride&&num(rc.long_ride.km))add('Longest ride',LD.r1(rc.long_ride.km)+' km',rc.long_ride.date,num(rc.long_ride.min)?hm(rc.long_ride.min)+' h':'');
  if(rc.long_run&&num(rc.long_run.km))add('Longest run',LD.r1(rc.long_run.km)+' km',rc.long_run.date,num(rc.long_run.min)?hm(rc.long_run.min)+' h':'');
  if(!out.length)return '';
  return sec('Records','<div class="os-panel os-pad"><div class="os-list">'+out.join('')+'</div><p class="os-note os-foot2">Best efforts: all time. Longest ride and run: last 12 months. FTP: the current setting in intervals.icu.</p></div>');
}
function formHtml(t){
  const C=series('ctl',90,t),A=series('atl',90,t);
  if(C.filter(p=>p.v!=null).length<14||A.filter(p=>p.v!=null).length<14)return '';
  const lc=C.filter(p=>p.v!=null).pop().v,la=A.filter(p=>p.v!=null).pop().v,tsb=lc-la;
  const st=tsb>5?'fresh':tsb>=-10?'neutral':tsb>=-30?'building':'very tired';
  const chart=lineSvg([{pts:C,name:'Fitness'},{pts:A,dash:1,col:'var(--os-ink2)',name:'Fatigue'}],{label:'Fitness and fatigue, 90 days',h:150,w:420,connect:1,fy:v=>String(Math.round(v))});
  return sec('Fitness, fatigue, form · 90 days','<div class="os-panel os-pad">'+chart
    +'<div class="os-legend"><span><i class="os-li1"></i>Fitness (CTL)</span><span><i class="os-li2"></i>Fatigue (ATL)</span></div>'
    +statsGrid([stat('Fitness',Math.round(lc),'CTL'),stat('Fatigue',Math.round(la),'ATL'),stat('Form',(tsb>0?'+':tsb<0?'−':'')+Math.abs(Math.round(tsb)),'TSB',st)])
    +'<p class="os-note os-foot2">Fitness is your average daily load over about six weeks, fatigue over about one week. Form is fitness minus fatigue: around zero or slightly negative means you are absorbing the training, strongly negative means a rest day is due, clearly positive means fresh.</p></div>');
}
/* a curve on a log x axis; o.invert puts the smaller value (faster pace) at the top */
function curveSvg(sets,o){
  const W=cw(360),H=170,L=44,R=10,Tp=10,B=22,pts=[].concat.apply([],sets.map(s=>s.x.map((x,i)=>({x:x,v:s.v[i]}))));
  if(pts.length<3)return '';
  const xl=Math.log(Math.min.apply(null,pts.map(p=>p.x))),xh=Math.log(Math.max.apply(null,pts.map(p=>p.x)));
  let lo=Math.min.apply(null,pts.map(p=>p.v)),hi=Math.max.apply(null,pts.map(p=>p.v));const pad=(hi-lo)*.1||1;lo-=pad;hi+=pad;
  const X=v=>L+(W-L-R)*(Math.log(v)-xl)/Math.max(1e-9,xh-xl),Y=v=>{const f=(v-lo)/(hi-lo);return Tp+(H-Tp-B)*(o.invert?f:1-f);};
  let s='<svg class="os-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(o.label)+'">';
  [lo+pad,hi-pad].forEach(v=>{s+='<text x="'+(L-6)+'" y="'+(Y(v)+3).toFixed(1)+'" text-anchor="end">'+esc(o.fy(v))+'</text>';});
  o.ticks.forEach(q=>{if(Math.log(q[0])<xl-1e-9||Math.log(q[0])>xh+1e-9)return;s+='<text x="'+X(q[0]).toFixed(1)+'" y="'+(H-4)+'" text-anchor="middle">'+q[1]+'</text>';});
  sets.forEach(st=>{
    s+='<path d="'+st.x.map((x,i)=>(i?'L':'M')+X(x).toFixed(1)+' '+Y(st.v[i]).toFixed(1)).join(' ')+'" fill="none" stroke="'+(st.col||'var(--os-ink)')+'" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"'+(st.dash?' stroke-dasharray="4 4"':'')+'/>';
    st.x.forEach((x,i)=>{const tp=(st.dash?'Last 42 days':'12 months')+' · '+o.tip(x,st.v[i]);
      s+='<g class="os-hit" data-tip="'+esc(tp)+'"><circle cx="'+X(x).toFixed(1)+'" cy="'+Y(st.v[i]).toFixed(1)+'" r="12" fill="transparent"/><circle class="os-dotc" cx="'+X(x).toFixed(1)+'" cy="'+Y(st.v[i]).toFixed(1)+'" r="2.4" fill="'+(st.col||'var(--os-ink)')+'"><title>'+esc(tp)+'</title></circle></g>';});
  });
  return LD.chartWrap(s+'</svg>',o.label);
}
function curvesHtml(){
  const cv=(GX().curves&&GX().curves())||{},out=[];
  const legend='<div class="os-legend"><span><i class="os-li1"></i>Best of the last 12 months</span><span><i class="os-li2"></i>Last 42 days</span></div>';
  const mk=(c,xs,fmtV)=>{const yr=c.year||c.all,d42=c.d42;if(!yr||!d42&&!yr)return null;
    const rows2=xs.map(q=>{const a=curveAt(yr,q[0]),b=curveAt(d42,q[0]);return a||b?[q[1],a?fmtV(a.v,q[0]):'–',b?fmtV(b.v,q[0]):'–']:null;}).filter(Boolean);
    return {yr:yr,d42:d42,rows:rows2};};
  const pw=cv.power&&mk(cv.power,[[5,'5 s'],[60,'1 min'],[300,'5 min'],[1200,'20 min'],[3600,'60 min']],v=>v+' W');
  if(pw&&pw.yr.x.length>2){const sets=[{x:pw.yr.x,v:pw.yr.v}].concat(pw.d42&&pw.d42.x.length?[{x:pw.d42.x,v:pw.d42.v,dash:1,col:'var(--os-ink2)'}]:[]);
    out.push(sec('Power curve','<div class="os-panel os-pad">'+curveSvg(sets,{label:'Power curve',ticks:[[5,'5 s'],[60,'1 min'],[300,'5 min'],[1200,'20 min'],[3600,'1 h']],fy:v=>Math.round(v)+' W',tip:(x,v)=>(x>=60?Math.round(x/60)+' min':x+' s')+' · '+v+' W'})+legend+(pw.rows.length?tbl(['Duration','12 months','42 days'],pw.rows):'')+'</div>'));}
  const pc=cv.pace&&mk(cv.pace,[[1000,'1 km'],[5000,'5 km'],[10000,'10 km'],[21097,'Half']],t=>ff(t));
  if(pc&&pc.yr.x.length>2){const sp=(set)=>({x:set.x,v:set.x.map((x,i)=>set.v[i]/(x/1000))});
    const a=sp(pc.yr),sets=[a].concat(pc.d42&&pc.d42.x.length?[Object.assign(sp(pc.d42),{dash:1,col:'var(--os-ink2)'})]:[]);
    out.push(sec('Pace curve','<div class="os-panel os-pad">'+curveSvg(sets,{label:'Pace curve',invert:1,ticks:[[400,'400 m'],[1000,'1 km'],[5000,'5 km'],[10000,'10 km'],[21097,'21 km']],fy:v=>paceMS(v),tip:(x,v)=>(x>=1000?x/1000+' km':x+' m')+' · '+paceMS(v)+' /km'})+legend+(pc.rows.length?tbl(['Distance','12 months','42 days'],pc.rows):'')+'<p class="os-note os-foot2">Table: best time. Faster is higher in the chart. Where the dashed line is above the solid one, you are currently at your best.</p></div>'));}
  return out.join('');
}
/* seconds → m:ss, rounded first (299.6 s was «4:60») (50 agents #14) */
function paceMS(v){const s=Math.round(v);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
function prog(){
  const t=LD.T(),m=morning(t),x=m?m.x:{},r=rows();
  const H28=series('hrv',28,t),R28=series('rhr',28,t);
  const avg=a=>mean(a.filter(p=>p.v!=null).map(p=>p.v));
  const hNow=avg(H28.slice(-14)),hOld=avg(H28.slice(0,14)),rNow=avg(R28.slice(-14)),rOld=avg(R28.slice(0,14));
  /* same verdict as Today (assess); the 14-day trend is the second line, never a contradicting "in range" */
  const A=assess(t);
  let title='Holding steady.',dim='',trendTxt='';
  if(hNow!=null&&hOld!=null&&rNow!=null&&rOld!=null){
    if(hNow>=hOld&&rNow<=rOld){title='Your body is adapting.';trendTxt='14 days: HRV up, resting HR down.';}
    else if(hNow<hOld-3&&rNow>rOld+1){title='Recovery is lagging.';trendTxt='14 days: HRV down, resting HR up.';}
    else trendTxt='14 days: HRV and resting HR about level.';
  }else if(!A.m){title='Waiting for watch data.';dim='No watch data yet. It arrives automatically via intervals.icu.';}
  if(A.v){title=ADVICE[A.v][0];dim=A.range||'';}
  else if(A.out)dim=A.range;
  const H7=[];for(let i=27;i>=0;i--){const d=LD.add(t,-i);H7.push({d:d,v:hrv7(LD.add(d,-1),r)});} /* the week the verdict of day d uses: the 7 nights before it */
  const vo2=(LD.state.bench.vo2||[]).slice(-12).map(e=>({d:e.date,v:e.v}));
  let h=hero('Progress',title,dim,trendTxt?[esc(trendTxt)]:[],null);
  /* the page is long: jump marks to its four parts */
  h+='<nav class="os-jump" aria-label="Jump to">'+[['train','Training'],['rec','Recovery'],['str','Strength'],['body','Tests & weight']].map(q=>'<button class="os-jc" data-a="osJump" data-id="pj-'+q[0]+'">'+q[1]+'</button>').join('')+'</nav>';
  h+='<div id="pj-train" class="os-anchor"></div>'+sec('Training',perf(t),prRange());
  h+=enduranceHtml(t)+recordsHtml()+formHtml(t)+curvesHtml();
  let tr='';
  const N=normalRange();
  tr+=trend('rd','HRV · 7 days','ms',H7,{sub:'the trend behind the verdict',band:N&&N.hrv,fmt:v=>Math.round(v),go:goD('rd')});
  tr+=trend('hrv','HRV','ms',H28,{sub:N?'normal '+N.hrv.join('–'):'',band:N&&N.hrv,fmt:v=>Math.round(v)});
  tr+=trend('rhr','Resting HR','bpm',R28,{sub:N?'normal '+N.rhr.join('–'):'',band:N&&N.rhr,lowGood:1,fmt:v=>Math.round(v)});
  tr+=trend('sl','Sleep','h',series('sleep_h',28,t),{sub:'goal 8 h',band:[8,9],fmt:v=>Math.round(v*10)/10,go:goD('sleep')});
  if(series('ctl',42,t).some(p=>p.v!=null))tr+=trend('ctl','Fitness','CTL',series('ctl',42,t),{sub:'42 days, from intervals.icu',fmt:v=>Math.round(v)});
  if(vo2.length)tr+=trend('vo2','VO₂max','',vo2,{sub:'Garmin estimate',fmt:v=>Math.round(v)});
  h+='<div id="pj-rec" class="os-anchor"></div>'+sec('Recovery · 28 days','<div class="os-panel os-trends">'+tr+'</div>');
  // more from the watch, only what has data
  let mo='';
  [['bb_high','Body battery','','peak of the day'],['steps','Steps','','per day'],['stress','Stress','','Garmin, lower is calmer'],['sleep_hr','Sleeping HR','bpm','average during sleep'],
   ['spo2','SpO₂','%','overnight'],['resp','Respiration','br/min','overnight'],['hrv_sdnn','HRV (SDNN)','ms','second HRV measure'],['atl','Fatigue','ATL','7-day load'],['ramp','Ramp rate','/wk','fitness change per week'],['body_fat','Body fat','%','from the scale'],['weight_kg','Weight (scale)','kg','from intervals.icu']].forEach(q=>{
    const pts=series(q[0],28,t);if(pts.some(p=>p.v!=null))mo+=trend(q[0],q[1],q[2],pts,{sub:q[3],fmt:(METRIC[q[0]]||{}).f,lowGood:(METRIC[q[0]]||{}).low,neutral:(METRIC[q[0]]||{}).neutral});});
  if(mo)h+=sec('More from the watch','<div class="os-panel os-trends">'+mo+'</div>');
  // strength: estimated max per lift
  h+='<div id="pj-str" class="os-anchor"></div>'+sec('Strength',strengthList(),'','os-strength');
  return h;
}

/* every trained lift, the most recent first: 8 at first, «Show all» for the rest (on 3 strength days some fall out
   of 8). Weighted lifts: the estimated max (isolation work: the top weight); body-weight lifts (pull-ups, dips): the best
   reps per session, the added weight in the detail page */
function strengthList(){
  const EXA=LD.EXALL||{},L=[];
  Object.keys(EXA).map(id=>EXA[id]).filter(e=>!e.sec).forEach(ex=>{
    if(ex.bw){const s=window.LDLift.bwSeries(LD.state.sessions,ex.id);if(s.length)L.push({ex:ex,last:s[s.length-1].d,pts:s.map(q=>({d:q.d,v:q.reps})),unit:'reps',sub:s.some(q=>q.kg>0)?'best reps per session · added weight in the details':'best reps per session'});return;}
    const es=LD.e1Entries(ex.id);if(!es.length)return;
    const c=e1Clean(es),iso=ex.r&&ex.r[0]>=10;
    /* isolation work (10+ reps): the top weight per session, a 1-rep max says little there (same rule as the lift detail) */
    const pts=iso?LD.state.sessions.filter(z=>z.type!=='cardio'&&!c.odd.has(z.date)).map(z=>({d:z.date,v:((z.sets||{})[ex.id]||[]).reduce((a,x)=>x&&x.reps!=null&&x.kg!=null&&x.kg>(a||0)?x.kg:a,null)})).filter(p=>p.v!=null).sort((a,b)=>a.d<b.d?-1:1)
      :c.es.map(e=>({d:e.date,v:e.v}));
    L.push({ex:ex,last:es[es.length-1].date,pts:pts,unit:'kg',sub:iso?'top weight per session':'estimated 1-rep max'});});
  if(!L.length)return empty('Log a strength session: every lift gets its curve here.');
  L.sort((a,b)=>a.last<b.last?1:a.last>b.last?-1:0);
  const all=!!LD.ui.liftAll,shown=all?L:L.slice(0,8);
  return '<div class="os-panel os-trends">'+shown.map(q=>trend('lift-'+q.ex.id,esc(q.ex.n),q.unit,q.pts,{sub:q.sub,go:goD('lift',q.ex.id)})).join('')
    +(L.length>8?'<button class="os-more" data-a="osLiftAll" aria-expanded="'+all+'">'+(all?'Show the 8 most recent':'Show all '+L.length+' lifts')+'</button>':'')+'</div>';
}
/* ================= DETAILS: more stats, one tap deeper ================= */
const goD=(t,id,d)=>'data-a="osD" data-t="'+t+'"'+(id!=null?' data-id="'+esc(String(id))+'"':'')+(d?' data-d="'+d+'"':'');
const back='<button class="os-back" data-a="osBack"><span aria-hidden="true">‹</span> Back</button>';
function rangeSeg(){const r=LD.ui.osR||28;return '<div class="seg os-range">'+[7,28,90].map(v=>'<button class="'+(r===v?'on':'')+'" data-a="osRange" data-v="'+v+'">'+v+' days</button>').join('')+'</div>';}
function statsGrid(list){return '<div class="os-stats">'+list.filter(Boolean).join('')+'</div>';}
function tbl(head,body){return '<table class="os-tbl"><thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+body.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table>';}
const P=b=>'<div class="os-panel os-pad">'+b+'</div>';
function sumStats(pts){const v=pts.filter(p=>p.v!=null).map(p=>p.v);if(!v.length)return null;
  const lo=Math.min.apply(null,v),hi=Math.max.apply(null,v),m=mean(v),half=Math.floor(v.length/2);
  return {n:v.length,avg:m,min:lo,max:hi,last:v[v.length-1],ch:v.length>3?mean(v.slice(half))-mean(v.slice(0,half)):null,
    minD:pts.find(p=>p.v===lo).d,maxD:pts.find(p=>p.v===hi).d};}
function weeklyAvg(key,weeks,t){
  const out=[];for(let i=weeks-1;i>=0;i--){const mo=LD.add(LD.monday(t),-7*i),v=series(key,7,LD.add(mo,6)).filter(p=>p.v!=null&&p.d<=t).map(p=>p.v);out.push({mo:mo,v:v.length?mean(v):null,n:v.length});}
  return out;
}
const METRIC={
  hrv:{l:'HRV',u:'ms',f:v=>Math.round(v),nband:'hrv',note:'Overnight HRV from the watch. Higher than your own normal usually means you recovered well.'},
  rhr:{l:'Resting HR',u:'bpm',f:v=>Math.round(v),nband:'rhr',low:1,note:'Lowest steady heart rate overnight. A rise of 3+ bpm over your normal often comes with stress, illness or too much load.'},
  sleep_h:{l:'Sleep',u:'h',f:v=>Math.round(v*10)/10,band:[8,9],note:'Time asleep. Goal 8 h.'},
  sleep_score:{l:'Sleep score',u:'',f:v=>Math.round(v)},
  sleep_hr:{l:'Sleeping HR',u:'bpm',f:v=>Math.round(v),low:1},
  ctl:{l:'Fitness (CTL)',u:'',f:v=>Math.round(v),note:'Chronic training load: the 42-day average of your daily load. Goes up slowly when you train consistently.'},
  atl:{l:'Fatigue (ATL)',u:'',f:v=>Math.round(v),low:1,note:'Acute training load: the 7-day average. Fitness minus fatigue is your form.'},
  ramp:{l:'Ramp rate',u:'/wk',neutral:1,f:v=>Math.round(v*10)/10,note: /* neither up nor down is good by itself: no colour (50 agents #19) */'How fast fitness changes per week. Above about 5–7 per week is a lot.'},
  vo2:{l:'VO₂max',u:'',f:v=>Math.round(v)},
  weight_kg:{l:'Weight',u:'kg',f:v=>Math.round(v*10)/10},
  body_fat:{l:'Body fat',u:'%',f:v=>Math.round(v*10)/10,low:1},
  bb_high:{l:'Body battery',u:'',f:v=>Math.round(v)},
  steps:{l:'Steps',u:'',f:v=>Math.round(v)},
  stress:{l:'Stress',u:'',f:v=>Math.round(v),low:1},
  spo2:{l:'SpO₂',u:'%',f:v=>Math.round(v*10)/10},
  resp:{l:'Respiration',u:'br/min',f:v=>Math.round(v*10)/10,low:1},
  hrv_sdnn:{l:'HRV (SDNN)',u:'ms',f:v=>Math.round(v)}
};
function metricBody(key,pts,o){
  const M=METRIC[key]||{l:key,u:'',f:v=>v},s=sumStats(pts);
  if(!s)return empty('No data in this range yet.');
  let h=P(lineSvg([{pts:pts}],{label:M.l,band:M.band||(M.nband&&normalRange()?normalRange()[M.nband]:null),h:200,w:640,connect:1,unit:M.u?' '+M.u:'',ft:v=>String(M.f(v))}));
  h+=sec('Numbers',P(statsGrid([stat('Latest',M.f(s.last),M.u),stat('Average',M.f(s.avg),M.u),stat('Lowest',M.f(s.min),M.u,LD.fmtS(s.minD)),stat('Highest',M.f(s.max),M.u,LD.fmtS(s.maxD)),
    s.ch!=null?stat('Change',{h:'<span class="'+(M.neutral?'':((M.low?s.ch<0:s.ch>0))?'os-up':'os-down')+'">'+(s.ch>0?'+':'')+esc(M.f(s.ch))+'</span>'},M.u,'second half vs first half'):null,stat('Days with data',s.n,'')])));
  if(!o||!o.noWeeks){const w=weeklyAvg(key,8,LD.T()).filter(x=>x.v!=null);
    if(w.length>1)h+=sec('Weekly average',P(tbl(['Week','Average','Days'],w.slice().reverse().map(x=>['W'+isoWeek(x.mo)+' · '+LD.fmtS(x.mo),M.f(x.v)+' '+M.u,x.n]))));}
  if(M.note)h+='<p class="os-note os-foot2">'+M.note+'</p>';
  return h;
}
function metricDetail(key){
  const t=LD.T(),r=LD.ui.osR||28,M=METRIC[key]||{l:key,u:''};
  const pts=series(key,r,t);
  const s=sumStats(pts);
  return back+hero('Progress · '+M.l,s?M.f(s.last)+(M.u?' '+M.u:'')+'.':'No data yet.',s?'Average '+M.f(s.avg)+' over '+r+' days.':'',[],rangeSeg())+metricBody(key,pts);
}
function contrib(lab,val,state,frac,sub){
  const c=state==='Optimal'?'#8fe3b0':state==='Good'?'#c9e7d4':state==='Fair'?'#f4cf7a':'#ff9a8f';
  return '<div class="os-con"><div class="os-conh"><span>'+lab+'<small>'+sub+'</small></span><b>'+val+' <em style="color:'+c+'">'+state+'</em></b></div><div class="os-conb"><i style="width:'+Math.round(Math.max(.04,Math.min(1,frac))*100)+'%;background:'+c+'"></i></div></div>';
}
function recoveryDetail(){
  const t=LD.T(),m=morning(t),x=m?m.x:{},A0=assess(t),V=A0.V,r=rows(),R=LD.ui.osR||28;
  const hb=baseline('hrv',t),rb=baseline('rhr',t),hrv=num(x.hrv),rhr=num(x.rhr),sl=num(x.sleep_h),ss=num(x.sleep_score),ctl=num(x.ctl),atl=num(x.atl);
  const H=series('hrv',R,t),H7=H.map(p=>({d:p.d,v:hrv7(LD.add(p.d,-1),r)})),tr=V?V.trend:window.LDAmpel.hrvTrend(r,t),S0=window.LDAmpel.START;
  const st=(z,lowGood)=>{z=lowGood?-z:z;return z>=.5?'Optimal':z>=-.5?'Good':z>=-1.5?'Fair':'Pay attention';};
  let c='';
  if(hrv!=null&&hb.m!=null)c+=contrib('HRV',hrv+' ms',st(hb.s?(hrv-hb.m)/hb.s:0),.5+(hb.s?(hrv-hb.m)/hb.s/4:0),'baseline '+Math.round(hb.m)+' ms');
  if(rhr!=null&&rb.m!=null)c+=contrib('Resting HR',rhr+' bpm',st(rb.s?(rhr-rb.m)/rb.s:0,1),.5-(rb.s?(rhr-rb.m)/rb.s/4:0),'baseline '+Math.round(rb.m)+' bpm');
  if(sl!=null)c+=contrib('Sleep',fmtH(sl),sl>=7.75?'Optimal':sl>=7?'Good':sl>=6?'Fair':'Pay attention',sl/8.5,'goal 8 h');
  if(ss!=null)c+=contrib('Sleep score',Math.round(ss),ss>=80?'Optimal':ss>=70?'Good':ss>=55?'Fair':'Pay attention',ss/100,'from Garmin');
  if(ctl!=null&&atl!=null){const f=ctl-atl;c+=contrib('Form',(f>0?'+':'')+Math.round(f),f>=-10?'Good':f>=-25?'Fair':'Pay attention',.5+f/60,'fitness '+Math.round(ctl)+' − fatigue '+Math.round(atl));}
  const adv=A0.v?ADVICE[A0.v]:null,base=Math.min(hb.n||0,rb.n||0),NW={green:'In range',yellow:'A bit off',red:'Poor'};
  let h=back+hero('Today · Recovery',adv?esc(adv[0]):m?'No verdict yet.':'No data yet.','',adv?[esc(adv[1]),V&&V.why&&V.why!=='trend'?WHY[V.why]:null,ciLine(A0.ci)]:base<14?['Baseline is being built ('+base+'/14 days): no verdict yet.']:[A0.stale?'Waiting for last night’s data.':A0.miss?esc(A0.miss)+'.':null],rangeSeg());
  /* the two halves of the verdict side by side */
  h+=sec('Last night and your week',P(statsGrid([stat('Last night',V?NW[V.night]:'–','',V&&V.night==='red'&&V.why?WHY[V.why].replace(' last night',''):'only red counts'),
    stat('HRV · 7 nights before',tr.avg!=null?Math.round(tr.avg):hrv7(LD.add(t,-1),r)!=null?Math.round(hrv7(LD.add(t,-1),r)):'–','ms',tr.lo!=null?'range '+Math.round(tr.lo)+'–'+Math.round(tr.hi)+(tr.low?' · below':''):''),
    stat('Nights',tr.n+' of '+tr.of,'',tr.low==null?'fewer than '+S0.TREND_MIN+': no trend':'with HRV')])));
  h+=sec('Last night',c?P(c):empty('Waiting for watch data.'));
  h+=sec('HRV · '+R+' days',P(lineSvg([{pts:H7,name:'7 days'},{pts:H,name:'Night',col:'var(--os-ink2)',dash:1}],{label:'HRV per night and over 7 nights',band:tr.lo!=null?[tr.lo,tr.hi]:null,h:180,w:640,connect:1,unit:' ms',fy:v=>String(Math.round(v))})
    +'<div class="os-legend"><span><i class="os-li1"></i>7 days</span><span><i class="os-li2"></i>Night</span></div>'));
  h+='<p class="os-note os-foot2">The verdict has two halves. Last night counts only when it is clearly off: HRV 1.5 spreads below your 60-day baseline, resting HR 1.5 above it, or a sleep score under 50. Your week is the mean of ln(HRV) over the '+S0.TREND_DAYS+' nights before last night (so one bad night does not count twice) against your 60-day mean; it is low more than '+S0.TREND_SD+' spread below it, and needs '+S0.TREND_MIN+' nights with HRV. Night fine and week fine: Go. Bad night, week fine: one bad night, train as planned. Night fine, week low: sliding, cut one set. Both low: back off. «Tired» in the check-in is never Go. These thresholds are start values, not proven for you; they need 14 days of data.</p>';
  return h;
}
function sleepDetail(){
  const t=LD.T(),m=morning(t),x=m?m.x:{},R=LD.ui.osR||28;
  const S=series('sleep_h',R,t),s=sumStats(S),s7=series('sleep_h',7,t).filter(p=>p.v!=null);
  const SP=sleepPrefs(),needH=SP.need/60,debt=s7.reduce((a,p)=>a+Math.max(0,needH-p.v),0),lo=lightsFor(LD.add(t,1));
  /* before the watch has synced, the newest night is an older one: say which (50 agents #18) */
  const old=m&&m.d!==t?' ('+LD.fmtS(m.d)+')':'';
  let h=back+hero('Today · Sleep',num(x.sleep_h)!=null?fmtH(num(x.sleep_h))+' asleep'+esc(old)+'.':'No sleep data yet.',num(x.sleep_score)!=null?'Score '+Math.round(x.sleep_score)+'.':'',[s?'Average <b>'+fmtH(s.avg)+'</b> over '+R+' days':null],rangeSeg());
  h+=sec(old?'Newest night'+old:'Last night',P(statsGrid([stat('Asleep',fmtH(num(x.sleep_h)),''),num(x.sleep_score)!=null?stat('Score',Math.round(x.sleep_score),''):null,num(x.sleep_q)!=null?stat('Quality',SLEEPQ[Math.round(num(x.sleep_q))]||x.sleep_q,''):null,
    num(x.sleep_hr)!=null?stat('Sleeping HR',Math.round(x.sleep_hr),'bpm'):null,num(x.hrv)!=null?stat('HRV',x.hrv,'ms'):null,num(x.spo2)!=null?stat('SpO₂',x.spo2,'%'):null,num(x.resp)!=null?stat('Respiration',x.resp,'br/min'):null])));
  h+=sec('Sleep debt · 7 nights',P('<div class="os-num2">'+fmtH(debt)+'</div><p class="os-note">Hours missing to the '+fmtH(needH)+' you need, added up over the last '+s7.length+' nights.</p>'));
  /* Lights out: tonight's time and the three values it is counted from, changeable here (settings.sleep) */
  const opt=(vals,cur,lab)=>vals.concat(vals.indexOf(cur)<0&&cur!=null?[cur]:[]).sort((a,b)=>a-b).map(v=>'<option value="'+v+'"'+(v===cur?' selected':'')+'>'+lab(v)+'</option>').join('');
  const leads=[15,20,30,40,45,50,60,75,90,120],needs=[420,435,450,465,480,495,510,525,540,555,570];
  h+=sec('Lights out',P((lo?'<div class="os-num2">'+lo.out+'</div><p class="os-note">Tonight, for '+esc(lo.name)+' at '+lo.at+(lo.usual?' (your usual start)':'')+': up '+lo.up+', '+fmtH(needH)+' sleep + '+lo.fall+' min to fall asleep. '+(lo.pushMin<0?'The push comes an hour before.':'Lights out is after midnight: no evening push.')+'</p>'
      :'<p class="os-note">No early start tomorrow: no lights-out time and no push.</p>')
    +'<label class="os-fl" for="os-sl-lead">Up before the first session</label><select class="sel" id="os-sl-lead" data-chg="sleepSet" data-k="lead">'+opt(leads,SP.lead,v=>v+' min')+'</select>'
    +'<label class="os-fl" for="os-sl-need">Sleep you need</label><select class="sel" id="os-sl-need" data-chg="sleepSet" data-k="need">'+opt(needs,SP.need,v=>fmtH(v/60))+'</select>'
    +'<label class="os-fl" for="os-sl-def">Usual start on weekdays (a morning session without a time)</label><input class="in" id="os-sl-def" type="time" data-chg="sleepSet" data-k="def" value="'+esc(SP.def||'')+'">'
    +'<p class="os-note">An empty time: only sessions with their own time count. Start values: '+window.LDAmpel.START.FALL_ASLEEP+' min to fall asleep, the push '+window.LDAmpel.START.PUSH_BEFORE+' min before, a start up to '+window.LDAmpel.minHm(window.LDAmpel.START.EARLY_MAX)+' counts as early.</p>'));
  h+=sec('Sleep · '+R+' days',metricBody('sleep_h',S,{noWeeks:0}));
  if(series('sleep_hr',R,t).some(p=>p.v!=null))h+=sec('Sleeping heart rate',P(lineSvg([{pts:series('sleep_hr',R,t)}],{label:'Sleeping HR',h:140,w:640,connect:1})));
  return h;
}
function weekDetail(mon){
  const t=LD.T(),days=LD.weekDays(mon),r=rows();
  let list='',tot=0,load=0,plan=0;const mix={};
  days.forEach(d=>{const p=LD.planFor(d),ty=typeOf(p),ds=done(d,d),mins=ds.reduce((a,z)=>a+sessMin(z),0),np=p.id==='NOPLAN';tot+=mins;plan+=slots(d).reduce((a,sl)=>a+(sl.p.opt?0:planMins(sl.p)),0);
    ds.forEach(z=>{const k=kindOf(z);mix[k]=(mix[k]||0)+sessMin(z);});
    ((r[d]||{}).activities||[]).forEach(a=>{if(a.load)load+=a.load;});
    /* before the plan: the logged sessions by name instead of "No plan yet" */
    list+=row('<span class="os-when">'+DAYN[dw(d)]+' '+pd(d).getDate()+'.</span>'+(np&&ds.length?'<span>'+esc(ds.map(logName).join(' + '))+'</span>':'<span class="os-chip '+ty.c+'">'+ty.t+'</span><span>'+esc(LD.planName(p))+'</span>'),ds.length?'✓ '+mins+' min':d<t&&p.k!=='r'?'<em>not logged</em>':'<em>–</em>','',ds.length?'':'os-dim');});
  const prev=[1,2,3,4].map(i=>{const mo=LD.add(mon,-7*i);let L=0;LD.weekDays(mo).forEach(d=>((r[d]||{}).activities||[]).forEach(a=>{if(a.load)L+=a.load;}));return L;});
  const pavg=mean(prev),strN=done(mon,LD.add(mon,6)).filter(z=>z.type!=='cardio'),sets=strN.reduce((a,z)=>a+Object.keys(z.sets||{}).reduce((b,k)=>b+(z.sets[k]||[]).filter(x=>x&&x.reps!=null).length,0),0);
  const nav='<span class="os-wnav"><button class="ib" data-a="osD" data-t="week" data-d="'+LD.add(mon,-7)+'" aria-label="Previous week">‹</button><button class="ib" data-a="osD" data-t="week" data-d="'+LD.add(mon,7)+'" aria-label="Next week">›</button></span>';
  let h=back+hero('Week '+isoWeek(mon)+' · '+LD.fmtS(mon)+' – '+LD.fmtS(LD.add(mon,6)),(tot/60).toFixed(1)+' h trained.',plan?'of about '+(plan/60).toFixed(1)+' h planned.':'No plan this week.',[],nav);
  h+=sec('Numbers',P(statsGrid([stat('Time',(tot/60).toFixed(1),'h'),stat('Sessions',done(mon,LD.add(mon,6)).length,''),stat('Load',Math.round(load),'TSS',pavg?'4-week avg '+Math.round(pavg):''),
    stat('Strength sets',sets,'',strN.length+(strN.length===1?' session':' sessions')),...['Run','Ride','Other'].filter(k=>mix[k]).map(k=>stat(k,Math.round(mix[k]),'min'))])));
  h+=sec('Day by day',P('<div class="os-list">'+list+'</div>'));
  const C=series('ctl',42,LD.add(mon,6)),A=series('atl',42,LD.add(mon,6));
  if(C.some(p=>p.v!=null))h+=sec('Fitness and fatigue',P(lineSvg([{pts:C,name:'Fitness'},{pts:A,col:'var(--os-ink2)',dash:1,name:'Fatigue'}],{label:'Fitness and fatigue',h:160,w:640,fy:v=>String(Math.round(v))})+'<div class="os-legend"><span><i class="os-li1"></i>Fitness</span><span><i class="os-li2"></i>Fatigue</span></div>'));
  return h;
}
function actDetail(id,d){
  const a=(acts(d)||[]).find(q=>String(q.id)===String(id));
  if(!a)return back+hero('Activity','Not found.','',[],null);
  const k=actKind(a),run=k==='Run',p=LD.planFor(d),kg=(()=>{const ws=Object.keys(LD.state.weights).filter(x=>x<=d&&LD.state.weights[x]!=null).sort();return ws.length?LD.state.weights[ws[ws.length-1]]:null;})();
  const all=[];Object.keys(rows()).sort().forEach(dd=>acts(dd).forEach(q=>all.push(Object.assign({d:dd},q))));
  const hrMax=Math.max.apply(null,all.map(q=>q.hr_max||0).concat([a.hr_max||0]))||null;
  const same=all.filter(q=>actKind(q)===k&&q.d<=d).slice(-10);
  const tm=a.start&&a.start.length>15?a.start.slice(11,16):'';
  let h=back+hero(longDate(d)+(tm?' · '+esc(tm):''),esc(actName(a))+'.',[a.km?LD.r1(a.km)+' km':null,hm(a.min)].filter(Boolean).join(' · '),[esc(LD.planName(p))+(planMin(p)?' · '+planMin(p)+' min planned':'')],null);
  h+=sec('Overview',P(statsGrid([stat('Moving time',hm(a.min),''),a.elapsed?stat('Elapsed',hm(a.elapsed),''):null,a.km?stat('Distance',LD.r1(a.km),'km'):null,
    run&&a.km&&a.min?stat('Pace',pace(a.min,a.km),'/km'):a.kmh?stat('Speed',a.kmh,'km/h',a.kmh_max?'max '+a.kmh_max:''):null,
    a.load!=null?stat('Load',Math.round(a.load),'TSS'):null,a.trimp?stat('TRIMP',a.trimp,''):null,a.elev?stat('Climb',a.elev,'m'):null,a.kcal?stat('Energy',a.kcal,'kcal'):null,
    a.cad?stat('Cadence',a.cad,run?'spm':'rpm'):null,a.temp!=null?stat('Temperature',Math.round(a.temp),'°C'):null,stat('Where',a.trainer?'Indoor':'Outdoor','')])));
  if(a.watts||a.np)h+=sec('Power',P(statsGrid([a.watts?stat('Average',Math.round(a.watts),'W'):null,a.np?stat('Normalized',Math.round(a.np),'W'):null,a.w_max?stat('Pmax (model)',Math.round(a.w_max),'W'):null, /* intervals.icu sends no measured maximum: this is its power-model Pmax */
    a.watts&&kg?stat('Per kg',(a.watts/kg).toFixed(2),'W/kg','at '+LD.r1(kg)+' kg'):null,a['if']?stat('Intensity',a['if'],'IF'):null,a.vi?stat('Variability',a.vi,'VI','1.00 = perfectly steady'):null,
    a.ftp?stat('FTP used',a.ftp,'W'):null,a.eftp?stat('Estimated FTP',a.eftp,'W','from this ride'):null])+zoneBar(a.pz,'Power zones')));
  if(a.hr)h+=sec('Heart rate',P(statsGrid([stat('Average',Math.round(a.hr),'bpm',hrMax?Math.round(a.hr/hrMax*100)+' % of max':''),a.hr_max?stat('Max',a.hr_max,'bpm'):null,a.lthr?stat('Threshold',a.lthr,'bpm','LTHR'):null,
    a.ef?stat('Efficiency',a.ef,'EF',run?'speed per beat':'watts per beat'):null,a.decoup!=null?stat('Decoupling',a.decoup,'%',Math.abs(a.decoup)<5?'steady':'drifted'):null])+zoneBar(a.hrz,'Heart-rate zones')));
  const zt=(z,b,lab)=>{if(!z||!z.some(v=>v))return '';const tot=z.reduce((x,y)=>x+(y||0),0);
    return sec(lab,P(tbl(['Zone','Range','Time','Share'],z.map((v,i)=>['Z'+(i+1),b&&b[i]!=null?esc((i?(+b[i-1]||0)+1:0)+'–'+b[i])+' bpm':'',hm(v),Math.round((v||0)/tot*100)+' %']))));};
  h+=zt(a.hrz,a.hrz_b,'Time in heart-rate zones')+zt(a.pz,null,'Time in power zones')+(run?zt(a.pacez,null,'Time in pace zones'):'');
  // compared with the last sessions of the same kind
  if(same.length>1){
    const key=run?'pace':(same.some(q=>q.watts)?'watts':'hr');
    const val=q=>key==='pace'?(q.km&&q.min?q.min/q.km:null):q[key];
    const pts=same.map(q=>({d:q.d,v:val(q)}));
    /* pace: m:ss per km (not whole minutes), faster on top like the pace curve */
    const mss=v=>{const t=Math.round(v*60);return Math.floor(t/60)+':'+String(t%60).padStart(2,'0');};
    const po=key==='pace'?{fy:mss,invert:1,unit:' /km'}:key==='watts'?{unit:' W',fy:v=>String(Math.round(v))}:{unit:' bpm',fy:v=>String(Math.round(v))};
    h+=sec('Compared with your last '+same.length+' '+(k==='Other'?'sessions':k.toLowerCase()+'s'),P(lineSvg([{pts:pts}],Object.assign({label:'Trend',h:150,w:640,connect:1},po))
      +'<p class="os-note">'+(key==='pace'?'Pace in min/km, faster is higher.':key==='watts'?'Average power in watts.':'Average heart rate.')+'</p>'
      +tbl(['Date','Time',run?'Pace':'Power','HR','EF'],same.slice().reverse().map(q=>[(q.d===d&&String(q.id)===String(a.id)?'<b>':'')+LD.fmtS(q.d)+(q.d===d&&String(q.id)===String(a.id)?'</b>':''),hm(q.min),run?(q.km&&q.min?pace(q.min,q.km):'–'):(q.watts?Math.round(q.watts)+' W':'–'),q.hr?Math.round(q.hr):'–',q.ef?(+q.ef).toFixed(2):'–']))));
  }
  return h;
}
/* e1RM entries without outliers (an entry 60 % above or below the median, e.g. a different unit); needs 3 entries */
function e1Clean(all){
  const s=all.map(e=>e.v).sort((x,y)=>x-y),med=s.length?s[Math.floor(s.length/2)]:null;
  /* only a unit slip (kg / lb ≈ 2.2×) is odd; real progress over months stays (it cut at 1.6×) (50 agents #13) */
  const odd=new Set(all.length>=3?all.filter(e=>e.v>med*2||e.v<med/2).map(e=>e.date):[]);
  return {es:all.filter(e=>!odd.has(e.date)),odd:odd};
}
function liftDetail(exId){
  const ex=(LD.EXALL||{})[exId];if(!ex)return back+hero('Lift','Not found.','',[],null);
  if(ex.bw)return bwDetail(ex);
  const all=LD.e1Entries(exId),ss=LD.state.sessions.filter(z=>z.type!=='cardio'&&((z.sets||{})[exId]||[]).some(x=>x&&x.reps!=null)).sort((a,b)=>a.date<b.date?-1:1);
  /* outliers (e.g. an old entry in another unit, twice the weight): far from the median, left out of chart, delta and records */
  const C=e1Clean(all),odd=C.odd,es=C.es,ok=ss.filter(z=>!odd.has(z.date));
  const vol=ok.map(z=>({d:z.date,v:z.sets[exId].reduce((a,x)=>a+((x&&x.reps!=null)?(x.kg||0)*x.reps:0),0)}));
  let best=null;ok.forEach(z=>z.sets[exId].forEach(x=>{if(x&&x.reps!=null&&(!best||x.kg*(1+x.reps/30)>best.e))best={e:x.kg*(1+x.reps/30),kg:x.kg,r:x.reps,d:z.date};}));
  const last=es[es.length-1],first=es[0],top=es.reduce((a,e)=>!a||e.v>a.v?e:a,null);
  /* high-rep isolation work: a 1-rep max says little, the best set and the rep record at the top weight do */
  const iso=ex.r[0]>=10;
  let repRec=null;if(iso&&best)ok.forEach(z=>z.sets[exId].forEach(x=>{if(x&&x.reps!=null&&x.kg===best.kg&&(!repRec||x.reps>repRec.r))repRec={r:x.reps,d:z.date};}));
  const bestTxt=b=>(ex.bw?(b.kg?'BW+'+b.kg:'BW'):b.kg)+'×'+b.r;
  let h=back+(iso
    ?hero('Strength · '+esc(ex.n),best?esc(bestTxt(best))+'.':'No sets yet.',best?'Best set.':'',[vol.length>1?'Volume <b>'+Math.round(vol[vol.length-1].v)+' kg</b> last time':null,ok.length+' sessions'],null)
    :hero('Strength · '+esc(ex.n),last?LD.r1(last.v)+' kg.':'No sets yet.',last?'Estimated 1-rep max, latest.':'',[es.length>1?'<b>'+((last.v-first.v)>=0?'+':'')+LD.r1(last.v-first.v)+' kg</b> since '+LD.fmtS(first.date):null,ss.length+' sessions'],null));
  h+=sec('Numbers',P(statsGrid([best?stat('Best set',bestTxt(best),'',LD.fmtS(best.d)):null,
    iso?(repRec?stat('Rep record',repRec.r,'reps','at '+(ex.bw?'BW':best.kg+' kg')):null):(last?stat('Est. max (latest)',LD.r1(last.v),'kg',top&&top!==last?'best '+LD.r1(top.v)+' kg':''):null),
    vol.length?stat('Last volume',Math.round(vol[vol.length-1].v),'kg','sets × reps × kg'):null,stat('Plan',ex.s+'×'+(ex.r[0]===ex.r[1]?ex.r[0]:ex.r[0]+'–'+ex.r[1]),'','rest '+ex.rest)])
    +(odd.size?'<p class="os-note">Left out as an outlier (another unit?): '+esc(Array.from(odd).map(d=>LD.fmtS(d)).join(', '))+'.</p>':'')));
  if(!iso&&es.length>1)h+=sec('Estimated max',P(lineSvg([{pts:es.map(e=>({d:e.date,v:e.v}))}],{label:'Estimated max',h:170,w:640,connect:1,unit:' kg',ft:v=>String(LD.r1(v))})));
  if(vol.length>1){const vs=vol.slice(-12);h+=sec('Volume per session',P(barsSvg(vs.map(v=>({l:LD.fmtS(v.d),v:v.v,tip:LD.fmtS(v.d)+' · '+Math.round(v.v)+' kg'})),{label:'Volume',h:130,w:420,fs:13,every:vs.length>6?2:1})));}
  if(ss.length)h+=sec('Sessions',P(tbl(['Date','Sets','Volume'],ss.slice(-10).reverse().map(z=>[LD.fmtS(z.date)+(odd.has(z.date)?' <em class="os-muted">outlier</em>':''),esc(LD.setsTxt(ex,z.sets[exId])),Math.round(z.sets[exId].reduce((a,x)=>a+((x&&x.reps!=null)?(x.kg||0)*x.reps:0),0))+' kg']))));
  return h;
}
/* pull-ups, dips and other body-weight lifts: progress is more reps or more added weight, so both get a curve */
function bwDetail(ex){
  const S=window.LDLift.bwSeries(LD.state.sessions,ex.id),last=S[S.length-1],first=S[0];
  const ss=LD.state.sessions.filter(z=>z.type!=='cardio'&&((z.sets||{})[ex.id]||[]).some(x=>x&&x.reps!=null)).sort((a,b)=>a.date<b.date?-1:1);
  const bt=t=>(t.kg?'BW+'+LD.r1(t.kg):'BW')+'×'+t.reps;
  let best=null;S.forEach(q=>{if(!best||q.top.kg>best.kg||(q.top.kg===best.kg&&q.top.reps>best.reps))best=Object.assign({d:q.d},q.top);});
  const maxR=S.reduce((a,q)=>!a||q.reps>a.reps?q:a,null),addKg=S.some(q=>q.kg>0);
  let h=back+hero('Strength · '+esc(ex.n),last?esc(bt(last.top))+'.':'No sets yet.',last?'Best set last time.':'',
    [S.length>1?'Best reps <b>'+(last.reps-first.reps>=0?'+':'')+(last.reps-first.reps)+'</b> since '+LD.fmtS(first.d):null,addKg&&S.length>1?'Added weight <b>'+(last.kg-first.kg>=0?'+':'')+LD.r1(last.kg-first.kg)+' kg</b>':null,S.length+' sessions'],null);
  if(!S.length)return h;
  h+=sec('Numbers',P(statsGrid([best?stat('Best set',bt(best),'',LD.fmtS(best.d)):null,maxR?stat('Most reps',maxR.reps,'reps',LD.fmtS(maxR.d)):null,
    addKg?stat('Most added',LD.r1(S.reduce((a,q)=>Math.max(a,q.kg),0)),'kg'):null,stat('Plan',ex.s+'×'+(ex.r[0]===ex.r[1]?ex.r[0]:ex.r[0]+'–'+ex.r[1]),'','rest '+ex.rest)])));
  if(S.length>1)h+=sec('Best reps per session',P(lineSvg([{pts:S.map(q=>({d:q.d,v:q.reps}))}],{label:'Best reps per session',h:170,w:640,connect:1,unit:' reps',fy:v=>String(Math.round(v))})));
  if(addKg&&S.length>1)h+=sec('Added weight per session',P(lineSvg([{pts:S.map(q=>({d:q.d,v:q.kg}))}],{label:'Added weight per session',h:150,w:640,connect:1,unit:' kg'})));
  h+=sec('Sessions',P(tbl(['Date','Sets','Best'],ss.slice(-10).reverse().map(z=>{const q=S.find(x=>x.d===z.date);return [LD.fmtS(z.date),esc(LD.setsTxt(ex,z.sets[ex.id])),q?esc(bt(q.top)):'–'];}))));
  return h;
}
function detail(){
  const D=LD.ui.osD||{};
  switch(D.t){
    case 'act':return actDetail(D.id,D.d);
    case 'rd':return recoveryDetail();
    case 'sleep':return sleepDetail();
    case 'week':return weekDetail(D.d||LD.monday(LD.T()));
    case 'lift':return liftDetail(D.id);
    case 'm':return metricDetail(D.id);
    case 'exam':if(window.LDExam&&window.LDExam.page)return window.LDExam.page();break; /* aptitude test Bern (js/exam.js, off by default) */
  }
  return back;
}

const closeSheet=()=>{LD.ui.osSheet=null;LD.render();};
function pickVal(id){const on=document.querySelector('#'+id+' button.on');if(on)return +on.dataset.v;const S=LD.ui.osSheet;return S&&S.feel!=null?S.feel:null;}
/* note and tick boxes of the check-in / after-training sheet: kept in the sheet's state while you type */
const SHEET_F={'os-fb-note':'note'};
function sheetField(e){const t=e.target,S=LD.ui.osSheet,f=t&&SHEET_F[t.id];if(!S||!f)return;S[f]=t.type==='checkbox'?!!t.checked:t.value;}
document.addEventListener('input',sheetField);document.addEventListener('change',sheetField);
Object.assign(LD.ACT,{
  osSheet:el=>{LD.ui.sheetBack=LD.focusKey?LD.focusKey(el):null;LD.ui.osSheet={t:el.dataset.t,d:el.dataset.d||LD.T(),k:el.dataset.k||'main'};LD.render();},
  osClose:closeSheet,
  /* the quick check-in on Today (ciCard): open, close, one tap saves, Undo in the toast */
  osCiOpen:()=>{LD.ui.ciOpen=LD.T();LD.ui.osD=null;if(LD.ui.tab!=='today')LD.ui.tab='today';LD.render();},
  osCiClose:()=>{LD.ui.ciOpen=null;LD.ui.ciPain=null;LD.render();},
  osCi:el=>{
    const st=LD.state,t=LD.T(),v=el.dataset.v,p=el.dataset.p,prev=checkin(t),o=prev||{};
    if(v==='pain'&&!p){LD.ui.ciPain=LD.ui.ciPain===t?null:t;LD.render();return;} /* «Something hurts» first asks where */
    /* only the tapped field changes: a feeling, note or field from another device or version stays (review) */
    const n=Object.assign({},o);
    if(v==='fine'){n.tag='fine';n.sick=null;n.pain=null;}
    else if(v==='tired')n.tag=o.tag==='tired'?null:'tired'; /* a second tap takes it back */
    else if(v==='sick')n.sick=o.sick?null:true;
    else if(v==='pain')n.pain=o.pain===p?null:p;
    else return;
    if(n.tag==='fine'&&(n.sick||n.pain))n.tag=null;
    Object.keys(n).forEach(k=>{if(n[k]==null)delete n[k];});
    if(!n.sick&&!n.pain&&!n.tag)n.tag='fine';
    n.at=new Date().toISOString();
    st.checkins=st.checkins||{};LD.ui.ciPrev={t:t,v:prev?JSON.parse(JSON.stringify(prev)):null};
    st.checkins[t]=n;LD.ui.ciPain=null;if(v!=='pain')LD.ui.ciOpen=null;
    LD.save();LD.toast('Check-in: '+ciText(n),{a:'osCiUndo',l:'Undo'});LD.render();},
  osCiUndo:()=>{const u=LD.ui.ciPrev,st=LD.state;if(!u)return;LD.ui.ciPrev=null;st.checkins=st.checkins||{};
    if(u.v)st.checkins[u.t]=u.v;else delete st.checkins[u.t];LD.save();LD.toast('Check-in undone');LD.render();},
  /* the choice lives in the open sheet's state too, so a redraw (back from another app, a sync) keeps it */
  osPick:el=>{const S=LD.ui.osSheet;if(S&&(el.dataset.g==='ci-feel'||el.dataset.g==='fb-feel'))S.feel=+el.dataset.v;
    const g=document.getElementById(el.dataset.g);if(!g)return;g.querySelectorAll('button').forEach(b=>{b.classList.toggle('on',b===el);b.setAttribute('aria-pressed',String(b===el));});},
  osSaveFb:()=>{
    const st=LD.state,S=LD.ui.osSheet,feel=pickVal('fb-feel');
    if(feel==null){LD.toast('Pick how you feel (1–10)');return;}
    st.fb=st.fb||{};
    const f0=fbOf(S.d,S.k)||{},area=S.area!==undefined?S.area:(f0.area||null),sl=slots(S.d).find(q=>q.key===S.k);
    const o={feel:feel,note:(document.getElementById('os-fb-note')||{}).value||'',pain:!!area||(!!f0.pain&&!f0.area&&S.area===undefined),at:new Date().toISOString()};
    if(area){o.area=area;o.sport=f0.sport||(sl?slotSport(sl.p):null);if(f0.area===area){if(f0.cleared)o.cleared=f0.cleared;if(f0.still)o.still=f0.still;}}
    if(!o.sport)delete o.sport;
    st.fb[S.d+'|'+S.k]=o;
    const x=dayOf(S.d),dn=Object.assign({},x.done||{});dn[S.k]=true;setDay(S.d,{done:dn});
    LD.toast('Saved');closeSheet();
  },
  /* «Something hurt?» under a done session: one tap notes the place (a second tap takes it back) */
  osHurt:el=>{
    const st=LD.state,d=el.dataset.d,k=el.dataset.k,v=el.dataset.v,key=d+'|'+k,f0=fbOf(d,k),sl=slots(d).find(q=>q.key===k);
    if(!PAIN_AREAS[v])return;
    const o=Object.assign({},f0||{});
    if(o.area===v){delete o.area;delete o.sport;delete o.cleared;delete o.still;o.pain=false;}
    else{o.area=v;o.pain=true;delete o.cleared;delete o.still;const sp=sl?slotSport(sl.p):null;if(sp)o.sport=sp;}
    o.at=new Date().toISOString();
    st.fb=st.fb||{};
    if(!o.area&&o.feel==null&&!o.note)delete st.fb[key];else st.fb[key]=o;
    LD.save();LD.toast(o.area?areaW(v)+' noted. The app asks before your next '+(SPORT_W[o.sport]||'session')+'.':'Taken back');LD.render();},
  osPickArea:el=>{const S=LD.ui.osSheet;if(!S)return;const v=el.dataset.v,cur=S.area!==undefined?S.area:((fbOf(S.d,S.k)||{}).area||null);S.area=cur===v?null:v;LD.render();},
  /* the question before the next session of that sport: «All good» closes it, «Yes» offers Easy (only on tap) */
  osPainAns:el=>{const st=LD.state,k=el.dataset.id,f=(st.fb||{})[k];if(!f)return;const t=LD.T();
    st.fb[k]=Object.assign({},f,el.dataset.v==='ok'?{cleared:t,still:null}:{still:t});if(st.fb[k].still==null)delete st.fb[k].still;
    LD.save();LD.toast(el.dataset.v==='ok'?'Good. Not asked again.':'Noted. Easy is one tap away; nothing changed.');LD.render();},
  osJump:el=>{const g=document.getElementById(el.dataset.id);if(!g)return;
    const calm=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    g.scrollIntoView({behavior:calm?'auto':'smooth',block:'start'});
    const s=g.className==='os-anchor'?g.nextElementSibling:g,h=s&&s.querySelector&&s.querySelector('h2');if(h){h.setAttribute('tabindex','-1');h.focus({preventScroll:true});}},
  osRevOpen:()=>{LD.ui.revOpen=true;LD.render();},
  osRevNote:el=>{const k=window.LDReview.weekKey(el.dataset.m),st=LD.state;st.wreviews=st.wreviews||{};const o=st.wreviews[k]=st.wreviews[k]||{};o.note=+el.dataset.v;o.at=new Date().toISOString();LD.save();LD.render();},
  osRevCopy:async el=>{
    const RV=window.LDReview,m=el.dataset.m,txt=RV.reviewText(m,RV.weekReview(reviewInput(m)),(LD.state.wreviews||{})[RV.weekKey(m)]);
    try{await navigator.clipboard.writeText(txt);LD.toast('Copied. Paste it into your chat with Claude.');}catch(e){prompt('Copy this:',txt);}
  },
  osWSave:()=>{const el=document.getElementById('os-wq-i'),v=el?parseFloat(String(el.value).trim().replace(',','.')):NaN,t=LD.T();
    if(!(v>=30&&v<=250)){LD.toast('Enter your weight in kg, for example 78.4');return;}
    LD.state.weights[t]=LD.r1(v);LD.byHand('weights|'+t);LD.save();LD.toast('Weight saved');LD.render();},
  osWSkip:()=>{LD.state.settings.wDismiss=LD.monday(LD.T());LD.save();LD.render();},
  osAmpel:el=>{const d=LD.T(),v=el.dataset.v,x=dayOf(d),pm=el.dataset.k==='pm';
    if(v==='rest'){rebal(pm?{type:'skip',slot:'pm',d:d}:{type:'skip',d:d});return;} /* the usual preview: nothing is moved before you confirm */
    if(!MODE[v]||(pm?x.modePm:x.mode)===v)return;
    snapUndo(d,PLAN_KEYS.concat(['extra','done']));setDay(d,pm?{modePm:v}:{mode:v,skip:null});sealUndo();
    LD.toast((v==='short'?'Shorter session':MODE[v])+(pm?' tonight':' for today')+(v==='short'?' (a bit tired)':''),{a:'osUndo',l:'Undo'});LD.render();},
  /* the weather card: the same session indoors, or outside anyway; both with Undo. Nothing else of the day changes. */
  osWxIn:el=>{const d=el.dataset.d,k=WHERE(el.dataset.k);snapUndo(d,PLAN_KEYS);setDay(d,{[k]:'in'});sealUndo();
    const sl=slots(d).find(s=>s.key===(el.dataset.k==='pm'?'pm':'main')),run=sl&&window.LDPlan.sport(sl.p.id,sl.p)==='run';
    LD.toast((run?'On the treadmill':'On Zwift')+(d===LD.T()?' today':' tomorrow'),{a:'osUndo',l:'Undo'});LD.render();},
  osWxOut:el=>{const d=el.dataset.d,k=WHERE(el.dataset.k);snapUndo(d,PLAN_KEYS);setDay(d,{[k]:'out'});sealUndo();LD.toast('Outside as planned',{a:'osUndo',l:'Undo'});LD.render();},
  osWxBack:el=>{const d=el.dataset.d,k=WHERE(el.dataset.k);if(!dayOf(d)[k])return;snapUndo(d,PLAN_KEYS);setDay(d,{[k]:'out'});sealUndo();LD.toast('Outside after all',{a:'osUndo',l:'Undo'});LD.render();},
  osModeOff:el=>{const d=LD.T(),pm=el.dataset.k==='pm';if(!(pm?dayOf(d).modePm:dayOf(d).mode))return;
    snapUndo(d,PLAN_KEYS.concat(['extra','done']));setDay(d,pm?{modePm:null}:{mode:null});sealUndo();
    LD.toast('Full session'+(pm?' tonight':' today'),{a:'osUndo',l:'Undo'});LD.render();},
  /* ill today: skip it. After a day that was already ill nothing is caught up (only this day changes, with Undo);
     on the first day the usual preview suggests where the session can go */
  osSick:()=>{const t=LD.T(),y=checkin(LD.add(t,-1));
    if(y&&y.sick){const auto=window.LDPlan.pmFor(LD.state.plan,t,LD.PT||{}),pm=window.LDPlan.pmOf(LD.state.plan,t,dayOf(t),LD.PT||{});
      snapUndo(t,PLAN_KEYS);setDay(t,{skip:true,mode:null,why:'ill',skipPm:pm&&auto?true:null,planPm:null,modePm:null,whyPm:pm?'ill':null});sealUndo();
      LD.toast('Today skipped. After being ill nothing is caught up: start again easy.',{a:'osUndo',l:'Undo'});LD.render();return;}
    rebal({type:'skip',d:t});},
  /* a wrong watch tick: one tap takes it off; Undo in the toast (or «Original plan» of the day) puts it back */
  osUnwatch:el=>{const d=el.dataset.d,id=el.dataset.id;if(!d||!id)return;setDay(d,{unauto:Object.assign({},dayOf(d).unauto,{[id]:true})});LD.ui.unwatch={d:d,id:id};LD.toast('Watch tick taken off.',{a:'osRewatch',l:'Undo'});LD.render();},
  osRewatch:()=>{const u=LD.ui.unwatch;if(!u)return;LD.ui.unwatch=null;const o=Object.assign({},dayOf(u.d).unauto);delete o[u.id];setDay(u.d,{unauto:Object.keys(o).length?o:null});LD.toast('Watch tick back');LD.render();},
  osDone:el=>{
    const d=el.dataset.d,k=el.dataset.k,dn=Object.assign({},dayOf(d).done||{});
    if(dn[k])delete dn[k];else dn[k]=true;
    setDay(d,{done:Object.keys(dn).length?dn:null});
    /* quiet: no sheet pops up; «Something hurt?» and «How did it go?» sit under the session (reports 13 / 16) */
    LD.render();
  },
  osAdj:el=>{
    const d=LD.ui.osSheet.d,v=el.dataset.v,x=dayOf(d);let msg='Day adjusted';
    if(v==='skip'&&!x.skip){rebal({type:'skip',d:d});return;}
    snapUndo(d,PLAN_KEYS.concat(['extra','done','unauto']));
    /* back to the plan: a moved session comes back from (or goes back to) the other day of the move */
    if(v==='orig'){const o=unlinkMove(d,false).concat(unlinkMove(d,true));setDay(d,{plan:null,extra:null,mode:null,skip:null,at:null,done:null,why:null,skipPm:null,planPm:null,modePm:null,atPm:null,whyPm:null,unauto:null,movedTo:null,movedFrom:null,movedToPm:null,movedFromPm:null});msg='Day back to the plan'+(o.length?' (also '+o.map(q=>DAYN[dw(q)]).join(', ')+')':'');}
    else if(v==='skip'){const o=unlinkMove(d,false);setDay(d,{skip:null,why:null,movedTo:null});msg='Session back in the plan'+(o.length?', taken off '+o.map(q=>DAYN[dw(q)]).join(', '):'');}
    else if(x.mode===v){setDay(d,{mode:null});msg=MODE[v]+' turned off';} /* a second tap says what it did */
    else{setDay(d,{mode:v,skip:null});msg=MODE[v]+' for '+(d===LD.T()?'today':DAYN[dw(d)]);}
    sealUndo();LD.toast(msg,{a:'osUndo',l:'Undo'});closeSheet();
  },
  /* the evening session: modes right away, skip with the heads-up preview */
  osAdjPm:el=>{
    const d=LD.ui.osSheet.d,v=el.dataset.v,x=dayOf(d);let msg='Evening adjusted';
    if(v==='skip'&&!x.skipPm){rebal({type:'skip',slot:'pm',d:d});return;}
    snapUndo(d,PLAN_KEYS);
    if(v==='orig'){unlinkMove(d,true);setDay(d,{skipPm:null,planPm:null,modePm:null,atPm:null,whyPm:null,movedToPm:null,movedFromPm:null});msg='Evening back to the plan';}
    else if(v==='skip'){unlinkMove(d,true);setDay(d,{skipPm:null,whyPm:null,movedToPm:null});msg='Evening session back in the plan';}
    else if(x.modePm===v){setDay(d,{modePm:null});msg='Evening: '+MODE[v]+' turned off';}
    else{setDay(d,{modePm:v});msg='Evening: '+MODE[v];}
    sealUndo();LD.toast(msg,{a:'osUndo',l:'Undo'});closeSheet();
  },
  osSlot:el=>{const S=LD.ui.osSheet;if(!S)return;S.k=el.dataset.k;LD.render();},
  osSwap:()=>{const S=LD.ui.osSheet,id=(document.getElementById('os-sw-id')||{}).value;if(id)rebal({type:'swap',slot:S.k==='pm'?'pm':null,d:S.d,id:id});else LD.toast('Choose a session first');},
  /* switch week A / B: past days and days with something done keep what they had (Audit 1 M16), with Undo */
  osAB:el=>{const P=window.LDPlan,pl=LD.state.plan,m=el.dataset.d,t=LD.T(),PT=LD.PT||{};
    snapUndo(m,PLAN_KEYS);
    const frozen={};
    LD.weekDays(m).forEach(d=>{const sl=slots(d);if(d>=t&&!sl.some(q=>isDone(d,q)))return;const x=dayOf(d),p={};frozen[d]=!!P.pmOf(pl,d,x,PT);
      if(!x.plan&&!x.skip){const a=LD.planAuto(d);if(a&&a.id&&PT[a.id])p.plan=a.id;}
      if(!x.planPm&&!x.skipPm){const q=P.pmFor(pl,d,PT);if(q)p.planPm=q.id;}
      if(Object.keys(p).length)setDay(d,p);});
    const was=P.abOf(pl,m);pl.ab=pl.ab||{};pl.ab[m]=was==='A'?'B':'A';LD.save();
    /* the kept days: an own entry that is now the plan's anyway goes; an evening the other week brings is not added */
    Object.keys(frozen).forEach(d=>{const x=dayOf(d),q=P.pmFor(pl,d,PT);
      if(x.planPm&&q&&q.id===x.planPm)setDay(d,{planPm:null});
      else if(!frozen[d]&&q&&!x.planPm)setDay(d,{skipPm:true,whyPm:'not in the week before the switch'});});
    const u=LD.state.planUndo;if(u){u.ab={m:m,v:pl.ab[m],was:was};}sealUndo();
    LD.toast('Week '+pl.ab[m]+' · days already past stay as they were',{a:'osUndo',l:'Undo'});LD.render();},
  osMove:el=>{const S=LD.ui.osSheet;rebal({type:'move',slot:S.k==='pm'?'pm':null,d:S.d,to:el.dataset.to});},
  osRebApply:()=>applyReb(true),
  osRebOnly:()=>applyReb(false),
  osUndo:()=>{
    const st=LD.state;sealUndo();const u=st.planUndo;if(!u)return;
    let kept=0;
    Object.keys(u.days||{}).forEach(d=>{const x=dayOf(d),patch={};Object.keys(u.days[d]).forEach(k=>{
      if(sameV(x[k],(u.after[d]||{})[k]))patch[k]=u.days[d][k];else kept++;}); /* changed again since: stays */
      if(Object.keys(patch).length)setDay(d,patch);});
    if(u.ab&&st.plan&&st.plan.ab&&st.plan.ab[u.ab.m]===u.ab.v)st.plan.ab[u.ab.m]=u.ab.was; /* the A / B switch */
    st.planUndo=null;LD.save();LD.toast(kept?'Change undone · later edits kept':'Change undone');
    if(LD.ui.osSheet)closeSheet();else LD.render();
  },
  osAddExtra:()=>{
    const d=LD.ui.osSheet.d,id=document.getElementById('os-x-id').value,at=document.getElementById('os-x-at').value||null;
    if(!id){LD.toast('Choose a session first');return;}
    const ex=(dayOf(d).extra||[]).slice();ex.push({id:id,at:at});setDay(d,{extra:ex});
    LD.toast('Session added');closeSheet();
  },
  osDelExtra:el=>{
    const d=el.dataset.d,i=+el.dataset.i,ex=(dayOf(d).extra||[]).slice();ex.splice(i,1);
    setDay(d,{extra:ex.length?ex:null});LD.render();
  },
  osSetAt:()=>{const S=LD.ui.osSheet,at=document.getElementById('os-at').value||null;setDay(S.d,S.k==='pm'?{atPm:at}:{at:at});closeSheet();},
  osSaveGoal:()=>{
    const st=LD.state,t=(document.getElementById('os-g-t').value||'').trim();
    if(!t){LD.toast('Write a goal first');return;}
    st.custom=st.custom||{};
    st.custom.goal={t:t.slice(0,80),date:document.getElementById('os-g-d').value||null,b:document.getElementById('os-g-b').value||null};
    LD.save();closeSheet();
  },
  osSaveFocus:()=>{
    const st=LD.state,m=LD.ui.osSheet.d,v=(document.getElementById('os-f-t').value||'').trim();
    st.custom=st.custom||{};const f=Object.assign({},st.custom.focus||{});if(v)f[m]=v.slice(0,200);else delete f[m];st.custom.focus=f;
    LD.save();closeSheet();
  },
  osDelGoal:()=>{const st=LD.state;if(st.custom)delete st.custom.goal;LD.save();closeSheet();},

  osPRange:el=>{LD.ui.osPR=+el.dataset.v;LD.render();},
  osWeekPrev:()=>{LD.ui.osw=LD.add(LD.ui.osw||LD.monday(LD.T()),-7);LD.render();},
  osWeekNext:()=>{LD.ui.osw=LD.add(LD.ui.osw||LD.monday(LD.T()),7);LD.render();},
  osWeekNow:()=>{LD.ui.osw=LD.monday(LD.T());LD.render();},
  osDay:el=>{LD.ui.tab='train';LD.ui.date=el.dataset.date;LD.ui.tmode='day';LD.render(false);window.scrollTo(0,0);},
  osToday:()=>{LD.ui.date=LD.T();LD.render();},
  osAllTests:()=>{LD.ui.bAll=!LD.ui.bAll;LD.render();},
  osLiftAll:()=>{LD.ui.liftAll=!LD.ui.liftAll;LD.render();},
  osFeel:el=>{
    const id=el.dataset.id,st=LD.state;let z=st.sessions.find(q=>q.gid===id);
    if(!z&&window.LDGarmin&&window.LDGarmin.merge){window.LDGarmin.merge();z=st.sessions.find(q=>q.gid===id);}
    if(!z){const a=acts(el.dataset.date).find(q=>String(q.id)===id);if(!a)return;
      z={id:'g'+id,gid:id,date:el.dataset.date,type:'cardio',kind:actName(a),min:a.min!=null?Math.round(a.min):null,dist:a.km!=null?LD.r1(a.km):null,w:a.watts!=null?Math.round(a.watts):null,hr:a.hr!=null?Math.round(a.hr):null};st.sessions.push(z);}const v=+el.dataset.v;z.feel=z.feel===v?null:v;LD.save();LD.render();},
  osRefresh:()=>{const G=window.LDGarmin;if(G){LD.toast('Checking for new watch data…');G.refresh().then(r=>{LD.toast(G.resultText?G.resultText(r):'Done');LD.safeRender();});}},
  osD:el=>{const u=LD.ui;if(!u.osD)u.osY=window.scrollY;u.osD={t:el.dataset.t,id:el.dataset.id,d:el.dataset.d};LD.render(false);window.scrollTo(0,0);},
  osBack:()=>{const u=LD.ui,y=u.osY||0;u.osD=null;LD.render(false);window.scrollTo(0,y);},
  osRange:el=>{LD.ui.osR=+el.dataset.v;LD.render();}
});
/* Lights out settings on the sleep page: a bad value is not saved (the field shows the stored one again) */
if(LD.CHG)LD.CHG.sleepSet=el=>{
  const k=el.dataset.k,s=Object.assign({},sleepPrefs()),v=el.value;
  if(k==='def'){if(v&&!/^\d\d:\d\d$/.test(v)){LD.toast('Not saved: use a time like 06:00');LD.render();return;}s.def=v||null;}
  else if(k==='lead'||k==='need'){const n=+v,ok=k==='lead'?n>=0&&n<=180:n>=300&&n<=660;if(!ok){LD.render();return;}s[k]=n;}
  else return;
  LD.state.settings.sleep=s;LD.save();LD.render();
};
/* day rows are divs (they hold a Change button): Enter / Space open them like a button */
document.addEventListener('keydown',e=>{
  const el=e.target;
  if((e.key==='Enter'||e.key===' ')&&el&&el.getAttribute&&el.getAttribute('role')==='button'&&el.dataset.a){e.preventDefault();el.click();}
  /* Enter in the weight field on Today saves, like the Save button */
  else if(e.key==='Enter'&&el&&el.id==='os-wq-i'){e.preventDefault();LD.ACT.osWSave();}
});
/* Esc closes a sheet, else goes back from a detail page */
function onEsc(){if(LD.ui.osSheet){closeSheet();return true;}if(LD.ui.osD){LD.ACT.osBack();return true;}return false;}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&onEsc())e.preventDefault();});
/* Training's session list (Audit 1 M12): a choice goes through the usual preview (swap, rest of the week, Undo);
   «Plan: auto» brings the day back to its plan, also a skipped or moved session */
function planPick(d,id){
  const x=dayOf(d);
  if(id&&id===(x.skip?null:LD.planFor(d).id))return;
  if(id&&d<LD.T()){ /* a past day: what you did, without a rebalance of the week */
    snapUndo(d,PLAN_KEYS);unlinkMove(d,false);const a=LD.planAuto(d);setDay(d,{plan:a&&a.id===id?null:id,skip:null,why:'swapped for '+LD.planName(a||{}),movedTo:null});sealUndo();
    LD.toast('Session changed',{a:'osUndo',l:'Undo'});LD.render();return;}
  if(id){rebal({type:'swap',d:d,id:id});return;}
  snapUndo(d,PLAN_KEYS);unlinkMove(d,false);setDay(d,{plan:null,skip:null,why:null,mode:null,movedTo:null,movedFrom:null});sealUndo();
  LD.toast('Back to the plan',{a:'osUndo',l:'Undo'});LD.render();
}
window.LDOS={lineSvg:lineSvg,barsSvg:barsSvg,detail:detail,cardioDay:cardioDay,today:today,plan:plan,trainTop:trainTop,trainBottom:trainBottom,prog:prog,hero:hero,ampelFor:ampelFor,verdictFor:verdictFor,hrv7:hrv7,dayStart:dayStart,planPick:planPick,assess:assess,reviewInput:reviewInput,weekStats:weekStats,slots:slots,dayItems:dayItems,trainSlots:trainSlots,unlinkMove:unlinkMove,paceMS:paceMS,sessMin:sessMin,e1Clean:e1Clean};
LD.render();
})();
