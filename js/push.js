/* Push reminders (Settings → Reminders).
   Chain: tap on "Turn on" → browser push subscription (table push_subs) → this file keeps your reminder settings and
   the next days of the plan up to date in the table push_prefs → pg_cron calls the Edge Function push-reminders every
   5 minutes → it works out what is due (morning traffic light, evening preview, Sunday planning) and sends it with
   Web Push (VAPID). The rules live in supabase/functions/push-reminders/logic.js, not here. */
(function(){
'use strict';
const LD=window.LD,C=window.LD_CONFIG||{};
if(!LD)return;
const LOCAL=LD.KEY+'.push';
let local=(()=>{try{return JSON.parse(localStorage.getItem(LOCAL)||'null')||{};}catch(e){return{};}})();
const saveLocal=()=>{try{localStorage.setItem(LOCAL,JSON.stringify(local));}catch(e){}};
const supported=('serviceWorker' in navigator)&&('PushManager' in window)&&('Notification' in window);
const isIOS=/iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone=!!(navigator.standalone||(window.matchMedia&&matchMedia('(display-mode: standalone)').matches));
const DEFAULTS={morning:{on:true,from:'05:00',to:'11:00'},evening:{on:true,at:'20:00'},week:{on:false,at:'18:00'}};
const HM=/^([01]\d|2[0-3]):[0-5]\d$/;
let syncT=null,lastErr='';

const sync=()=>window.LDSync;
const user=()=>sync()&&sync().user();
const client=()=>sync()&&sync().client();
function b64ToU8(b){const p='='.repeat((4-b.length%4)%4),s=atob((b+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(s,c=>c.charCodeAt(0));}
function device(){const u=navigator.userAgent;return /iPhone/.test(u)?'iPhone':/iPad/.test(u)?'iPad':/Windows/.test(u)?'Windows':/Android/.test(u)?'Android':/Mac/.test(u)?'Mac':'Browser';}
async function getReg(){
  const r=await navigator.serviceWorker.getRegistration();
  if(!r)throw new Error('Offline mode is not active yet. Close and reopen the app once, then try again.');
  return navigator.serviceWorker.ready;
}

/* ---------- settings (state.settings.push, synced like everything else) ---------- */
function prefs(){
  const s=LD.state.settings,o=s.push||{};
  const m=Object.assign({},DEFAULTS.morning,o.morning),e=Object.assign({},DEFAULTS.evening,o.evening),w=Object.assign({},DEFAULTS.week,o.week);
  /* Lights out (report 09): the evening message uses lead / need / def from settings.sleep (Today → Sleep);
     at stays for the push function running today (its fixed evening preview) */
  const sp=LD.sleepPrefs?LD.sleepPrefs():null;
  if(sp){e.lead=sp.lead;e.need=sp.need;e.def=sp.def;}
  return {morning:m,evening:e,week:w,tz:'Europe/Zurich'};
}
function setPref(k,v){
  const p=prefs(),a=k.split('.'),g=p[a[0]];
  if(!g||!(a[1] in g)||/^(lead|need|def)$/.test(a[1]))return;
  if(a[1]==='on')g.on=!!v;
  else{
    /* not saved: draw again, so the field shows the stored time and not the refused one (50 agents #42) */
    if(!HM.test(v)){LD.toast('Not saved: use a time like 07:30');LD.render();return;}
    g[a[1]]=v;
    if(a[0]==='morning'&&p.morning.from>=p.morning.to){LD.toast('Not saved: the latest time must be after the earliest');LD.render();return;}
  }
  LD.state.settings.push={morning:p.morning,evening:{on:p.evening.on,at:p.evening.at},week:p.week}; /* sleep values live in settings.sleep */
  LD.save();LD.render();
  upload(true).catch(()=>{});
}

/* ---------- upload: settings + the next days of the plan ---------- */
/* 14 days, so the server still knows the plan when the app has not been opened for a while.
   sick: today's morning check-in says ill or pain, so the server sends "rest" instead of a green light. */
function planDays(){
  const out=[],t=LD.T(),ci=LD.state.checkins||{};
  for(let i=0;i<14;i++){
    /* sick: ill, or pain in the check-in (pain is no illness in the app, but the push function running today would
       otherwise say «train as planned»; the new one stays quiet on sick either way) */
    const d=LD.add(t,i),sick=!!(ci[d]&&(ci[d].sick||ci[d].pain));
    /* the whole day (Spec 1): both sessions, skipped ones left out, Easy/Short in the title; same format for the server */
    const OS=window.LDOS,P=window.LDPlan,items=OS&&OS.dayItems&&P&&P.pushLine?OS.dayItems(d):null;
    const p=items?(items.length?P.pushLine(items):null):LD.planFor(d);
    if(p||sick){
      const o=p?{d:d,t:String(p.t||'').slice(0,80),desc:String(items?p.desc:p.d||'').slice(0,160),k:p.k||'c'}:{d:d,t:'',desc:'',k:'r'};
      if(sick)o.sick=true;
      /* the start of the day (new fields, an older server ignores them): at = first session with a time, am = a morning
         session without one. The morning message stays quiet once the session has started; Lights out counts back from it */
      if(o.k!=='r'&&OS&&OS.dayStart){const st=OS.dayStart(d);if(st.at)o.at=st.at;if(st.am)o.am=true;}
      out.push(o);
    }
  }
  return out;
}
/* every signed-in device sends the plan for the reminders (not only the one with a push subscription):
   a plan change or "ill" entered on the laptop must reach the morning and evening messages on the phone.
   Only after this device has synced in this session: a device opened with an old plan must not overwrite the
   server's newer one before the cloud copy has arrived (Agent 25/26). */
let synced=false;
async function upload(force){
  const sb=client(),u=user();
  if(!sb||!u||!navigator.onLine||!synced)return;
  const body={prefs:prefs(),days:planDays()},js=JSON.stringify(body);
  if(!force&&js===local.last)return;
  const r=await sb.from('push_prefs').upsert({user_id:u.id,prefs:body.prefs,days:body.days});
  if(r.error){lastErr=r.error.message;return;}
  lastErr='';local.last=js;saveLocal();
}
const schedule=()=>{clearTimeout(syncT);syncT=setTimeout(()=>{upload(false).catch(()=>{});},4000);};

/* ---------- turn on / off ---------- */
async function enable(){
  // must be the first thing in the tap handler: iPhone only asks for permission on a direct tap
  const perm=await Notification.requestPermission();
  if(perm!=='granted')throw new Error(perm==='denied'?'Notifications are blocked for this app in the system settings.':'Notifications were not allowed.');
  const sb=client(),u=user();
  if(!sb||!u)throw new Error('Sign in under “Sync between devices” first.');
  const r=await getReg();
  let sub=await r.pushManager.getSubscription();
  if(!sub)sub=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64ToU8(C.vapidPublicKey)});
  const j=sub.toJSON();
  const res=await sb.from('push_subs').upsert({endpoint:j.endpoint,user_id:u.id,sub:j,device:device()});
  if(res.error)throw res.error;
  local.endpoint=j.endpoint;saveLocal();
  if(!LD.state.settings.push){LD.state.settings.push={morning:prefs().morning,evening:prefs().evening,week:prefs().week};LD.save();}
  await upload(true);
  if(lastErr)throw new Error(lastErr);
}
async function disable(){
  try{
    const r=await navigator.serviceWorker.getRegistration();
    const sub=r&&await r.pushManager.getSubscription();
    if(sub)await sub.unsubscribe();
  }catch(e){}
  const sb=client();
  if(sb&&local.endpoint)await sb.from('push_subs').delete().eq('endpoint',local.endpoint);
  local.endpoint=null;saveLocal();
}
async function sendTest(){
  const sb=client();
  const r=await sb.functions.invoke('push-reminders',{body:{test:true}});
  if(r.error){
    let m=r.error.message||String(r.error);
    try{const b=await r.error.context.json();if(b&&b.error)m=b.error;}catch(e){}
    throw new Error(m);
  }
  const d=r.data||{};
  if(!d.devices)throw new Error('No device is registered. Turn reminders on first.');
  return d;
}

/* ---------- UI (Settings → Reminders) ---------- */
function row(label,hint,k,extra){
  const p=prefs(),g=p[k];
  return '<div class="trow" style="display:block;margin:12px 0"><label style="display:flex;gap:10px;align-items:center"><input type="checkbox" data-chg="pushPref" data-k="'+k+'.on"'+(g.on?' checked':'')+'><b>'+label+'</b></label><p class="muted sm" style="margin:4px 0 6px 28px">'+hint+'</p>'+(g.on?'<div style="margin-left:28px">'+extra+'</div>':'')+'</div>';
}
const tin=(k,f,l)=>'<label class="sm" style="margin-right:12px">'+l+' <input class="in" type="time" step="300" data-chg="pushPref" data-k="'+k+'.'+f+'" value="'+prefs()[k][f]+'" style="width:auto;display:inline-block"></label>';
function html(){
  let h='<section class="card"><div class="lab">Reminders</div><p class="sm" style="margin:0 0 8px">A morning traffic light, an evening preview of tomorrow and a Sunday nudge, also when the app is closed.</p>';
  const stat=(on,t)=>'<p class="sm"><span class="sdot'+(on?' ok':'')+'"></span>'+t+'</p>';
  const msg=t=>h+stat(false,'Off')+'<p class="muted sm">'+t+'</p></section>';
  if(!C.vapidPublicKey)return h+stat(false,'Off · not available yet')+'<p class="muted sm">Reminders need a one-time setup on the server. Until then the app works as usual, just without notifications.</p>'
    +'<details class="os-setup"><summary>Setup</summary><p class="muted sm">On the PC: run <code>LifeDashboard-setup/5-push-einrichten.ps1</code> (README, section “Push”), then reload the app and tap “Turn on reminders”.</p></details></section>';
  if(isIOS&&!standalone)return msg('On the iPhone, reminders only work in the app opened from the <b>home-screen icon</b>, not in a Safari tab.');
  if(!supported)return msg('This browser cannot receive notifications. Use Safari on the iPhone (home-screen app) or Edge/Chrome on the PC.');
  if(!user())return msg('Sign in under “Sync between devices” above first; reminders use the same account.');
  if(Notification.permission==='denied')return msg('Notifications are blocked. '+(isIOS?'iPhone Settings → Notifications → Life → Allow Notifications.':'Click the lock icon next to the address (or the app’s ⋯ menu → App settings) and allow notifications.'));
  if(local.endpoint&&Notification.permission==='granted'){
    h+=stat(true,'On for this device ('+LD.esc(device())+'). Times are Europe/Zurich and apply to all your devices.');
    /* silence means go (report 18): the server sends this only once the new push function is published (README) */
    /* remove this line once the new push function is published */
    h+='<p class="muted sm">Until the next server update the messages still follow the old rules: one every morning and a preview every evening.</p>';
    h+=row('Morning: only when today should change','Silent on a normal day. A message when your week is low or night and week both are, e.g. “Shorten Upper A today”, and when last night’s watch data is still missing in the last hour.','morning',tin('morning','from','not before')+tin('morning','to','not after'));
    h+=row('Lights out','The evening before an early session, an hour before lights out: “Lights out 20:55 · Upper A at 06:00”. Nothing without an early start. Counted from your first session, the time you get up before it and the sleep you need.','evening','<button class="os-link" data-a="osD" data-t="sleep">Change it under Today → Sleep</button>');
    h+=row('Sunday: plan your week','A nudge to look at the coming week.','week',tin('week','at','at'));
    if(lastErr)h+='<p class="sm" style="color:var(--bad)">'+LD.esc(lastErr)+'</p>';
    return h+'<div class="btns"><button class="btn ghost" data-a="pushTest">Send test notification</button><button class="btn ghost" data-a="pushOff">Turn off here</button></div></section>';
  }
  return h+stat(false,'Off on this device')+'<p class="muted sm">Turn it on separately on each device. After that you can send yourself a test.</p><div class="btns"><button class="btn" data-a="pushOn">Turn on reminders</button></div></section>';
}
Object.assign(LD.ACT,{
  pushOn:async()=>{
    try{await enable();LD.toast('Reminders on');}catch(e){LD.toast((e&&e.message)||String(e));}
    LD.render();
  },
  pushOff:async()=>{await disable();LD.toast('Reminders off on this device');LD.render();},
  pushTest:async()=>{
    LD.toast('Sending…');
    try{const d=await sendTest();LD.toast('Test sent to '+d.devices+' device'+(d.devices>1?'s':'')+(d.failed?' ('+d.failed+' failed)':''));}
    catch(e){LD.toast((e&&e.message)||String(e));}
  }
});
if(LD.CHG)LD.CHG.pushPref=t=>setPref(t.dataset.k,t.type==='checkbox'?t.checked:t.value);

/* ---------- a tap on a notification opens Today ---------- */
function goToday(){if(LD.ui.tab==='today'&&!LD.ui.osD)return;LD.ui.tab='today';LD.ui.osD=null;LD.render();window.scrollTo(0,0);}
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&e.data.go==='today')goToday();});
if(/[?&]tab=today\b/.test(location.search))setTimeout(goToday,0);

