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
     otherwise we fetch again and merge first.
   Safety rails against data loss (Audit 3, 23 Dec 2026):
   - Two windows on one device share localStorage: meta and base are re-read before every step, and app.js
     merges with what the other window saved instead of overwriting it (mergeWindows).
   - A missing or unreadable local state never counts as "changes from this device": the cloud wins.
   - Signing out (or an expired session) keeps the base; only another account starts from scratch.
   - Without a base nothing is replaced as a whole: both sides are merged and nothing is deleted.
   - If a spare copy cannot be stored, the sync stops instead of replacing anything.
   - A save that would shrink the cloud copy a lot (e.g. 40 entries → 0) waits for your answer. */
(function(){
'use strict';
const LD=window.LD,C=window.LD_CONFIG||{};
if(!LD)return;
const META=LD.KEY+'.sync',SPARE=LD.KEY+'.conflict',BASE=LD.KEY+'.base';
const configured=!!(C.supabaseUrl&&C.supabaseAnonKey);
let sb=null,user=null,status='off',lastMsg='',pushT=null,busy=false,again=false,authErr='',lastMail='',choice=null,shrink=null,seq=0,authKnown=false,retryN=0,retryT=null,pendDirty=false;

const rd=k=>{try{return JSON.parse(localStorage.getItem(k)||'null');}catch(e){return null;}};
const wr=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true;}catch(e){return false;}};
const del=k=>{try{localStorage.removeItem(k);}catch(e){}};
const clone=o=>o===undefined?undefined:JSON.parse(JSON.stringify(o));
const isObj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const ms=s=>{const t=s?Date.parse(s):NaN;return isNaN(t)?0:t;};
/* meta: remoteAt = updated_at of the cloud copy this device last saw; baseAt = the one the base belongs to;
   uid = the account it came from; dirty = this device has changes the cloud does not have yet */
const META0={remoteAt:null,dirty:false,localAt:null,lastOk:null};
let meta=Object.assign({},META0,rd(META)||{});
const saveMeta=()=>wr(META,meta);
const FULL='Storage on this device is full, so no spare copy could be kept. Nothing was replaced. Export a backup (Settings → Backup), then free some space.';

/* ---------- emergency copies (newest first) ----------
   kind 'conflict': a merge where something of one side is not in the result (a real loss);
   kind 'safe': a copy before a deliberate replacement (restore, reset, sign-in, another account).
   At most 2 of each kind, so routine safety copies never push out the copy of a real conflict. */
function spares(){const s=rd(SPARE);return Array.isArray(s)?s.filter(x=>x&&x.state):(s&&s.state?[s]:[]);}
function keepSpare(obj,why,kind){
  const item={at:new Date().toISOString(),why:why,kind:kind==='conflict'?'conflict':'safe',state:obj};
  const all=[item].concat(spares()),isC=x=>x.kind==='conflict';
  const keep=new Set(all.filter(isC).slice(0,2).concat(all.filter(x=>!isC(x)).slice(0,2)));
  if(wr(SPARE,all.filter(x=>keep.has(x))))return true;
  // storage nearly full: the new copy plus the newest conflict copy, else at least the new one
  const c=all.find(x=>x!==item&&isC(x));
  if(c&&wr(SPARE,[item,c]))return true;
  if(wr(SPARE,[item]))return true;
  del(BASE);return wr(SPARE,[item]); // the base is only an optimisation, the copy matters more (it stays in memory)
}

/* ---------- base: the cloud copy as this device last saw it ---------- */
let base=rd(BASE);
if(base&&meta.baseAt!=null&&meta.baseAt!==meta.remoteAt)base=null; // left over from another cloud copy
function setBase(s,at){base=clone(s);meta.baseAt=at||null;if(!wr(BASE,base))del(BASE);} // if it does not fit, it lives in memory only
/* another window of this app may have synced meanwhile: take its meta and base (they are shared via localStorage) */
function refresh(){
  const m=rd(META);if(m)meta=Object.assign({},META0,m);
  const b=rd(BASE);if(b)base=b;
  if(base&&meta.baseAt!=null&&meta.baseAt!==meta.remoteAt)base=null;
}
/* A missing or unreadable local state (app.js: LD.loaded) must never look like "everything deleted here":
   forget the old cloud position, so the next sync takes the cloud copy (anything typed meanwhile becomes a spare copy). */
