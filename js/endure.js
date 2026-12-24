/* Endurance as pure functions: no DOM, no app state. Loaded before os.js (window.LDEndure) and by the node tests.
   - sameBeat: «Am I getting fitter?» The pace of easy runs at the same heart rate, outdoor and treadmill apart
   - capOf / capVerdict: the heart-rate cap for easy sessions (top of Zone 2 from intervals.icu) and kept / not kept
   - segments / beltAt / nextSpeed: the treadmill mode, only for intervals that read clearly from the plan text
   - wxCheck: is the forecast at the session's hours fit for outside (run, ride)
   Every threshold is a start value (START), not a study value. */
(function(root){
'use strict';
const num=v=>(v==null||v===''||isNaN(+v))?null:+v;
const START={
  MIN_MIN:25,   /* an easy run counts from 25 min */
  EASY:0.7,     /* … with at least 70 % of its time in Zone 1–2 */
  CLIMB:15,     /* outdoor: at most 15 m of climb per km */
  MIN_N:6,      /* a curve and a verdict from 6 easy runs */
  LAST:4,       /* the line: median of the last 4 runs */
  WEEKS:8,      /* compared with 8 weeks ago */
  KEEP:0.8,     /* easy kept: at least 80 % of the time under the cap */
  STEP:0.2,     /* treadmill: one step is 0.2 km/h */
  COLD:0,       /* weather: 0 °C or colder */
  WET:70,       /* … rain or snow from 70 % */
  AHEAD:36,     /* … at most 36 h ahead */
  STALE:6       /* … a forecast older than 6 h says nothing */
};
const median=a=>{const s=a.filter(v=>v!=null&&!isNaN(v)).slice().sort((x,y)=>x-y),n=s.length;return n?(n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2):null;};
const addDays=(d,n)=>{const x=new Date(d+'T12:00:00');x.setDate(x.getDate()+n);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
/* run | ride | null (walks and the rest count for nothing here) */
function sportOf(type){const t=String(type||'').toLowerCase();if(/walk|hik/.test(t))return null;if(/run/.test(t))return 'run';if(/ride|cycl|biking|virtual/.test(t))return 'ride';return null;}
const zsum=z=>Array.isArray(z)?z.reduce((s,v)=>s+(num(v)||0),0):0;
/* share of the time in Zone 1 + 2 (hrz: minutes per zone) */
function easyShare(a){const z=a&&a.hrz,t=zsum(z);return t>0?((num(z[0])||0)+(num(z[1])||0))/t:null;}

/* ---------- Same heartbeat ----------
   list: activities with their day [{d, id, type, min, km, hr, hrz, elev, trainer}]; where: 'out' | 'belt'; t: today.
   Pace is scaled to the median heart rate of all these runs (speed × ref / hr): an estimate for a narrow pulse range. */
function beatRuns(list,where){
  return (list||[]).filter(a=>a&&sportOf(a.type)==='run'&&(!!a.trainer)===(where==='belt')&&num(a.min)>=START.MIN_MIN&&num(a.km)>0&&num(a.hr)>60)
    .filter(a=>{const e=easyShare(a);return e!=null&&e>=START.EASY;})
    .filter(a=>where==='belt'||!(num(a.elev)>0)||a.elev/a.km<=START.CLIMB)
    .sort((x,y)=>String(x.d)<String(y.d)?-1:String(x.d)>String(y.d)?1:0);
}
function sameBeat(list,where,t){
  const runs=beatRuns(list,where),n=runs.length,ref=n?Math.round(median(runs.map(a=>+a.hr))):null;
  const pts=runs.map(a=>{const kmh=a.km/(a.min/60);return {d:a.d,id:a.id,hr:Math.round(a.hr),raw:3600/kmh,v:3600/(kmh*ref/a.hr)};});
  const out={where:where,n:n,need:START.MIN_N,ref:ref,pts:pts};
  if(n<START.MIN_N)return out;
  /* the line: median of the last 4; the usual scatter: 1.4826 × median distance from it (about one SD), at least 2 s */
  const line=pts.map((p,i)=>median(pts.slice(Math.max(0,i-START.LAST+1),i+1).map(q=>q.v)));
  const s=Math.max(2,1.4826*median(pts.map((p,i)=>Math.abs(p.v-line[i]))));
  /* then: the line at the last run 8 weeks ago or earlier; without one, at the first full median (since that day) */
  const cut=addDays(t,-7*START.WEEKS);let j=-1;pts.forEach((p,i)=>{if(p.d<=cut)j=i;});
  const since=j<START.LAST-1;if(since)j=START.LAST-1; /* fewer than 4 runs that old: from the first full median on */
  const now=line[n-1],then=line[j],delta=then-now; /* seconds per km, > 0 = faster now */
  const last=pts[n-1];
  return Object.assign(out,{line:line,s:s,band:1.5*s,now:now,then:then,thenD:pts[j].d,since:since,delta:delta,level:Math.abs(delta)<=s,
    last:{d:last.d,id:last.id,v:last.v,inside:Math.abs(last.v-now)<=1.5*s,faster:last.v<now}});
}

/* ---------- Easy cap ----------
   the cap of a sport: the top of Zone 2 (hrz_b[1], bpm) of the newest activity of that sport that has zones */
function capOf(list,sport){
  for(let i=(list||[]).length-1;i>=0;i--){const a=list[i];if(a&&sportOf(a.type)===sport&&Array.isArray(a.hrz_b)&&num(a.hrz_b[1])>80)return {bpm:Math.round(a.hrz_b[1]),d:a.d||null};}
  return null;
}
/* after the session: its own zones (the times belong to its own limits); at least 10 min with zones */
function capVerdict(a){
  const z=a&&a.hrz,tot=zsum(z),b=a&&Array.isArray(a.hrz_b)&&num(a.hrz_b[1])>80?Math.round(a.hrz_b[1]):null;
  if(!b||tot<10)return null;
  const under=(num(z[0])||0)+(num(z[1])||0);
  return {cap:b,kept:under/tot>=START.KEEP,under:Math.round(under),tot:Math.round(tot),above:Math.round(tot-under)};
}

/* ---------- Treadmill mode ----------
   «15 min easy, 5 × 3 min hard / 2 min jog, 10 min cool-down» → the parts in order. Every part with a time must read
   clearly, else null (no treadmill mode); a sentence without a time («Below 0 °C do it indoors») is left out.
   Kinds: easy (warm-up), hard, jog (between reps), cool (cool-down). Nothing is changed: the reps keep their jogs. */
const DEC=s=>parseFloat(String(s).replace(',','.'));
function segments(text){
  const parts=String(text||'').split(/,\s*|;\s*|\.\s+|\.$/).map(x=>x.trim()).filter(Boolean),out=[];let reps=0;
  for(const x of parts){
    let m=x.match(/^(\d+)\s*[×x]\s*(\d+(?:[.,]\d+)?)\s*min(?:\s+(?:hard|fast))?\s*(?:\/|with)\s*(\d+(?:[.,]\d+)?)\s*min\s+(?:easy\s+)?(?:jog|walk|recovery)(?:\s+between)?$/i);
    if(m){const n=+m[1],h=Math.round(DEC(m[2])*60),r=Math.round(DEC(m[3])*60);if(!(n>=1&&n<=30&&h>=15&&r>=0))return null;
      for(let i=1;i<=n;i++){out.push({k:'hard',sec:h,rep:i,of:n});if(r>0)out.push({k:'jog',sec:r,rep:i,of:n});}reps+=n;continue;}
    m=x.match(/^(\d+)\s*min\s+(easy|warm-?up|cool-?down)$/i);
    if(m){out.push({k:/cool/i.test(m[2])?'cool':'easy',sec:+m[1]*60});continue;}
    if(/\d\s*(?:min|km|m\b|s\b|sec|×)|\d\s*x\s*\d/i.test(x))return null;
  }
  return reps>0?out:null;
}
const SPEED_OF={easy:'easy',hard:'hard',jog:'jog',cool:'jog'};
/* where a run is after sec seconds: the part, its index and the seconds left in it */
function beltAt(segs,sec){
  let t=0;for(let i=0;i<segs.length;i++){if(sec<t+segs[i].sec)return {i:i,seg:segs[i],left:t+segs[i].sec-sec};t+=segs[i].sec;}
  return {i:segs.length,seg:null,left:0,done:true};
}
const beltTotal=segs=>segs.reduce((s,x)=>s+x.sec,0);
/* a speed typed in: 3–25 km/h, one decimal; anything else is no value */
function speedOk(v){const n=DEC(v);return n>=3&&n<=25?Math.round(n*10)/10:null;}
/* next time: from the lowest hard speed of the last run. +0.2 only when every rep was run and there was more in the
   tank, −0.2 after «Too much», else the same */
function nextSpeed(e){
  if(!e||!Array.isArray(e.reps))return null;
  const r=e.reps.map(num).filter(v=>v>0);if(!r.length)return null;
  const of=num(e.of)||r.length,lo=Math.min.apply(null,r),hi=Math.max.apply(null,r),held=r.length>=of;
  let v=lo,why='same';
  if(e.feel==='much'){v=lo-START.STEP;why='down';}
  else if(e.feel==='more'&&held){v=lo+START.STEP;why='up';}
  return {kmh:Math.round(v*10)/10,lo:lo,hi:hi,n:r.length,of:of,held:held,feel:e.feel||null,why:why};
}

/* ---------- Weather at the session's hours ----------
   W: the Open-Meteo answer {hourly:{time,temperature_2m,precipitation_probability,weather_code}, daily:{time,sunrise,sunset}}.
   o: {d, at:'HH:MM' | null, mins, sport:'run'|'ride', now (ms), fetched (ms)}.
   null = nothing to say (no data, already started, too far ahead); {stale:true} = the forecast is too old for a verdict.
   Without a time the daytime 08–18 counts, and only when every hour of it is bad. A ride in the dark counts as bad too. */
const SNOW=c=>(c>=71&&c<=77)||c===85||c===86;
const hh=n=>String(n).padStart(2,'0');
function wxCheck(W,o){
  if(!W||!W.hourly||!o||!o.fetched||o.now-o.fetched>START.STALE*3600e3)return {stale:true};
  const H=W.hourly,T=H.time||[],allDay=!/^\d\d:\d\d$/.test(o.at||'');
  let sm=allDay?8*60:(+o.at.slice(0,2))*60+(+o.at.slice(3));
  if(allDay&&new Date(o.d+'T08:00:00').getTime()<o.now){const n=new Date(o.now);sm=Math.max(sm,(n.getHours()+1)*60);if(sm>=17*60)return null;} /* today: the hours still to come */
  const mins=allDay?18*60-sm:Math.max(15,num(o.mins)||45);
  const start=new Date(o.d+'T'+hh(Math.floor(sm/60))+':'+hh(sm%60)+':00').getTime();
  if(isNaN(start)||start<o.now||start-o.now>START.AHEAD*3600e3)return null;
  const hours=[];for(let m=Math.floor(sm/60)*60;m<sm+mins;m+=60){const dd=m>=1440?addDays(o.d,1):o.d,i=T.indexOf(dd+'T'+hh(Math.floor(m/60)%24)+':00');if(i<0)return null;
    hours.push({t:num(H.temperature_2m[i]),p:num(H.precipitation_probability[i]),c:num(H.weather_code[i])});}
  if(!hours.length||hours.some(x=>x.t==null))return null;
  const badH=x=>x.t<=START.COLD||(x.c!=null&&x.c>=95)||(x.p!=null&&x.p>=START.WET);
  const use=allDay?(hours.every(badH)?hours:[]):hours;
  if(!use.length)return {bad:false};
  const t=Math.min.apply(null,use.map(x=>x.t)),p=Math.max.apply(null,use.map(x=>x.p||0));
  const r={cold:t<=START.COLD,storm:use.some(x=>x.c!=null&&x.c>=95),wet:p>=START.WET,snow:use.some(x=>SNOW(x.c)),t:Math.round(t),p:p,allDay:allDay,dark:false};
  if(o.sport==='ride'&&!allDay&&W.daily){const k=(W.daily.time||[]).indexOf(o.d),sr=k>=0?Date.parse(W.daily.sunrise[k]):NaN,ss=k>=0?Date.parse(W.daily.sunset[k]):NaN;
    if(!isNaN(sr)&&!isNaN(ss)&&(start<sr||start+mins*60e3>ss)){r.dark=true;r.sunset=String(W.daily.sunset[k]).slice(11,16);r.sunrise=String(W.daily.sunrise[k]).slice(11,16);}}
  r.bad=r.cold||r.storm||r.wet||r.dark;
  return r;
}

const API={START:START,median:median,sportOf:sportOf,easyShare:easyShare,beatRuns:beatRuns,sameBeat:sameBeat,capOf:capOf,capVerdict:capVerdict,
  segments:segments,SPEED_OF:SPEED_OF,beltAt:beltAt,beltTotal:beltTotal,speedOk:speedOk,nextSpeed:nextSpeed,wxCheck:wxCheck};
root.LDEndure=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window!=='undefined'?window:globalThis);