/* ---------- wiring ---------- */
window.LDPush={html:html,upload:upload,prefs:prefs,planDays:planDays,disable:disable};
LD.hooks.save.push(schedule);
if(LD.hooks.synced)LD.hooks.synced.push(()=>{synced=true;schedule();}); // data taken over from the cloud changes the plan too
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')schedule();});
setInterval(()=>{if(document.visibilityState==='visible')upload(false).catch(()=>{});},10*60000);
// once the sign-in is restored after start: refresh the data and check this device's subscription
(function waitForUser(n){
  if(user()){
    // the first upload comes after the first sync (hooks.synced), never before it
    if(local.endpoint&&supported)navigator.serviceWorker.getRegistration().then(r=>r&&r.pushManager.getSubscription()).then(s=>{
      if(s===null){local.endpoint=null;saveLocal();LD.render();} // subscription expired or permission removed
      else if(s&&s.endpoint&&s.endpoint!==local.endpoint){ // the browser renewed the subscription: register the new address
        const sb=client(),u=user(),j=s.toJSON();
        if(sb&&u)sb.from('push_subs').upsert({endpoint:j.endpoint,user_id:u.id,sub:j,device:device()}).then(r=>{if(!r.error){local.endpoint=j.endpoint;saveLocal();}});
      }
    }).catch(()=>{});
    return;
  }
  if(n<40)setTimeout(()=>waitForUser(n+1),500);
})(0);
LD.render();
})();