if(LD.loaded&&LD.loaded!=='ok'&&(meta.remoteAt||meta.dirty||base)){
  meta=Object.assign({},META0,{uid:meta.uid});saveMeta();base=null;del(BASE);
}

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
let seen=entries(LD.state),seenImp=impOf0(LD.state);
function impOf0(s){return (isObj(s)&&isObj(s.imp)&&s.imp.id)||'';}
/* stamps the entries that changed since the last look; true if anything changed (also a new import mark) */
function stampOnly(){
  const s=LD.state;if(!isObj(s))return false;
  const now=entries(s),d=new Date(),at=d.toISOString();let ch=false;
  if(!isObj(s.mt))s.mt={};
  Object.keys(now).forEach(k=>{if(now[k]!==seen[k]){s.mt[k]=at;ch=true;}});
  Object.keys(seen).forEach(k=>{if(!(k in now)){s.mt[k]=at;ch=true;}});
  // edit times older than 120 days decide no conflict any more: drop them so state.mt does not grow forever
  const old=new Date(d.getTime()-120*864e5).toISOString();
  Object.keys(s.mt).forEach(k=>{if(String(s.mt[k])<old)delete s.mt[k];});
  seen=now;
  const im=impOf0(s);if(im!==seenImp){seenImp=im;ch=true;}
  return ch;
}
function stamp(){const ch=stampOnly();if(ch&&LD.saveLocal)LD.saveLocal();return ch;}
function resee(){seen=entries(LD.state);seenImp=impOf0(LD.state);}
/* taking a state over (cloud copy, merge result): its differences are not edits of this window */
let adopting=false;
function setState(s){adopting=true;try{LD.setState(s);}finally{adopting=false;}resee();}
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
const noMt=s=>{if(!isObj(s))return s;const o=Object.assign({},s);delete o.mt;return o;};
/* the field that identifies the items of a list: 'id', else 'date' (test results), else 'from' (plan phases);
   date/from only if every item of all three versions has it and it is unique within each version */
