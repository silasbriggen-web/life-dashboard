/* Cloud sync with Supabase.
   The whole app state is one JSON document per user (table app_state).
   Local storage stays the primary copy, so the app works offline; changes are pushed a few seconds
   after you stop typing and pulled when the app opens or comes back to the foreground.

   How two devices are brought together (nothing is thrown away silently):
   - This device keeps the last cloud copy it saw (the "base"). When both sides changed, every entry
     (a day, a session, a set, a setting) is compared with the base: only what this device really changed
     is taken from here, everything else comes from the cloud. Deleted days and sessions stay deleted.
   - Only if both sides changed the very same value, the newer edit wins (state.mt holds the time of the
     last edit per entry); the other version is kept on this device as an emergency copy.
   - A restored backup is a deliberate replacement (state.imp): other devices take it over as a whole
     instead of merging it with their old data; their own copy becomes the emergency copy.
   - Saving only succeeds if the cloud still has the copy we merged with (compare-and-swap on updated_at);
     otherwise we fetch again and merge first. */
(function(){
'use strict';
const LD=window.LD,C=window.LD_CONFIG||{};
if(!LD)return;
const META=LD.KEY+'.sync',SPARE=LD.KEY+'.conflict',BASE=LD.KEY+'.base';
const configured=!!(C.supabaseUrl&&C.supabaseAnonKey);
let sb=null,user=null,status='off',lastMsg='',pushT=null,busy=false,again=false,authErr='',lastMail='',choice=null,seq=0;

const rd=k=>{try{return JSON.parse(localStorage.getItem(k)||'null');}catch(e){return null;}};
const wr=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true;}catch(e){return false;}};
const del=k=>{try{localStorage.removeItem(k);}catch(e){}};
const clone=o=>o===undefined?undefined:JSON.parse(JSON.stringify(o));
const isObj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const ms=s=>{const t=s?Date.parse(s):NaN;return isNaN(t)?0:t;};
let meta=Object.assign({remoteAt:null,dirty:false,localAt:null,lastOk:null},rd(META)||{});
const saveMeta=()=>wr(META,meta);

/* ---------- emergency copies (newest first, at most 2) ---------- */
function spares(){const s=rd(SPARE);return Array.isArray(s)?s.filter(x=>x&&x.state):(s&&s.state?[s]:[]);}
function keepSpare(obj,why){
  const item={at:new Date().toISOString(),why:why,state:obj};
  const list=[item].concat(spares()).slice(0,2);
  if(wr(SPARE,list))return true;
  if(wr(SPARE,[item]))return true; // storage nearly full: keep at least the newest one
  del(BASE);return wr(SPARE,[item]); // the base is only an optimisation, the copy matters more
}

/* ---------- base: the cloud copy as this device last saw it ---------- */
let base=rd(BASE);
function setBase(s){base=clone(s);if(!wr(BASE,base))del(BASE);} // if it does not fit, it lives in memory only

/* ---------- per-entry edit times (state.mt) ---------- */
const SKIP={mt:1,imp:1,tomb:1};
const idList=a=>Array.isArray(a)&&a.length>0&&a.every(x=>isObj(x)&&x.id!=null);
/* entry keys: "days|2026-12-20", "sessions|s123", "settings|theme", or the top-level key itself */
function entries(s){
  const o={};if(!isObj(s))return o;
  Object.keys(s).forEach(k=>{
    if(SKIP[k])return;const v=s[k];
    if(isObj(v))Object.keys(v).forEach(kk=>{o[k+'|'+kk]=JSON.stringify(v[kk]);});
    else if(idList(v))v.forEach(x=>{o[k+'|'+x.id]=JSON.stringify(x);});
    else o[k]=JSON.stringify(v);
  });
  return o;
}
let seen=entries(LD.state);
function stamp(){
  const s=LD.state;if(!isObj(s))return;
  const now=entries(s),at=new Date().toISOString();let ch=false;
  if(!isObj(s.mt))s.mt={};
  Object.keys(now).forEach(k=>{if(now[k]!==seen[k]){s.mt[k]=at;ch=true;}});
  Object.keys(seen).forEach(k=>{if(!(k in now)){s.mt[k]=at;ch=true;}});
  seen=now;
  if(ch&&LD.saveLocal)LD.saveLocal();
}
function setState(s){LD.setState(s);seen=entries(LD.state);}
/* a restored backup or spare copy replaces everything on purpose */
function markImport(s){
  if(!isObj(s))return s;
  s.imp={id:Date.now().toString(36)+Math.random().toString(36).slice(2,8),at:new Date().toISOString()};
  s.mt={};
  return s;
}
const impOf=s=>(isObj(s)&&isObj(s.imp)&&s.imp.id)||'';

