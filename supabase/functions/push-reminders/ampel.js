/* Morning traffic light (green / yellow / red), the verdict of the day (one night vs. the 7-day trend) and the
   lights-out time as pure functions: no DOM, no app state.
   Used by the app (js/os.js, window.LDAmpel) and by the push function on the server.
   The server runs an identical copy: supabase/functions/push-reminders/ampel.js. tests/push.test.mjs fails
   if the two files differ, so change THIS file and copy it over (the setup script and the test tell you how). */
(function(root){
'use strict';
const num=v=>(v==null||v===''||isNaN(+v))?null:+v;
const add=(s,n)=>{const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
function sd(a){const m=mean(a);return a.length>1?Math.sqrt(a.reduce((x,y)=>x+(y-m)*(y-m),0)/(a.length-1)):null;}
/* rows = {'YYYY-MM-DD': {hrv, rhr, sleep_score, ...}}; the 60 days before t, without t itself */
function baseline(rows,key,t){
  const vals=[];
  for(let i=60;i>=1;i--){const v=num(((rows||{})[add(t,-i)]||{})[key]);if(v!=null)vals.push(v);}
  return {m:mean(vals),s:sd(vals),n:vals.length};
}
/* the 60-day baseline and its spread (SD); no verdict under 14 days of data.
   Green = HRV and resting HR inside the normal range the app shows (mean ± half a spread, js/os.js normalRange)
   and no poor sleep score. A sleep score under 50 alone is red (even when HRV or resting HR is missing). */
function ampelCalc(rhr,hrv,sc,hb,rb){
  if(sc!=null&&sc<50)return 'red';
  if(rhr==null||hrv==null||hb.m==null||rb.m==null||!hb.s||!rb.s||hb.n<14||rb.n<14)return null;
  if(hrv<hb.m-1.5*hb.s||rhr>rb.m+1.5*rb.s)return 'red';
  if(hrv>=hb.m-.5*hb.s&&rhr<=rb.m+.5*rb.s&&(sc==null||sc>=70))return 'green';
  return 'yellow';
}
function ampelFor(rows,x,t){
  x=x||{};
  return ampelCalc(num(x.rhr),num(x.hrv),num(x.sleep_score),baseline(rows,'hrv',t),baseline(rows,'rhr',t));
}

/* ---------- One night vs. trend (report 06): the verdict of the day ----------
   START VALUES, chosen, not validated on your data: change them here and copy this file to the server.
   TREND_DAYS: nights in the trend, the ones BEFORE last night (so one very bad night cannot drag the week down and
   judge itself twice: the two halves stay apart); TREND_MIN: nights with HRV needed for a trend;
   TREND_SD: the 7-day mean of ln(HRV) is low when it is more than TREND_SD spreads below the 60-day mean of ln(HRV)
   (the spread of the daily ln values; 7-day lnRMSSD as recommended by the AIS, 0.5 SD is a practitioners' rule). */
const TREND_DAYS=7,TREND_MIN=4,TREND_SD=0.5;
function hrvTrend(rows,t){
  const ln=v=>v!=null&&v>0?Math.log(v):null,wk=[],base=[];
  for(let i=1;i<=TREND_DAYS;i++){const v=ln(num(((rows||{})[add(t,-i)]||{}).hrv));if(v!=null)wk.push(v);}
  for(let i=60;i>=1;i--){const v=ln(num(((rows||{})[add(t,-i)]||{}).hrv));if(v!=null)base.push(v);}
  const m=mean(base),s=sd(base),o={n:wk.length,of:TREND_DAYS,low:null};
  if(wk.length<TREND_MIN||base.length<14||!s)return o;
  const w=mean(wk);
  return Object.assign(o,{low:w<m-TREND_SD*s,avg:Math.exp(w),lo:Math.exp(m-TREND_SD*s),hi:Math.exp(m+TREND_SD*s)});
}
/* which value made the night red: 'sleep' (score under 50), 'hrv' or 'rhr' (1.5 spreads off the baseline) */
function nightWhy(rows,x,t){
  const sc=num((x||{}).sleep_score),hrv=num((x||{}).hrv),rhr=num((x||{}).rhr),hb=baseline(rows,'hrv',t),rb=baseline(rows,'rhr',t);
  if(sc!=null&&sc<50)return 'sleep';
  if(hrv!=null&&hb.m!=null&&hb.s&&hrv<hb.m-1.5*hb.s)return 'hrv';
  if(rhr!=null&&rb.m!=null&&rb.s&&rhr>rb.m+1.5*rb.s)return 'rhr';
  return null;
}
/* The night counts only as an outlier (the red thresholds above); the week decides with the trend:
     go    night fine, week fine          → green
     night one bad night, week fine       → yellow (train as planned)
     slide night fine, week below range   → yellow (cut one set)
     back  night bad, week below range    → red (easy or rest)
   Without a trend (fewer than TREND_MIN nights): ok (green) or poor (red) from the night alone.
   null: no verdict (the night's values are missing or there is no 14-day baseline), as ampelFor. */
const V_COLOUR={go:'green',ok:'green',night:'yellow',slide:'yellow',back:'red',poor:'red'};
function verdict(rows,x,t){
  const night=ampelFor(rows,x,t);if(night==null)return null;
  const tr=hrvTrend(rows,t),bad=night==='red';
  const v=tr.low==null?(bad?'poor':'ok'):bad?(tr.low?'back':'night'):(tr.low?'slide':'go');
  return {v:v,a:V_COLOUR[v],night:night,trend:tr,why:bad?nightWhy(rows,x,t):tr.low?'trend':null};
}

/* ---------- Lights out (report 09): bedtime from tomorrow's first session ----------
   at 'HH:MM' (the first session), lead: minutes up before it, need: minutes of sleep. START VALUES: FALL_ASLEEP minutes
   to fall asleep, the push PUSH_BEFORE minutes before lights out, only for a start up to EARLY_MAX ('No early start'). */
const FALL_ASLEEP=20,PUSH_BEFORE=60,EARLY_MAX=10*60,LEAD0=45,NEED0=480;
const hmMin=s=>{const m=/^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(s||''));return m?+m[1]*60+(+m[2]):null;};
const minHm=m=>{m=((Math.round(m)%1440)+1440)%1440;return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');};
function lightsOut(at,lead,need){
  const a=hmMin(at);if(a==null||a>EARLY_MAX)return null;
  lead=num(lead);need=num(need);
  if(lead==null||lead<0||lead>180)lead=LEAD0;
  if(need==null||need<300||need>660)need=NEED0;
  const up=a-lead,out=up-need-FALL_ASLEEP;
  /* out and push are minutes of the evening before (negative = before midnight): 20:55 → -185 */
  return {at:minHm(a),up:minHm(up),out:minHm(out),push:minHm(out-PUSH_BEFORE),outMin:out,pushMin:out-PUSH_BEFORE,lead:lead,need:need,fall:FALL_ASLEEP};
}
/* when the day starts for Lights out: day = {d, at, am} (js/push.js planDays). The first session's time if it is early
   (up to EARLY_MAX); else, for a morning session without a time on a weekday, the usual start def ('HH:MM' or null) */
function wakeAt(day,def){
  if(!day||day.k==='r')return null;
  const a=hmMin(day.at);if(a!=null&&a<=EARLY_MAX)return minHm(a);
  const wd=day.d?new Date(day.d+'T12:00:00Z').getUTCDay():0;
  return day.am&&wd>=1&&wd<=5&&hmMin(def)!=null&&hmMin(def)<=EARLY_MAX?minHm(hmMin(def)):null;
}
const API={wakeAt:wakeAt,num:num,add:add,mean:mean,sd:sd,baseline:baseline,ampelCalc:ampelCalc,ampelFor:ampelFor,hrvTrend:hrvTrend,nightWhy:nightWhy,verdict:verdict,
  lightsOut:lightsOut,hmMin:hmMin,minHm:minHm,START:{TREND_DAYS:TREND_DAYS,TREND_MIN:TREND_MIN,TREND_SD:TREND_SD,FALL_ASLEEP:FALL_ASLEEP,PUSH_BEFORE:PUSH_BEFORE,EARLY_MAX:EARLY_MAX,LEAD0:LEAD0,NEED0:NEED0}};
root.LDAmpel=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window!=='undefined'?window:globalThis);
