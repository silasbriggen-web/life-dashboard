/* Watch activities ↔ planned sessions, as pure functions: no DOM, no app state. Loaded before os.js (window.LDWatch) and by the node tests.
   A session of the day is ticked off by an activity of the same sport; morning or evening is decided by the start time.
   Nothing is ever moved or changed in the plan: an activity without a matching session is only shown. */
(function(root){
'use strict';
const num=v=>(v==null||v===''||isNaN(+v))?null:+v;

/* Garmin type key → strength | ride | run | ski | other (other = shown, but ticks only a session that accepts any sport) | null (not training: walking, yoga …) */
function sportOfActivity(type){
  const t=String(type||'').toLowerCase();
  if(/strength|weight/.test(t))return 'strength';
  if(/yoga|pilates|breath|meditation|stretch|mobility|walk|hik/.test(t))return null;
  if(/ski|snowboard/.test(t))return 'ski';
  if(/cycl|biking|ride/.test(t))return 'ride';
  if(/run/.test(t))return 'run';
  return 'other';
}
/* indoor / virtual ride (Zwift): virtual_ride, VirtualRide, indoor_cycling … */
const isIndoorRide=type=>/virtual|indoor/.test(String(type||'').toLowerCase())&&sportOfActivity(type)==='ride';
/* Garmin type → the app's cardio kind for the training list; null = not imported (strength is logged in the app, walking only from 45 min).
   The one mapping for the import (js/garmin.js) and the auto-tick here. */
function kindOfActivity(type,min,date){
  const t=String(type||'').toLowerCase(),sp=sportOfActivity(t),m=num(min)||0;
  if(sp==='strength')return null;
  if(sp==='ride')return isIndoorRide(t)?'Zwift ride':'Road ride';
  if(sp==='run')return 'Run';
  if(/swim/.test(t))return 'Swim';
  if(/soccer|football/.test(t)){const d=new Date(date+'T12:00:00').getDay();return (d===0||d===6)?'Match':'Football training';}
  if(/hik|walk/.test(t))return m>=45?'Walk / hike':null;
  if(sp===null)return null;
  return m>=20?'Other':null;
}
/* the sport a planned session asks for: strength | run | ride | ski | any (a choice or a mixed session) | null (rest). sportFn = LDPlan.sport */
function sportOfSlot(p,sportFn){
  if(!p||p.k==='r')return null;
  if(p.k==='s')return 'strength';
  const sp=sportFn?sportFn(p.id,p):'other';
  if(sp==='run')return 'run';
  if(sp==='bike')return 'ride';
  const txt=(String(p.id||'')+' '+(p.t||'')).toLowerCase();
  if(/ski|langlauf/.test(txt)&&!/\bor\b|\boder\b|run|ride|bike/.test(txt))return 'ski';
  return 'any';
}
/* "2026-12-22 07:15:00" or "2026-12-22T07:15" → 'am' (before 13:00) | 'pm' | null (no time) */
function periodOf(start){
  const m=String(start||'').match(/[T\s](\d{1,2}):(\d{2})/);
  return m?(+m[1]<13?'am':'pm'):null;
}
const slotPeriod=sl=>periodOf('T'+(sl.at||''))||(sl.key==='pm'?'pm':'am');

/* the shortest activity that counts for a slot (Audit 1 H3): an «Easy» slot takes 20 min of anything easy;
   otherwise at least 40 % of the planned minutes and never under 15 min (a warm-up or a ride to work ticks nothing) */
function minFor(s){return s.easy?20:s.mins>0?Math.max(15,Math.round(.4*s.mins)):15;}
/* slots: [{key, sport, at, mins, easy}] · acts: [{id, type, start, min, own}] (own = a session logged in the app, no start time)
   lifted: a gym log exists for the day → watch strength never ticks a session · skip: {activityId:true} (undone by hand)
   An activity without a duration (a gym log) is not checked for length. The longest activity gets the slot first
   (an evening run of 45 min beats a 6 min warm-up), morning or evening is still decided by the start time.
   A slot on «Easy» (mode easy) accepts a ride, run or walk of 20 min or more (Spec 4).
   Returns {ticks:{slotKey:{id,own,sport,min,start}}, shown:[activities that ticked nothing]} */
function matchWatch(o){
  const slots=(o.slots||[]).filter(s=>s&&s.sport),skip=o.skip||{},ticks={},shown=[];
  const len=x=>{const m=num(x.a.min);return m==null?1e9:m;};
  const acts=(o.acts||[]).map(a=>({a:a,sp:sportOfActivity(a.type)||(/walk|hik/i.test(String(a.type||''))?'walk':null)})).filter(x=>x.sp&&!skip[String(x.a.id)])
    .sort((x,y)=>len(y)-len(x)||(String(x.a.start||'~')<String(y.a.start||'~')?-1:1));
  acts.forEach(x=>{
    const a=x.a,sp=x.sp,per=periodOf(a.start),m=num(a.min);
    let hit=null;
    if(!(sp==='strength'&&o.lifted&&!a.own)){
      const free=slots.filter(s=>!ticks[s.key]&&(m==null||m>=minFor(s)));
      const exact=s=>!s.easy&&s.sport===sp,any=s=>s.easy?sp!=='strength':s.sport==='any'&&sp!=='strength'&&sp!=='walk';
      const fits=[[exact,true],[exact,false],[any,true],[any,false]];
      for(let i=0;i<fits.length&&!hit;i++)hit=free.find(s=>fits[i][0](s)&&(!fits[i][1]||(per&&slotPeriod(s)===per)))||null;
    }
    if(hit)ticks[hit.key]={id:String(a.id),own:!!a.own,sport:sp,min:m,start:a.start||null};
    else if(sp!=='walk')shown.push(a);
  });
  return {ticks:ticks,shown:shown};
}

/* Spec 2: the same workout from two sources (watch and Zwift, or Garmin before and intervals.icu after the switch) counts once.
   Same when: same sport, start at most 10 min apart, overlap at least 80 % of the shorter one. Without a start time
   (older rows) only the same sport and minutes within 5 %. Kept: the one with watts, else the one with distance;
   empty fields (heart rate …) come from the other. ids: every id of the group. The input is not changed. */
const tmin=s=>{const m=String(s||'').match(/^(\d{4}-\d\d-\d\d)[T\s](\d{1,2}):(\d{2})/);return m?Date.UTC(+m[1].slice(0,4),+m[1].slice(5,7)-1,+m[1].slice(8))/60000+(+m[2])*60+(+m[3]):null;};
function sameAct(a,b){
  if(sportOfActivity(a.type)!==sportOfActivity(b.type)||String(a.id)===String(b.id))return false;
  const ma=num(a.min),mb=num(b.min);if(!(ma>0&&mb>0))return false;
  const sa=tmin(a.start),sb=tmin(b.start);
  if(sa==null||sb==null)return sa==null&&sb==null&&Math.abs(ma-mb)<=.05*Math.max(ma,mb);
  if(Math.abs(sa-sb)>10)return false;
  const ov=Math.min(sa+ma,sb+mb)-Math.max(sa,sb);
  return ov>=.8*Math.min(ma,mb);
}
function dedupe(acts){
  const out=[];
  (acts||[]).forEach(a=>{
    if(!a||typeof a!=='object')return;
    const i=out.findIndex(g=>g.members.some(m=>sameAct(m,a)));
    if(i<0){out.push({members:[a]});return;}
    out[i].members.push(a);
  });
  return out.map(g=>{
    if(g.members.length===1)return g.members[0];
    const rank=x=>(num(x.watts)>0?2:0)+(num(x.km)>0?1:0);
    const ms=g.members.slice().sort((x,y)=>rank(y)-rank(x)),o=Object.assign({},ms[0]);
    ms.slice(1).forEach(m=>Object.keys(m).forEach(k=>{if(o[k]==null||o[k]==='')o[k]=m[k];}));
    o.ids=ms.map(m=>String(m.id));
    return o;
  });
}
const API={dedupe:dedupe,sportOfActivity:sportOfActivity,isIndoorRide:isIndoorRide,kindOfActivity:kindOfActivity,sportOfSlot:sportOfSlot,periodOf:periodOf,matchWatch:matchWatch,minFor:minFor};
root.LDWatch=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window!=='undefined'?window:globalThis);