/* ---------- three-way merge ---------- */
function canon(v){
  if(v===undefined)return '~';
  return JSON.stringify(v,function(k,x){if(isObj(x)){const o={};Object.keys(x).sort().forEach(kk=>{o[kk]=x[kk];});return o;}return x;});
}
const same=(a,b)=>canon(a)===canon(b);
/* b = base, r = cloud, l = this device. ctx: {tomb, win(entryKey) → 'l'|'r', lost:{l,r}} */
function merge3(b,r,l,d,ek,ctx){
  if(same(l,r))return l;
  if(same(b,l))return r; // only the cloud changed it
  if(same(b,r))return l; // only this device changed it
  if(isObj(l)&&isObj(r)){
    const bb=isObj(b)?b:{},o={};
    const keys=Object.keys(l);Object.keys(r).forEach(k=>{if(!(k in l))keys.push(k);});
    keys.forEach(k=>{
      if(d===0&&k==='tomb'){o.tomb=Object.assign({},isObj(r.tomb)?r.tomb:{},isObj(l.tomb)?l.tomb:{});return;}
      if(d===0&&k==='mt'){const m=Object.assign({},isObj(r.mt)?r.mt:{});Object.keys(isObj(l.mt)?l.mt:{}).forEach(x=>{if(!m[x]||ms(l.mt[x])>ms(m[x]))m[x]=l.mt[x];});o.mt=m;return;}
      const v=merge3(bb[k],r[k],l[k],d+1,d===0?k:d===1?ek+'|'+k:ek,ctx);
      if(v!==undefined)o[k]=v;
    });
    return o;
  }
  if(Array.isArray(l)&&Array.isArray(r)){
    const idOk=a=>a.every(x=>isObj(x)&&x.id!=null);
    if(idOk(l)&&idOk(r)&&(l.length||r.length)){
      // lists of items with an id (sessions, measurements): item by item
      const map=a=>{const m=new Map();(Array.isArray(a)&&idOk(a)?a:[]).forEach(x=>m.set(String(x.id),x));return m;};
      const bm=map(b),rm=map(r),out=[],done=new Set();
      const one=(id,lx,rx)=>{done.add(id);if(ctx.tomb[id])return;const v=merge3(bm.get(id),rx,lx,d+1,d===1?ek+'|'+id:ek,ctx);if(v!==undefined)out.push(v);};
      l.forEach(x=>one(String(x.id),x,rm.get(String(x.id))));
      r.forEach(x=>{const id=String(x.id);if(!done.has(id))one(id,undefined,x);});
      return out;
    }
    if(l.length===r.length&&(!Array.isArray(b)||b.length===l.length)){
      // same length (e.g. the sets of an exercise): position by position
      return l.map((x,i)=>merge3(Array.isArray(b)?b[i]:undefined,r[i],x,d+1,ek,ctx));
    }
  }
  // both changed the same value: the newer edit wins, the other side is kept as an emergency copy
  const w=ctx.win(ek);ctx.lost[w==='l'?'r':'l']=true;
  return w==='l'?l:r;
}
/* local / remote: states; times: {local, remote} fallback times when an entry has no edit time */
function merge(baseS,remoteS,localS,times){
  const t=times||{};
  const tomb=Object.assign({},(remoteS&&remoteS.tomb)||{},(localS&&localS.tomb)||{});
  const ctx={tomb:tomb,lost:{l:false,r:false},win:ek=>{
    const lt=ms(localS&&localS.mt&&localS.mt[ek])||ms(t.local),rt=ms(remoteS&&remoteS.mt&&remoteS.mt[ek])||ms(t.remote);
    return lt>rt?'l':'r';
  }};
  const m=merge3(baseS,remoteS,localS,0,'',ctx);
  if(isObj(m))m.tomb=tomb;
  return {state:m,lost:ctx.lost};
}
/* What to do when both sides changed. Returns {state, adopt (= cloud copy taken over as is), spares:[[state,why]], msg} */
function resolve(baseS,remote,localS,localAt){
  const R=remote.state,L=localS,bi=impOf(baseS),ri=impOf(R),li=impOf(L);
  const rImp=ri&&ri!==bi,lImp=li&&li!==bi;
  if(rImp&&(!lImp||ms(R.imp.at)>=ms(L.imp.at)))
    return {state:R,adopt:true,spares:[[L,'This device’s data before it took over the backup restored on your other device']],msg:'Backup from your other device loaded'};
  if(lImp)
    return {state:L,spares:[[R,'Cloud copy before the backup restored here replaced it']],msg:'Restored backup sent to your other devices'};
  if(!isObj(baseS)){
    // no base (first sync after an update of the app): the newer copy wins as a whole
    if(ms(localAt)>ms(remote.updated_at))return {state:L,spares:[[R,'Cloud copy from your other device, replaced by the newer data on this device']],msg:'This device had the newer data'};
    return {state:R,adopt:true,spares:[[L,'This device’s data, replaced by the newer copy from your other device']],msg:'Newer data from your other device loaded'};
  }
  const m=merge(baseS,R,L,{local:localAt,remote:remote.updated_at});
  const sp=[];
  if(m.lost.r)sp.push([R,'Cloud copy: where both devices changed the same thing, the newer edit from this device won']);
  sp.push([L,m.lost.l?'Where both devices changed the same thing, the newer edit from your other device won':'Before merging with your other device']);
  return {state:m.state,spares:sp,msg:'Changes from your other device merged'};
}

