/* Workouts to the watch and Zwift (Settings → Workouts to watch and Zwift), Spec 3. Off by default.
   Chain: switched on here (settings.wko, synced) → this file writes the next 7 days (js/workout.js buildDays) into the
   table planned_workouts → garmin/push_workouts.py in the Garmin workflow sends them to intervals.icu (only with the
   repository variable PUSH_WORKOUTS=1) → intervals.icu passes them on to Garmin and Zwift.
   The app never holds the intervals.icu key and never says «on your watch»: it cannot know that. */
(function(){
'use strict';
const LD=window.LD,W=window.LDWorkout;
if(!LD||!W)return;
const LOCAL=LD.KEY+'.wko';
let local=(()=>{try{return JSON.parse(localStorage.getItem(LOCAL)||'null')||{};}catch(e){return{};}})();
const saveLocal=()=>{try{localStorage.setItem(LOCAL,JSON.stringify(local));}catch(e){}};
let srv=null,lastErr='',synced=false,upT=null;
const sync=()=>window.LDSync;
const user=()=>sync()&&sync().user&&sync().user();
const client=()=>sync()&&sync().client&&sync().client();
const esc=s=>LD.esc(s);

function built(){return W.buildDays(LD.state,LD.T(),window.LDPlan);}
const anyOn=()=>{const o=W.enabled(LD.state);return o.ride||o.run;};

/* writes days when they changed. Never before this device has synced (an old plan must not overwrite a newer one),
   and never while the switch was never on (the table may not exist: nothing is written until it is wanted). */
async function upload(force){
  const sb=client(),u=user();
  if(!sb||!u||!navigator.onLine||!synced)return;
  const days=built().days,js=JSON.stringify(days);
  if(!anyOn()&&(local.last==null||local.last==='{}'))return;
  if(!force&&js===local.last)return;
  const r=await sb.from('planned_workouts').upsert({user_id:u.id,days:days});
  if(r.error){lastErr=/planned_workouts|relation|schema cache|PGRST205|42P01/i.test(r.error.message||'')?'The table planned_workouts is missing: run supabase/workouts.sql once (README).':r.error.message;LD.render();return;}
  lastErr='';local.last=js;saveLocal();
  await fetchStatus();
}
async function fetchStatus(){
  const sb=client(),u=user();
  if(!sb||!u||!anyOn())return;
  const r=await sb.from('planned_workouts').select('days,sent,sent_at').eq('user_id',u.id).maybeSingle();
  if(r.error)return;
  srv=r.data||{days:{},sent:{}};LD.render();
}
const schedule=()=>{clearTimeout(upT);upT=setTimeout(()=>{upload(false).catch(()=>{});},4000);};

/* one line under a session in Today / Plan: only for a switched-on sport, only in the next 7 days */
function slotLine(d,sl){
  if(!sl||!sl.p||sl.p.k!=='c'||!anyOn())return '';
  const t=LD.T();if(d<t||LD.diff(t,d)>6)return '';
  const b=built(),key=d+'|'+sl.key,st=W.status(key,b.days[key],b.why[key],srv);
  if(!st)return '';
  const again=(st.k==='ok'||st.k==='err')&&d>=t?' <button class="os-link" data-a="wkoAgain" data-d="'+d+'">Send again</button>':'';
  return '<p class="os-wko '+st.k+'">'+esc(st.t)+again+'</p>';
}

/* ---------- Settings ---------- */
function html(){
  const o=W.enabled(LD.state),b=built(),n=Object.keys(b.days).length,no=Object.keys(b.why).length;
  const box=(k,l,hint)=>'<label style="display:flex;gap:10px;align-items:center;margin:8px 0"><input type="checkbox" data-chg="wko" data-k="'+k+'"'+(o[k]?' checked':'')+'><span><b>'+l+'</b><br><span class="muted sm">'+hint+'</span></span></label>';
  let h='<section class="card"><div class="lab">Workouts to watch and Zwift</div><p class="sm" style="margin:0 0 8px">Sends the planned intervals of the next 7 days to intervals.icu, which passes them on to Garmin and Zwift. Off until you switch it on.</p>'
    +box('ride','Rides','As a Zwift workout (VirtualRide). Targets in % FTP or watts.')
    +box('run','Runs','To the watch. Targets in % threshold pace or % threshold heart rate.');
  if(o.ride||o.run){
    h+='<p class="sm">'+n+' workout'+(n===1?'':'s')+' ready for the next 7 days'+(no?', '+no+' not sent (the reason is shown at the session)':'')+'.</p>';
    if(!user())h+='<p class="muted sm">Sign in under “Sync between devices” first; the server reads them from your account.</p>';
    if(srv&&srv.sent_at)h+='<p class="muted sm">Server last checked: '+esc(new Date(srv.sent_at).toLocaleString('de-CH',{dateStyle:'short',timeStyle:'short'}))+'</p>';
    if(lastErr)h+='<p class="sm" style="color:var(--bad)">'+esc(lastErr)+'</p>';
  }
  h+='<details class="os-setup"><summary>Setup and limits</summary><p class="muted sm">Only sessions where Claude sent the steps with a target (field "wk") are sent; the app never takes a target from the description. Easy, Short, On the road and skipped sessions are removed again, a moved one goes to its new day. Your own events in intervals.icu stay untouched.<br>'
    +'Needed once: run <code>supabase/workouts.sql</code> in Supabase; in intervals.icu tick “Upload planned workouts” for Garmin and connect Zwift (both take about the next 7 days); for runs set the threshold pace in intervals.icu, otherwise the watch shows “No target”; FTP the same in intervals.icu and Zwift. Zwift cannot follow heart-rate targets. '
    +'Sending only starts when the repository variable <code>PUSH_WORKOUTS</code> is 1; until then the server only counts (dry run) and sessions stay at “Waiting”.</p></details></section>';
  return h;
}
Object.assign(LD.ACT,{
  wkoAgain:el=>{const d=el.dataset.d;if(!d)return;const st=LD.state;st.days[d]=Object.assign({},st.days[d]||{},{wkAgain:Date.now()});LD.save();LD.toast('Will be sent again with the next server run');LD.render();}
});
if(LD.CHG)LD.CHG.wko=t=>{
  const s=LD.state.settings,o=Object.assign({ride:false,run:false},s.wko||{});
  o[t.dataset.k]=!!t.checked;s.wko=o;LD.save();LD.render();
  upload(true).catch(()=>{});
};

window.LDWko={html:html,slotLine:slotLine,upload:upload,fetchStatus:fetchStatus};
LD.hooks.save.push(schedule);
if(LD.hooks.synced)LD.hooks.synced.push(()=>{synced=true;schedule();fetchStatus().catch(()=>{});});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){schedule();fetchStatus().catch(()=>{});}});
setInterval(()=>{if(document.visibilityState==='visible')fetchStatus().catch(()=>{});},10*60000);
})();