function listKey(l,r,b){
  if(!l.length&&!r.length)return null;
  if([l,r].every(a=>a.every(x=>isObj(x)&&x.id!=null)))return 'id'; // as before: the base may be anything
  const all=[l,r,Array.isArray(b)?b:[]];
  return ['date','from'].find(f=>all.every(a=>{const s=new Set();return a.every(x=>{if(!isObj(x)||x[f]==null||s.has(String(x[f])))return false;s.add(String(x[f]));return true;});}))||null;
}
/* a value merged as one piece: the side that changed it, or the newer edit when both did */
function whole(b,r,l,ek,ctx){
  if(same(l,r))return l;
  if(same(b,l))return r;
  if(same(b,r))return l;
  const w=ctx.win(ek);ctx.lost[w==='l'?'r':'l']=true;
  return w==='l'?l:r;
}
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
      if(d===0&&k==='planUndo'){if(l.planUndo!==undefined)o.planUndo=l.planUndo;return;} // the undo snapshot belongs to the device that made the change
      // a session's workout steps (wk, Spec 3) are one whole: changed on both devices, the newer plan entry wins as a
      // whole, never a mix of steps from both
      if(d===3&&k==='wk'&&ek==='plan|sessions'){const v=whole(bb[k],r[k],l[k],ek,ctx);if(v!==undefined)o[k]=v;return;}
      const v=merge3(bb[k],r[k],l[k],d+1,d===0?k:d===1?ek+'|'+k:ek,ctx);
      if(v!==undefined)o[k]=v;
    });
    return o;
  }
  if(Array.isArray(l)&&Array.isArray(r)){
    const kf=listKey(l,r,b);
    if(kf){
      // lists of items with a key: sessions and measurements by id, test results by date, plan phases by start day
      const map=a=>{const m=new Map();(Array.isArray(a)?a:[]).forEach(x=>{if(isObj(x)&&x[kf]!=null)m.set(String(x[kf]),x);});return m;};
      const bm=map(b),rm=map(r),out=[],done=new Set();
      // a tombstone removes the item, unless the item was edited after the deletion on a side that still has it
      // (fixed ids: the same id can be a new workout on the other device)
      const one=(id,lx,rx)=>{done.add(id);if(kf==='id'&&ctx.tomb[id]&&!(d===1&&ctx.alive(ek+'|'+id,lx,rx,ctx.tomb[id])))return;const v=merge3(bm.get(id),rx,lx,d+1,d===1?ek+'|'+id:ek,ctx);if(v!==undefined)out.push(v);};
      l.forEach(x=>one(String(x[kf]),x,rm.get(String(x[kf]))));
      r.forEach(x=>{const id=String(x[kf]);if(!done.has(id))one(id,undefined,x);});
      if(kf!=='id')out.sort((x,y)=>String(x[kf])<String(y[kf])?-1:String(x[kf])>String(y[kf])?1:0);
      return out;
    }
    if(l.length===r.length&&(!Array.isArray(b)||b.length===l.length)){
      // same length (e.g. the sets of an exercise): position by position
      return l.map((x,i)=>merge3(Array.isArray(b)?b[i]:undefined,r[i],x,d+1,ek,ctx));
    }
    if(/^sessions\|/.test(ek)){
      // the sets of an exercise logged on two devices (set 1 here, set 2 there): position by position, an empty
      // place (null) is no value; the list keeps the longer length
      const bb=Array.isArray(b)?b:[],n=Math.max(l.length,r.length,bb.length),u=x=>x==null?undefined:x,out=[];
      for(let i=0;i<n;i++){const v=merge3(u(bb[i]),u(r[i]),u(l[i]),d+1,ek,ctx);out.push(v===undefined?null:v);}
      while(out.length&&out[out.length-1]===null&&out.length>Math.min(l.length,r.length))out.pop();
      return out;
    }
  }
  // both changed the same value: the newer edit wins, the other side is kept as an emergency copy
  const w=ctx.win(ek);ctx.lost[w==='l'?'r':'l']=true;
  return w==='l'?l:r;
}
/* local / remote: states; times: {local, remote} fallback times when an entry has no edit time */
function merge(baseS,remoteS,localS,times){
  const t=times||{};
  // tombstones of both sides; the same id on both: the later deletion
  const tomb=Object.assign({},(remoteS&&remoteS.tomb)||{});
  Object.keys((localS&&localS.tomb)||{}).forEach(k=>{const v=localS.tomb[k];if(!tomb[k]||ms(v)>ms(tomb[k]))tomb[k]=v;});
  const mtOf=(s,k)=>ms(s&&s.mt&&s.mt[k]);
  const ctx={tomb:tomb,lost:{l:false,r:false},
    // old tombstones hold only the day: they count as the end of that day (as strict as before)
    alive:(k,lx,rx,at)=>Math.max(lx!==undefined?mtOf(localS,k):0,rx!==undefined?mtOf(remoteS,k):0)>(/^\d{4}-\d{2}-\d{2}$/.test(String(at))?ms(at+'T23:59:59Z'):ms(at)),
    win:ek=>{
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
  // No base (e.g. it did not fit into storage): nothing is replaced as a whole. Both sides are merged as if
  // everything were new, so nothing is deleted; where both have a different value, the newer edit wins.
  const nb=!isObj(baseS);
  const m=merge(nb?undefined:baseS,R,L,{local:localAt,remote:remote.updated_at});
  const sp=[];
  if(m.lost.r)sp.push([R,'Cloud copy: where both devices changed the same thing, the newer edit from this device won','conflict']);
  // a spare copy of this device only if something of it is not in the result (keeps the slots for real losses)
  if(m.lost.l||missing(L,m.state))sp.push([L,m.lost.l?'Where both devices changed the same thing, the newer edit from your other device won':'Before merging with your other device','conflict']);
  else if(nb)sp.push([L,'Before merging with your other device']); // no base: nothing is lost, a routine safety copy
  return {state:m.state,spares:sp,msg:'Changes from your other device merged'};
}
/* true if an entry of a is not in b at all (a day, a session, a setting ...) */
function missing(a,b){const x=entries(a),y=entries(b);return Object.keys(x).some(k=>!(k in y));}

/* ---------- cloud access ---------- */
function setStatus(s,msg){
  const was=status;status=s;lastMsg=msg||'';const el=document.getElementById('syncstat');if(el)el.innerHTML=statusHtml();
  // a problem (or its end) shows on Today too, not only in Settings; an open sheet or a field being typed in is not disturbed
  const shown=x=>x==='err'||x==='choose';
  if(shown(was)!==shown(s)&&LD.ui&&LD.ui.tab==='today'&&!LD.ui.osSheet&&LD.safeRender)LD.safeRender();
}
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
/* how much a state holds: days, weights, sessions, test results (for the shrink check) */
function size(s){
  if(!isObj(s))return 0;
  const n=o=>isObj(o)?Object.keys(o).length:0;
  let b=0;if(isObj(s.bench))Object.keys(s.bench).forEach(k=>{if(Array.isArray(s.bench[k]))b+=s.bench[k].length;});
  return n(s.days)+n(s.weights)+(Array.isArray(s.sessions)?s.sessions.length:0)+b;
}
/* a save that would drop most of the cloud copy (unless it is a deliberate reset/restore, which has its own mark) */
function shrinks(snap,than){
  if(!isObj(than)||impOf(snap)!==impOf(than))return null;
  const a=size(than),b=size(snap);
  return a>=5&&b<a/2?{from:a,to:b}:null;
}
async function pushNow(expect,cmp){
  const snap=clone(LD.state),mySeq=seq;
  const sh=shrinks(snap,cmp!==undefined?cmp:base);
  if(sh&&!(shrink&&shrink.ok)){shrink=Object.assign(sh,{expect:expect});throw {ask:true};}
  shrink=null;
  const plain=expect!=null&&failedAt===expect;
  const at=await writeRemote(snap,expect,plain);
  if(at==null){failedAt=expect;return false;}
  failedAt=null;
  // while the upload ran, this window or another one may have saved: then the state still has unsent changes
  if(LD.catchUp)LD.catchUp();
  refresh();
  meta.remoteAt=at;setBase(snap,at);
  meta.dirty=seq!==mySeq||canon(noMt(LD.state))!==canon(noMt(snap));meta.lastOk=new Date().toISOString();meta.uid=user.id;saveMeta();
  if(meta.dirty)again=true; // edited while the upload ran
  return true;
}
function adopt(r){
  setState(clone(r.state));meta.remoteAt=r.updated_at;setBase(r.state,r.updated_at);
  // still dirty if the result is not the cloud copy (another window's unsent changes were merged in while saving)
  meta.dirty=canon(noMt(LD.state))!==canon(noMt(r.state));if(meta.dirty)again=true;
  meta.lastOk=new Date().toISOString();meta.uid=user.id;saveMeta();
}
const spare=(s,why,kind)=>{if(!keepSpare(clone(s),why,kind))throw new Error(FULL);};
/* One sync round: pull if the cloud is newer, push if we have local changes. */
async function syncOnce(){
  if(!sb||!user)return;
  if(busy){again=true;return;}
  if(!navigator.onLine){setStatus('offline');return;}
  if(choice||(shrink&&!shrink.ok)){setStatus('choose');return;} // waiting for an answer in Settings → Sync
  busy=true;setStatus('busy');
  try{
    let ok=false;
    for(let i=0;i<5&&!ok;i++){
      const remote=await fetchRemote();
      if(LD.flush)LD.flush(); // typing of the last moment counts as a change of this device before anything is decided
      if(LD.catchUp)LD.catchUp(); // another window may have saved (its storage event may not have arrived)
      refresh(); // ... or synced while we waited
      if(!remote){ok=await pushNow(null,null);continue;} // first device: this becomes the cloud copy
      if(!meta.remoteAt){
        // First sync on this device. A backup restored here before signing in: ask which data to keep.
        if(meta.dirty&&impOf(LD.state)&&impOf(LD.state)!==impOf(remote.state)){
          choice=remote;setStatus('choose');LD.toast('Choose which data to keep: Settings → Sync');LD.render();return;
        }
        // Otherwise the cloud wins; anything typed here before signing in is kept as a spare copy.
        if(meta.dirty)spare(LD.state,'This device had its own data before you signed in');
        adopt(remote);ok=true;continue;
      }
      if(remote.updated_at!==meta.remoteAt){
        const ri=impOf(remote.state);
        if(!meta.dirty){
          // a backup restored (or a reset) on another device replaces everything here: keep this device's copy first
          if(ri&&ri!==impOf(LD.state))spare(LD.state,'This device’s data before it took over the backup restored on your other device');
          adopt(remote);ok=true;continue;
        }
        const res=resolve(base,remote,clone(LD.state),meta.localAt);
        res.spares.forEach(x=>spare(x[0],x[1],x[2]));
        if(res.adopt){adopt(remote);LD.toast(res.msg);ok=true;continue;}
        // from here on the merged state contains the cloud copy: it is the new base
        meta.remoteAt=remote.updated_at;setBase(remote.state,remote.updated_at);setState(clone(res.state));saveMeta();
        ok=await pushNow(remote.updated_at,remote.state);
        if(ok)LD.toast(res.msg);
        continue;
      }
      if(meta.dirty){ok=await pushNow(meta.remoteAt);continue;}
      meta.lastOk=new Date().toISOString();meta.uid=user.id;saveMeta();ok=true;
    }
    if(!ok)throw new Error('Your other device keeps saving. Try again in a moment.');
    retryN=0;setStatus('ok');
    LD.hooks.synced&&LD.hooks.synced.forEach(f=>{try{f();}catch(e){}});
  }catch(e){
    if(e&&e.ask){setStatus('choose');LD.toast('Much less data than in the cloud: Settings → Sync');LD.render();return;}
    setStatus(navigator.onLine?'err':'offline',(e&&e.message)||String(e));
    // a server or network error: try again after 10 s, 30 s, 2 min (not when storage is full)
    if(navigator.onLine&&!(e&&e.message===FULL)&&retryN<3){clearTimeout(retryT);retryT=setTimeout(syncOnce,[10,30,120][retryN++]*1000);}
  }finally{
    busy=false;
    if(again){again=false;setTimeout(syncOnce,300);}
  }
}
function schedulePush(){
  refresh();
  const ch=stamp()||pendDirty;pendDirty=false;
  // a save without any change (e.g. switching apps) sends nothing and does not count as an edit
  if(ch){seq++;meta.dirty=true;meta.localAt=new Date().toISOString();saveMeta();}
  if(!user||!meta.dirty)return;
  clearTimeout(pushT);pushT=setTimeout(syncOnce,2500);
}
/* the answer to "which data to keep?" after signing in with a restored backup on this device */
function choose(keep){
  const r=choice;
  if(!r&&shrink){
    // the answer to "much less data than in the cloud": send it anyway, or take the cloud copy
    if(keep==='local'){shrink.ok=true;return syncOnce();}
    shrink=null;
    return fetchRemote().then(rm=>{if(LD.flush)LD.flush();if(LD.catchUp)LD.catchUp();if(rm){spare(LD.state,'This device’s data before you loaded the cloud copy (it had much less in it)');adopt(rm);}LD.render();}).catch(e=>{setStatus('err',(e&&e.message)||String(e));});
  }
  if(!r)return Promise.resolve();
  choice=null;
  if(keep==='local'){
    if(!keepSpare(clone(r.state),'Cloud copy before you chose the backup on this device')){choice=r;LD.toast(FULL);return Promise.resolve();}
    base=null;del(BASE);meta.baseAt=null;meta.remoteAt=r.updated_at;meta.dirty=true;saveMeta();
  }else{
    if(!keepSpare(clone(LD.state),'The backup on this device before you chose the cloud data')){choice=r;LD.toast(FULL);return Promise.resolve();}
    adopt(r);
  }
  return syncOnce();
}
/* Two windows of the app on one device (browser tab + installed app): app.js calls this when the other window
   saved since this one last read or wrote. anc = what this window last read/wrote, other = what is stored now,
   LD.state = this window. Returns the merged state; nothing of either window is lost. */
function mergeWindows(anc,other,mine){
  if(!adopting&&stampOnly())pendDirty=true; // this window's own edits get their edit times first
  const ai=impOf(anc),oi=impOf(other),mi=impOf(mine);
  let out;
  if(oi&&oi!==ai&&mi===ai){keepSpare(clone(mine),'This window’s data before it took over the backup restored in your other window');out=other;}
  else if(mi&&mi!==ai)out=mine; // a restore in this window replaces everything
  else out=merge(isObj(anc)?anc:undefined,other,mine,{local:new Date().toISOString(),remote:0}).state;
  seen=entries(out);seenImp=impOf0(out);
  return out;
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
    }else if(shrink&&!shrink.ok){
      h+='<div class="acc" style="margin-top:10px" role="alert"><b>This device has much less data than the cloud</b><p class="muted sm">The cloud copy has '+shrink.from+' entries (days, weights, sessions, tests), this device only '+shrink.to+'. Nothing was sent. If you did not delete that much on purpose, load the cloud data; this device’s data is kept as a spare copy.</p><div class="btns"><button class="btn" data-a="syncKeepCloud">Load the cloud data</button><button class="btn ghost" data-a="syncKeepLocal">Send this device’s data anyway</button></div></div>';
    }else h+='<div class="btns"><button class="btn" data-a="syncNow">Sync now</button><button class="btn ghost" data-a="syncOut">Sign out</button></div>';
    return h+'</section>';
  }
  return h+'<p class="muted">Sign in to keep iPhone and PC in step. You only do this once per device. The very first time, tap <b>Create account</b>; on every other device, <b>Sign in</b>.</p>'
    +'<label class="sr" for="sync-mail">E-mail</label><input class="in" id="sync-mail" type="email" inputmode="email" autocomplete="username" autocapitalize="off" placeholder="E-mail" value="'+LD.esc(lastMail)+'">'
    +'<label class="sr" for="sync-pw">Password</label><input class="in" id="sync-pw" type="password" autocomplete="current-password" placeholder="Password (min. 8 characters)" style="margin-top:8px">'
    +(authErr?'<p class="sm" role="alert" style="color:var(--bad);margin-top:8px">'+LD.esc(authErr)+'</p>':'')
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
/* spare copies: shown in Settings → Backup, signed in or not */
function sparesHtml(){
  return spares().map((sp,i)=>'<div class="acc" style="margin-top:10px"><b>Spare copy from '+LD.esc(LD.fmtS(String(sp.at||'').slice(0,10)))+' '+LD.esc(String(sp.at||'').slice(11,16))+'</b><p class="muted sm">'+LD.esc(sp.why||'')+'. '+LD.esc(summary(sp.state))+'. Restore it only if something is missing.</p><div class="btns"><button class="btn ghost" data-a="spareUse" data-i="'+i+'">Restore spare copy</button><button class="btn ghost" data-a="spareDrop" data-i="'+i+'">'+(LD.ui&&LD.ui.armed==='spd'+i?'Tap again to delete':'Delete spare copy')+'</button></div></div>').join('');
}
/* "12 sessions, 40 days, 9 weights" */
function summary(s){
  if(!isObj(s))return 'empty';
  const n=o=>isObj(o)?Object.keys(o).length:0,ss=Array.isArray(s.sessions)?s.sessions.length:0;
  return ss+' session'+(ss===1?'':'s')+', '+n(s.days)+' day'+(n(s.days)===1?'':'s')+', '+n(s.weights)+' weight'+(n(s.weights)===1?'':'s');
}
/* Today: signed out (e.g. the session expired) while sync was in use on this device, or the last sync failed */
function signedOutHint(){
  if(!configured||!sb)return '';
  /* a new device with nothing logged yet: point to the sign-in, the data may be on the other devices (50 agents #44) */
  if(!user&&authKnown&&!meta.uid&&!((LD.state.sessions||[]).length))return '<p class="os-note" role="status">New device? Sign in to load your data from your other devices. <button class="os-link" data-a="nav" data-id="more">Sign in</button></p>';
  if(!user)return authKnown&&meta.uid?'<p class="os-note" role="status">Not signed in · changes stay on this device until you sign in again. <button class="os-link" data-a="nav" data-id="more">Sign in</button></p>':'';
  if(status==='err')return '<p class="os-note" role="alert">Sync problem · your changes are saved on this device but not in the cloud yet'+(lastMsg?' ('+LD.esc(String(lastMsg).slice(0,80))+')':'')+'. <button class="os-link" data-a="syncNow">Retry</button></p>';
  if(status==='choose')return '<p class="os-note" role="alert">Sync is waiting for your choice. <button class="os-link" data-a="nav" data-id="more">Settings → Sync</button></p>';
  return '';
}
const spareIdx=t=>{const i=+((t&&t.dataset&&t.dataset.i)||0);return isNaN(i)?0:i;};
function spareUse(t){
  const list=spares(),i=spareIdx(t),sp=list[i];if(!sp)return;
  const cur=clone(LD.state);
  list.splice(i,1);
  if(!wr(SPARE,list)||!keepSpare(cur,'This was on screen before you restored the spare copy')){wr(SPARE,spares().length?spares():[sp]);LD.toast(FULL);LD.render();return;}
  setState(clone(sp.state));markImport(LD.state);LD.save();LD.toast('Spare copy restored');
}
/* deleting a spare copy cannot be undone: the second tap within 3 s deletes (50 agents #43) */
function spareDrop(t){if(LD.arm&&!LD.arm('spd'+spareIdx(t)))return;const list=spares();list.splice(spareIdx(t),1);if(list.length)wr(SPARE,list);else del(SPARE);LD.render();}
Object.assign(LD.ACT,{
  syncIn:()=>doAuth('in'),
  syncUp:()=>doAuth('up'),
  syncNow:()=>{syncOnce().then(()=>{if(window.LDGarmin)return window.LDGarmin.refresh();});},
  /* signing out also ends this device's reminders (its push_subs row), while it may still write (50 agents #35) */
  syncOut:async()=>{try{if(window.LDPush&&window.LDPush.disable)await window.LDPush.disable();}catch(e){}await sb.auth.signOut();},
  syncKeepLocal:()=>{choose('local').then(()=>LD.render());},
  syncKeepCloud:()=>{choose('cloud').then(()=>LD.render());},
  spareUse:spareUse,
  spareDrop:spareDrop
});

/* ---------- wiring ---------- */
// An existing device updated to this version: if nothing is waiting to be sent, its data is the last cloud copy.
if(!base&&meta.remoteAt&&!meta.dirty){setBase(LD.state,meta.remoteAt);saveMeta();}
window.LDSync={
  active:()=>!!user&&status!=='err',
  html:html,
  sparesHtml:sparesHtml,
  signedOutHint:signedOutHint,
  summary:summary,
  client:()=>sb,
  user:()=>user,
  syncOnce:syncOnce,
  choose:choose,
  markImport:markImport,
  keepSpare:keepSpare,
  mergeWindows:mergeWindows,
  merge:merge,
  resolve:resolve,
  spares:spares
};
LD.hooks.save.push(schedulePush);
/* the other window replaced the state (app.js took it over): its entries are not edits of this window */
if(LD.hooks.reload)LD.hooks.reload.push(()=>{resee();refresh();});
window.addEventListener('storage',e=>{if(e.key===META||e.key===BASE)refresh();});

if(configured&&window.supabase&&window.supabase.createClient){
  sb=window.supabase.createClient(C.supabaseUrl,C.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  sb.auth.onAuthStateChange((ev,session)=>{
    const was=user&&user.id;
    authKnown=true;
    user=session?session.user:null;
    // signed out or the session expired: keep the base and the cloud position, so after signing in again the
    // changes made meanwhile are merged (not replaced by the cloud copy)
    if(!user){clearTimeout(retryT);setStatus('off');choice=null;LD.render();return;}
    authErr='';
    refresh();
    if(meta.uid&&meta.uid!==user.id){
      // another account: its cloud copy has nothing to do with the base of the old one; the old data stays as a spare copy
      keepSpare(clone(LD.state),'Data of the account that was signed in before');
      meta.remoteAt=null;meta.baseAt=null;meta.uid=user.id;saveMeta();base=null;del(BASE);
    }
    if(was!==user.id){
      if(ev==='SIGNED_IN'&&!was)LD.toast('Signed in');
      // Run outside the auth callback (Supabase recommends not awaiting inside it).
      /* a field being typed in is not drawn over (50 agents #44) */
      setTimeout(()=>{syncOnce().then(()=>{if(window.LDGarmin)window.LDGarmin.refresh();(LD.safeRender||LD.render)();});},0);
    }
  });
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible')syncOnce().then(()=>{if(window.LDGarmin)window.LDGarmin.refresh();});
    else{refresh();if(meta.dirty&&user){clearTimeout(pushT);syncOnce();}}
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&e.target&&(e.target.id==='sync-pw'||e.target.id==='sync-mail')){e.preventDefault();doAuth('in');}
  });
  window.addEventListener('online',()=>syncOnce());
  window.addEventListener('offline',()=>setStatus('offline'));
}
LD.render();
})();