/* ---------- cloud access ---------- */
function setStatus(s,msg){status=s;lastMsg=msg||'';const el=document.getElementById('syncstat');if(el)el.innerHTML=statusHtml();}
function ago(iso){
  if(!iso)return 'never';
  const s=Math.round((Date.now()-new Date(iso).getTime())/1000);
  if(s<60)return 'just now';if(s<3600)return Math.round(s/60)+' min ago';if(s<86400)return Math.round(s/3600)+' h ago';
  return LD.fmtS(iso.slice(0,10));
}
function statusHtml(){
  const m={ok:['ok','Synced '+ago(meta.lastOk)],busy:['warn','Syncing…'],offline:['warn','Offline · changes are saved here and sync later'],choose:['warn','Waiting for your choice below'],err:['bad','Sync problem: '+LD.esc(lastMsg)],off:['','Not signed in']}[status]||['',''];
  return '<span class="sdot '+m[0]+'"></span>'+m[1];
}
async function fetchRemote(){
  const r=await sb.from('app_state').select('state,updated_at').eq('user_id',user.id).maybeSingle();
  if(r.error)throw r.error;
  return r.data;
}
/* Write only if the cloud still holds the copy from `expect` (null = there is no row yet).
   Returns the new updated_at, or null if another device was faster. */
