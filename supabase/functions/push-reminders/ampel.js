/* Morning traffic light (green / yellow / red) as pure functions: no DOM, no app state.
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
/* same base as the readiness: the 60-day baseline and its spread (SD); no verdict under 14 days of data.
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
const API={num:num,add:add,mean:mean,sd:sd,baseline:baseline,ampelCalc:ampelCalc,ampelFor:ampelFor};
root.LDAmpel=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window!=='undefined'?window:globalThis);
