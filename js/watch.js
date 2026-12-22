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

/* slots: [{key, sport, at}] · acts: [{id, type, start, min, own}] (own = a session logged in the app, no start time)
   lifted: a gym log exists for the day → watch strength never ticks a session · skip: {activityId:true} (undone by hand)
   Returns {ticks:{slotKey:{id,own,sport,min,start}}, shown:[activities that ticked nothing]} */
function matchWatch(o){
  const slots=(o.slots||[]).filter(s=>s&&s.sport),skip=o.skip||{},ticks={},shown=[];
  const acts=(o.acts||[]).map(a=>({a:a,sp:sportOfActivity(a.type)})).filter(x=>x.sp&&!skip[String(x.a.id)])
    .sort((x,y)=>String(x.a.start||'~')<String(y.a.start||'~')?-1:1);
  acts.forEach(x=>{
    const a=x.a,sp=x.sp,per=periodOf(a.start);
    let hit=null;
    if(!(sp==='strength'&&o.lifted&&!a.own)){
      const free=slots.filter(s=>!ticks[s.key]);
      const exact=s=>s.sport===sp,any=s=>s.sport==='any'&&sp!=='strength';
      const fits=[[exact,true],[exact,false],[any,true],[any,false]];
      for(let i=0;i<fits.length&&!hit;i++)hit=free.find(s=>fits[i][0](s)&&(!fits[i][1]||(per&&slotPeriod(s)===per)))||null;
    }
    if(hit)ticks[hit.key]={id:String(a.id),own:!!a.own,sport:sp,min:num(a.min),start:a.start||null};
    else shown.push(a);
  });
  return {ticks:ticks,shown:shown};
}

const API={sportOfActivity:sportOfActivity,isIndoorRide:isIndoorRide,kindOfActivity:kindOfActivity,sportOfSlot:sportOfSlot,periodOf:periodOf,matchWatch:matchWatch};
root.LDWatch=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window!=='undefined'?window:globalThis);