async function writeRemote(state,expect,plain){
  if(plain){
    // the conditional update matched nothing although the cloud still has `expect` (should not happen): plain save
    const r=await sb.from('app_state').upsert({user_id:user.id,state:state}).select('updated_at').single();
    if(r.error)throw r.error;
    return r.data.updated_at;
  }
  if(expect==null){
    const r=await sb.from('app_state').insert({user_id:user.id,state:state}).select('updated_at').single();
    if(r.error){if(r.error.code==='23505'||/duplicate key/i.test(r.error.message||''))return null;throw r.error;}
    return r.data.updated_at;
  }
  const r=await sb.from('app_state').update({state:state}).eq('user_id',user.id).eq('updated_at',expect).select('updated_at');
  if(r.error)throw r.error;
  return r.data&&r.data.length?r.data[0].updated_at:null;
}
/* send this device's state; false = the cloud changed meanwhile */
let failedAt=null;
async function pushNow(expect){
  const snap=clone(LD.state),mySeq=seq;
  const plain=expect!=null&&failedAt===expect;
  const at=await writeRemote(snap,expect,plain);
  if(at==null){failedAt=expect;return false;}
  failedAt=null;
  setBase(snap);
  meta.remoteAt=at;meta.dirty=seq!==mySeq;meta.lastOk=new Date().toISOString();saveMeta();
  if(meta.dirty)again=true; // edited while the upload ran
  return true;
}
function adopt(r){
  setState(clone(r.state));setBase(r.state);
  meta.dirty=false;meta.remoteAt=r.updated_at;meta.lastOk=new Date().toISOString();saveMeta();
}
/* One sync round: pull if the cloud is newer, push if we have local changes. */
async function syncOnce(){
  if(!sb||!user)return;
  if(busy){again=true;return;}
  if(!navigator.onLine){setStatus('offline');return;}
  busy=true;setStatus('busy');
  try{
    let ok=false;
    for(let i=0;i<5&&!ok;i++){
      const remote=await fetchRemote();
      if(!remote){ok=await pushNow(null);continue;} // first device: this becomes the cloud copy
      if(!meta.remoteAt){
        // First sync on this device. A backup restored here before signing in: ask which data to keep.
        if(meta.dirty&&impOf(LD.state)&&impOf(LD.state)!==impOf(remote.state)){
          choice=remote;setStatus('choose');LD.toast('Choose which data to keep: Settings → Sync');LD.render();return;
        }
        // Otherwise the cloud wins; anything typed here before signing in is kept as a spare copy.
        if(meta.dirty)keepSpare(clone(LD.state),'This device had its own data before you signed in');
        adopt(remote);ok=true;continue;
      }
      if(remote.updated_at!==meta.remoteAt){
        if(!meta.dirty){adopt(remote);ok=true;continue;}
        const res=resolve(base,remote,clone(LD.state),meta.localAt);
        res.spares.forEach(x=>keepSpare(clone(x[0]),x[1]));
        if(res.adopt){adopt(remote);LD.toast(res.msg);ok=true;continue;}
        // from here on the merged state contains the cloud copy: it is the new base
        setBase(remote.state);setState(clone(res.state));meta.remoteAt=remote.updated_at;saveMeta();
        ok=await pushNow(remote.updated_at);
        if(ok)LD.toast(res.msg);
        continue;
      }
      if(meta.dirty){ok=await pushNow(meta.remoteAt);continue;}
      meta.lastOk=new Date().toISOString();saveMeta();ok=true;
    }
    if(!ok)throw new Error('Your other device keeps saving. Try again in a moment.');
    setStatus('ok');
  }catch(e){
    setStatus(navigator.onLine?'err':'offline',(e&&e.message)||String(e));
  }finally{
    busy=false;
    if(again){again=false;setTimeout(syncOnce,300);}
  }
}
function schedulePush(){
  stamp();seq++;
  meta.dirty=true;meta.localAt=new Date().toISOString();saveMeta();
  if(!user)return;
  clearTimeout(pushT);pushT=setTimeout(syncOnce,2500);
}
/* the answer to "which data to keep?" after signing in with a restored backup on this device */
function choose(keep){
  const r=choice;if(!r)return Promise.resolve();
  choice=null;
  if(keep==='local'){
    keepSpare(clone(r.state),'Cloud copy before you chose the backup on this device');
    base=null;del(BASE);meta.remoteAt=r.updated_at;meta.dirty=true;saveMeta();
  }else{
    keepSpare(clone(LD.state),'The backup on this device before you chose the cloud data');
    adopt(r);
  }
  return syncOnce();
}

/* ---------- auth (e-mail + password, once per device; the session then stays) ---------- */
function creds(){
  const m=((document.getElementById('sync-mail')||{}).value||'').trim();
  const p=(document.getElementById('sync-pw')||{}).value||'';
  if(!m){LD.toast('Enter your e-mail');return null;}
  if(!/^\S+@\S+\.\S+$/.test(m)){LD.toast('Enter a valid e-mail, like name@example.com');return null;}
  lastMail=m;
  if(p.length<8){LD.toast('Password: at least 8 characters');return null;}
  return {email:m,password:p};
}
function authMsg(e){
  const m=(e&&e.message)||String(e);
  if(/invalid login credentials/i.test(m))return 'E-mail or password wrong. First time on any device? Tap “Create account”.';
  if(/email not confirmed/i.test(m))return 'E-mail not confirmed: in Supabase turn off “Confirm email” (README step 2), then try again.';
  if(/already registered|already exists/i.test(m))return 'This e-mail already has an account. Tap “Sign in”.';
  if(/failed to fetch|network|load failed/i.test(m))return 'No connection to Supabase. Check your internet, or the Project URL in js/config.js.';
  if(/signups? not allowed|disabled/i.test(m))return 'New accounts are switched off in Supabase. Tap “Sign in” instead.';
  return m;
}

/* ---------- UI (More → Setup) ---------- */
function html(){
  let h='<section class="card"><div class="lab">Sync between devices</div>';
  if(!configured)return h+'<p class="muted">Not set up yet. Enter your Supabase URL and key in <b>js/config.js</b> (see README) to share your data between iPhone and PC.</p></section>';
  if(!sb)return h+'<p class="muted">The sync library could not load. Check your connection and reopen the app.</p></section>';
  if(user){
    h+='<p class="sm" id="syncstat">'+statusHtml()+'</p><p class="muted sm">Signed in as '+LD.esc(user.email||'')+'</p>';
    if(choice){
      const im=(LD.state.imp&&LD.state.imp.at)||'';
      h+='<div class="acc" style="margin-top:10px"><b>Which data should all devices use?</b><p class="muted sm">On this device you restored a backup'+(im?' on '+LD.esc(LD.fmtS(im.slice(0,10))):'')+' before signing in. The cloud has other data. The one you do not choose is kept here as a spare copy.</p><div class="btns"><button class="btn" data-a="syncKeepLocal">Keep this device’s backup</button><button class="btn ghost" data-a="syncKeepCloud">Use the cloud data</button></div></div>';
    }else h+='<div class="btns"><button class="btn" data-a="syncNow">Sync now</button><button class="btn ghost" data-a="syncOut">Sign out</button></div>';
    spares().forEach((sp,i)=>{
      h+='<div class="acc" style="margin-top:10px"><b>Spare copy from '+LD.esc(LD.fmtS(String(sp.at||'').slice(0,10)))+'</b><p class="muted sm">'+LD.esc(sp.why||'')+'. Restore it only if something is missing.</p><div class="btns"><button class="btn ghost" data-a="spareUse" data-i="'+i+'">Restore spare copy</button><button class="btn ghost" data-a="spareDrop" data-i="'+i+'">Delete spare copy</button></div></div>';
    });
    return h+'</section>';
  }
  return h+'<p class="muted">Sign in to keep iPhone and PC in step. You only do this once per device. The very first time, tap <b>Create account</b>; on every other device, <b>Sign in</b>.</p>'
    +'<input class="in" id="sync-mail" type="email" inputmode="email" autocomplete="username" autocapitalize="off" placeholder="E-mail" value="'+LD.esc(lastMail)+'">'
    +'<input class="in" id="sync-pw" type="password" autocomplete="current-password" placeholder="Password (min. 8 characters)" style="margin-top:8px">'
    +(authErr?'<p class="sm" style="color:var(--bad);margin-top:8px">'+LD.esc(authErr)+'</p>':'')
    +'<div class="btns"><button class="btn" data-a="syncIn">Sign in</button><button class="btn ghost" data-a="syncUp">Create account</button></div></section>';
}
async function doAuth(kind){
  const c=creds();if(!c)return;
  authErr='';
  try{
    const r=kind==='up'?await sb.auth.signUp(c):await sb.auth.signInWithPassword(c);
    if(r.error)throw r.error;
    if(kind==='up'&&!r.data.session){authErr='Account created, but Supabase wants an e-mail confirmation. Turn off “Confirm email” (README step 2) or click the link in the e-mail, then tap Sign in.';LD.render();}
  }catch(e){authErr=authMsg(e);LD.render();}
}
const spareIdx=t=>{const i=+((t&&t.dataset&&t.dataset.i)||0);return isNaN(i)?0:i;};
function spareUse(t){
  const list=spares(),i=spareIdx(t),sp=list[i];if(!sp)return;
  const cur=clone(LD.state);
  list.splice(i,1);wr(SPARE,list);
  keepSpare(cur,'This was on screen before you restored the spare copy');
  setState(clone(sp.state));markImport(LD.state);LD.save();LD.toast('Spare copy restored');
}
function spareDrop(t){const list=spares();list.splice(spareIdx(t),1);if(list.length)wr(SPARE,list);else del(SPARE);LD.render();}
Object.assign(LD.ACT,{
  syncIn:()=>doAuth('in'),
  syncUp:()=>doAuth('up'),
  syncNow:()=>{syncOnce().then(()=>{if(window.LDGarmin)return window.LDGarmin.refresh();});},
  syncOut:async()=>{await sb.auth.signOut();},
  syncKeepLocal:()=>{choose('local').then(()=>LD.render());},
  syncKeepCloud:()=>{choose('cloud').then(()=>LD.render());},
  spareUse:spareUse,
  spareDrop:spareDrop
});

/* ---------- wiring ---------- */
// An existing device updated to this version: if nothing is waiting to be sent, its data is the last cloud copy.
if(!base&&meta.remoteAt&&!meta.dirty)setBase(LD.state);
window.LDSync={
  active:()=>!!user&&status!=='err',
  html:html,
  client:()=>sb,
  user:()=>user,
  syncOnce:syncOnce,
  choose:choose,
  markImport:markImport,
  merge:merge,
  resolve:resolve,
  spares:spares
};
LD.hooks.save.push(schedulePush);

if(configured&&window.supabase&&window.supabase.createClient){
  sb=window.supabase.createClient(C.supabaseUrl,C.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  sb.auth.onAuthStateChange((ev,session)=>{
    const was=user&&user.id;
    user=session?session.user:null;
    if(!user){setStatus('off');choice=null;if(was){meta.remoteAt=null;saveMeta();base=null;del(BASE);}LD.render();return;}
    authErr='';
    if(was!==user.id){
      if(ev==='SIGNED_IN'&&!was)LD.toast('Signed in');
      // Run outside the auth callback (Supabase recommends not awaiting inside it).
      setTimeout(()=>{syncOnce().then(()=>{if(window.LDGarmin)window.LDGarmin.refresh();LD.render();});},0);
    }
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible')syncOnce().then(()=>{if(window.LDGarmin)window.LDGarmin.refresh();});
    else if(meta.dirty&&user){clearTimeout(pushT);syncOnce();}
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&e.target&&(e.target.id==='sync-pw'||e.target.id==='sync-mail')){e.preventDefault();doAuth('in');}
  });
  window.addEventListener('online',()=>syncOnce());
  window.addEventListener('offline',()=>setStatus('offline'));
}
LD.render();
})();
