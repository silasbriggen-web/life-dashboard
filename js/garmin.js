/* Garmin values in the app.
   A GitHub Action (garmin/sync_intervals.py) copies your watch data from intervals.icu into the Supabase table garmin_daily.
   This file reads that table and fills in weight, sleep, resting HR, VO2max and cardio sessions,
   but never overwrites something you typed yourself. */
(function(){
'use strict';
const LD=window.LD;
if(!LD)return;
const CACHE=LD.KEY+'.garmin';
let cache=(()=>{try{return JSON.parse(localStorage.getItem(CACHE)||'null')||{rows:{},at:null};}catch(e){return{rows:{},at:null};}})();
const saveCache=()=>{try{localStorage.setItem(CACHE,JSON.stringify(cache));}catch(e){}};
const num=v=>(v==null||v===''||isNaN(+v))?null:+v;

/* Garmin activity type → the app's cardio kinds. null = not imported (strength is logged in the app). */
function kindFor(a,date){return window.LDWatch.kindOfActivity(a.type,a.min,date);} /* the same mapping as the auto-tick (js/watch.js) */

/* the rows with each workout once (js/watch.js dedupe); the raw rows in the cache stay as they came */
const dm=new WeakMap(); /* row → row with deduped activities (rows are replaced on refresh, not changed) */
function dedRows(){
  const R=cache.rows||{},W=window.LDWatch;let out=null;
  if(W&&W.dedupe)Object.keys(R).forEach(d=>{const r=R[d];if(!r||!Array.isArray(r.activities)||r.activities.length<2)return;
    let x=dm.get(r);if(!x||x.n!==r.activities.length){x={n:r.activities.length,row:Object.assign({},r,{activities:W.dedupe(r.activities)})};dm.set(r,x);}
    if(x.row.activities.length!==r.activities.length){out=out||Object.assign({},R);out[d]=x.row;}});
  return out||R; /* nothing to join: the rows as they are */
}
const dedRow=d=>dedRows()[d];
/* Imported sessions saved twice: the same workout from both sources (same group now), or a session from the old
   Garmin import whose id no longer exists after the switch to intervals.icu, next to the new one of the same kind and
   about the same length. The new one stays, your feel and note move over, the other is removed (with a tombstone, so
   sync does not bring it back). A spare copy is kept first. Days without rows are left alone. */
/* the two sources name kinds differently ("Ride" / "Road ride" / "Zwift"): compare the sport */
const sportK=k=>{const s=String(k||'').toLowerCase();return /ride|zwift|bike|cycl/.test(s)?'bike':/run/.test(s)?'run':/swim/.test(s)?'swim':s;};
function fixDupes(st){
  const rows=cache.rows||{},byDate={};let ch=false,spared=false;
  (st.sessions||[]).forEach(z=>{if(z&&z.gid&&z.type==='cardio')(byDate[z.date]=byDate[z.date]||[]).push(z);});
  Object.keys(byDate).forEach(d=>{
    const list=byDate[d];if(list.length<2||!rows[d])return;
    const raw=new Set(((rows[d]||{}).activities||[]).map(a=>String(a&&a.id))),grp={};
    ((dedRow(d)||{}).activities||[]).forEach(a=>(a.ids||[String(a.id)]).forEach(i=>{grp[i]=String(a.id);}));
    const took=new Set(),live=z=>raw.has(String(z.gid)),near=(a,b)=>a.min>0&&b.min>0&&Math.abs(a.min-b.min)<=Math.max(2,.05*Math.max(a.min,b.min));
    for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
      const a=list[i],b=list[j];if(!a||!b||sportK(a.kind)!==sportK(b.kind))continue;
      const switched=live(a)!==live(b),same=live(a)&&live(b)?grp[String(a.gid)]&&grp[String(a.gid)]===grp[String(b.gid)]:switched&&near(a,b)&&!took.has(live(a)?a:b);
      if(!same)continue;
      if(switched)took.add(live(a)?a:b); /* one old copy per new session: two real rides of the same length stay two */
      const keep=live(a)&&grp[String(a.gid)]===String(a.gid)||!live(b)?a:b,drop=keep===a?b:a;
      if(!spared){const S=window.LDSync;if(!S||!S.keepSpare||!S.keepSpare(JSON.parse(JSON.stringify(st)),'Before two copies of the same workout were joined','safe'))return;spared=true;} /* no copy, no change */
      Object.keys(drop).forEach(k=>{if(k==='id'||k==='gid'||k==='gids')return;if(keep[k]==null||keep[k]==='')keep[k]=drop[k];});
      if(drop.note&&!/ · Garmin$/.test(drop.note)&&/ · Garmin$/.test(keep.note||''))keep.note=drop.note; /* your own note wins over the import's */
      keep.gids=Array.from(new Set((keep.gids||[String(keep.gid)]).concat(drop.gids||[],[String(drop.gid)])));
      st.sessions=st.sessions.filter(z=>z!==drop);st.tomb=st.tomb||{};st.tomb[drop.id]=new Date().toISOString();
      list[list.indexOf(drop)]=null;ch=true;
    }
  });
  return ch;
}
/* Copy Garmin rows into the app state. Returns true when something changed. */
function merge(){
  const st=LD.state,rows=cache.rows,sc=cache.scale||{};
  const dates=Object.keys(Object.assign({},rows,sc)).sort();
  if(!dates.length)return false;
  st.gsrc=st.gsrc||{};st.gdel=st.gdel||{};st.bench=st.bench||{};
  let ch=false;
  const setIf=(path,get,set,v)=>{
    if(v==null)return;
    const cur=get();
    if(cur!=null&&!st.gsrc[path])return; // typed by hand
    if(st.gsrc[path]==='del')return; // deleted by hand in the app: not filled in again
    if(cur!==v){set(v);ch=true;}
    if(!st.gsrc[path]){st.gsrc[path]=true;ch=true;}
  };
  const weeks={};
  dates.forEach(d=>{
    const r=rows[d]||{};
    // weight (the scale beats Garmin) and sleep
    const wkg=num(sc[d])!=null?num(sc[d]):num(r.weight_kg);
    setIf('weights|'+d,()=>st.weights[d],v=>{st.weights[d]=v;},wkg!=null?LD.r1(wkg):null);
    setIf('days|'+d+'|sleep',()=>(st.days[d]||{}).sleep,v=>{(st.days[d]=st.days[d]||{}).sleep=v;},num(r.sleep_h)!=null?LD.r1(+r.sleep_h):null);
    // VO2max: a new benchmark entry whenever Garmin's value changes
    const vo2=num(r.vo2);
    if(vo2!=null){
      const es=st.bench.vo2=st.bench.vo2||[];
      const same=es.find(e=>e.date===d);
      if(same){if(same.g&&same.v!==vo2){same.v=vo2;ch=true;}}
      else{const prev=es.filter(e=>e.date<d).pop();if(!prev||prev.v!==vo2){es.push({date:d,v:vo2,note:'Garmin',g:1});es.sort((a,b)=>a.date<b.date?-1:1);ch=true;}}
    }
    // resting HR: collected per week, one 7-day average entry per week
    const rhr=num(r.rhr);
    if(rhr!=null){const m=LD.monday(d);(weeks[m]=weeks[m]||[]).push({d:d,v:rhr});}
    // cardio sessions: the same workout from two sources once (js/watch.js dedupe); a deletion holds for every id of it
    ((dedRow(d)||{}).activities||[]).forEach(a=>{
      const gid=String(a.id||''),ids=a.ids||[gid];if(!gid||ids.some(i=>st.gdel[i]))return;
      const has=st.sessions.filter(z=>z.gid&&(ids.indexOf(String(z.gid))>=0||(z.gids||[]).some(i=>ids.indexOf(String(i))>=0)));
      const vals={min:num(a.min)!=null?Math.round(a.min):null,dist:num(a.km)!=null?LD.r1(+a.km):null,w:num(a.watts)!=null?Math.round(a.watts):null,hr:num(a.hr)!=null?Math.round(a.hr):null};
      if(has.length){ // known: only empty fields are filled in, feel and note stay
        const z=has[0];Object.keys(vals).forEach(k=>{if(z[k]==null&&vals[k]!=null){z[k]=vals[k];ch=true;}});
        if(ids.length>1){const g=Array.from(new Set((z.gids||[]).concat(ids,[String(z.gid)])));if(g.length!==(z.gids||[]).length){z.gids=g;ch=true;}}
        return;
      }
      const kind=kindFor(a,d);if(!kind)return;
      const o=Object.assign({id:'g'+gid,gid:gid,date:d,type:'cardio',kind:kind},vals,{feel:null,note:(a.name||'')+' · Garmin'});
      if(ids.length>1)o.gids=ids.slice();
      st.sessions.push(o);
      ch=true;
    });
  });
  if(fixDupes(st))ch=true;
  Object.keys(weeks).forEach(m=>{
    const es=st.bench.rhr=st.bench.rhr||[],end=LD.add(m,6),inWk=es.filter(e=>e.date>=m&&e.date<=end);
    if(inWk.some(e=>!e.g))return; // you entered one by hand this week
    const list=weeks[m],v=Math.round(list.reduce((a,x)=>a+x.v,0)/list.length),last=list[list.length-1].d;
    const old=inWk[0];
    if(old&&old.v===v&&old.date===last&&inWk.length===1)return;
    st.bench.rhr=es.filter(e=>!(e.date>=m&&e.date<=end));
    st.bench.rhr.push({date:last,v:v,note:'Garmin · '+list.length+'-day average',g:1});
    st.bench.rhr.sort((a,b)=>a.date<b.date?-1:1);
    ch=true;
  });
  if(ch){LD.save();LD.safeRender();}
  return ch;
}

/* Load the rows and weigh-ins. Resolves to {ok:true, last:<newest watch day>} or {ok:false, why:'offline'|'signin'|'error'}.
   The scale beats Garmin also for days older than the window and when the scale table cannot be read: the weigh-ins
   seen before are kept (otherwise merge would fill the Garmin weight into those days). */
async function refresh(){
  const sync=window.LDSync,sb=sync&&sync.client(),user=sync&&sync.user();
  if(!sb||!user)return {ok:false,why:'signin'};
  if(!navigator.onLine)return {ok:false,why:'offline'};
  try{
    const from=LD.add(LD.T(),-120); // 4 months, for the 90-day charts
    const r=await sb.from('garmin_daily').select('date,data,updated_at').eq('user_id',user.id).gte('date',from).order('date');
    if(r.error)throw r.error;
    const rows={};let imp=null; /* when the import last wrote: the newest updated_at of the rows */
    (r.data||[]).forEach(x=>{rows[x.date]=x.data||{};if(x.updated_at&&(!imp||Date.parse(x.updated_at)>Date.parse(imp)))imp=String(x.updated_at);});
    imp=imp||cache.imp||null;
    // keep older cached rows (outside the 120-day window) so the history card stays filled
    Object.keys(cache.rows||{}).forEach(d=>{if(d<from)rows[d]=cache.rows[d];});
    // weigh-ins from the scale (Zepp Life → Apple Health → Shortcut); the table exists only after supabase/scale.sql
    const old=cache.scale||{},q=await sb.from('scale_weights').select('date,kg').eq('user_id',user.id).gte('date',from);
    const scale={};Object.keys(old).forEach(d=>{if(q.error||d<from)scale[d]=old[d];});
    if(!q.error)(q.data||[]).forEach(x=>{scale[x.date]=+x.kg;});
    /* curves and records: the newest ones seen are kept, so they never disappear from Progress */
    const ex={};['curves','records'].forEach(k=>{const v=newestWith(rows,k)||(cache.extras||{})[k]||newestWith(cache.rows,k);if(v)ex[k]=v;});
    /* kept once in extras; each row's own copy is dropped, so the stored cache does not grow with every day (50 agents #31) */
    Object.keys(rows).forEach(d=>{const x=rows[d];if(x&&(x.curves||x.records)){const y=Object.assign({},x);delete y.curves;delete y.records;rows[d]=y;}});
    cache={rows:rows,scale:scale,scaleOk:!q.error,at:new Date().toISOString(),imp:imp,extras:ex,err:null};saveCache();
    if(!merge())LD.safeRender();
    return {ok:true,last:latestDate()};
  }catch(e){cache.err=(e&&e.message)||String(e);saveCache();LD.safeRender();return {ok:false,why:'error',err:cache.err};}
}

/* the newest day with real watch values (night, steps or a workout); a row with only curves or records does not count */
const hasWatch=r=>!!r&&(['hrv','rhr','sleep_h','sleep_score','steps'].some(k=>num(r[k])!=null)||(Array.isArray(r.activities)&&r.activities.length>0));
function latestDate(){const R=cache.rows||{},ds=Object.keys(R).sort();for(let i=ds.length-1;i>=0;i--)if(hasWatch(R[ds[i]]))return ds[i];return null;}
/* how fresh the data is, for Today: newest watch day, when the import last wrote, the last load error, and since when
   the watch passes on workouts without details (2+ shells in 7 days, Spec 5 A) */
function status(){
  const R=cache.rows||{},t=LD.T();let shells=0,since=null;
  for(let i=6;i>=0;i--){const d=LD.add(t,-i),n=num((R[d]||{}).stub_n)||0;if(n>0){shells+=n;since=since||d;}}
  return {last:latestDate(),imp:cache.imp||null,err:cache.err||null,shellSince:shells>=2?since:null};
}
/* user-facing result of a refresh */
function resultText(r){
  if(!r||!r.ok)return r&&r.why==='offline'?'Offline. Try again when you are online.':r&&r.why==='signin'?'Sign in first (Settings → Sync).':'Could not load watch data: '+((r&&r.err)||'unknown error');
  return r.last?'Watch data loaded · newest: '+(r.last===LD.T()?'today':LD.fmtS(r.last)):'Checked · the import has no watch data yet.';
}
function todayHtml(s){
  const r=cache.rows[s],last=latestDate();
  if(!last)return '';
  const t=LD.T();
  let warn='';
  if(s===t&&last<LD.add(t,-1))warn='<p class="sm" style="color:var(--warn);margin-top:8px">Garmin data missing since '+LD.esc(LD.fmtS(LD.add(last,1)))+'. Open the Garmin Connect app to sync your watch; if that does not help, check the GitHub Action.</p>';
  if(!r)return warn?'<section class="card"><div class="lab">Garmin</div>'+warn+'</section>':'';
  const box=(v,l)=>v==null?'':'<div><b>'+LD.esc(v)+'</b><small>'+l+'</small></div>';
  const sl=num(r.sleep_h)!=null?LD.r1(+r.sleep_h)+' h':null;
  const items=[
    box(sl,'sleep'+(num(r.sleep_score)!=null?' · score '+Math.round(r.sleep_score):'')),
    box(num(r.rhr),'resting HR'),
    box(num(r.hrv),'HRV (ms)'+(r.hrv_status?' · '+String(r.hrv_status).toLowerCase():'')),
    box(num(r.bb_high)!=null?(num(r.bb_now)!=null?r.bb_now+' / '+r.bb_high:r.bb_high):null,'body battery'),
    box(num(r.steps)!=null?Math.round(r.steps).toLocaleString('de-CH'):null,'steps'),
    box(num(r.vo2),'VO₂max')
  ].join('');
  if(!items&&!warn)return '';
  return '<section class="card gmc"><div class="lab">Garmin · '+(s===t?'today':LD.esc(LD.fmtS(s)))+'</div><div class="gm">'+items+'</div>'+warn+'</section>';
}
function setupHtml(){
  const sync=window.LDSync;
  if(!sync||!sync.user())return '';
  const last=latestDate();
  return '<section class="card"><div class="lab">Garmin</div><p class="muted">'+(last?'Latest Garmin day: '+LD.esc(LD.fmtD(last))+'.':'No Garmin data yet. Set up the GitHub Action (README, step 4).')+(cache.err?' Last error: '+LD.esc(cache.err):'')+'</p><p class="muted sm">Imported automatically: weight, sleep, resting HR (weekly average), VO₂max and cardio sessions. Values you type yourself always win; a deleted Garmin session stays deleted.</p><div class="btns"><button class="btn ghost" data-a="garminRefresh">Load Garmin data</button></div></section>';
}
LD.ACT.garminRefresh=()=>{refresh().then(r=>{LD.toast(resultText(r));LD.render();});};

/* ---------- scale (Zepp Life) ----------
   The iPhone Shortcut posts the latest Apple Health weight to the database function add_weight
   with a personal token. The token lives in your (private, synced) app state so you can copy it on any device;
   the database only stores its SHA-256 hash. */
function scaleUrl(){const C=window.LD_CONFIG||{};return (C.supabaseUrl||'').replace(/\/$/,'')+'/rest/v1/rpc/add_weight?apikey='+(C.supabaseAnonKey||'');}
function scaleHtml(){
  const sync=window.LDSync;
  if(!sync||!sync.user())return '';
  const sc=LD.state.scale||{},ds=Object.keys(cache.scale||{}).sort(),last=ds[ds.length-1];
  let h='<section class="card"><div class="lab">Scale (Zepp Life)</div><p class="muted sm">Weigh-ins come in automatically: Zepp Life → Apple Health → an iPhone Shortcut. Setup: README, step 5. A weight you type yourself always wins.</p>';
  if(last)h+='<p class="sm">Latest from the scale: <b>'+LD.esc(String(LD.r1(cache.scale[last])))+' kg</b> · '+LD.esc(LD.fmtD(last))+'</p>';
  if(!sc.token)return h+'<div class="btns"><button class="btn" data-a="scaleNew">Create Shortcut key</button></div></section>';
  return h+'<div class="q"><span>1. URL for the Shortcut</span><button class="btn ghost sm" data-a="scaleCopy" data-k="url">Copy</button></div>'
    +'<div class="q"><span>2. Key (p_token)</span><button class="btn ghost sm" data-a="scaleCopy" data-k="token">Copy</button></div>'
    +'<p class="muted sm">Created '+LD.esc(LD.fmtS(String(sc.at||'').slice(0,10)))+'. Treat the key like a password: with it, someone could add weights (nothing else).</p>'
    +'<div class="btns"><button class="btn ghost" data-a="scaleTest">Send a test</button><button class="btn ghost" data-a="scaleNew">New key</button></div></section>';
}
async function sha256hex(s){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,'0')).join('');}
Object.assign(LD.ACT,{
  scaleNew:async()=>{
    const sync=window.LDSync,sb=sync&&sync.client(),user=sync&&sync.user();if(!sb||!user)return;
    if(LD.state.scale&&LD.state.scale.token&&!confirm('Make a new key? The old one stops working, so you have to update the Shortcut.'))return;
    const raw=new Uint8Array(24);crypto.getRandomValues(raw);
    const token=btoa(String.fromCharCode.apply(null,raw)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    const r=await sb.from('scale_tokens').upsert({user_id:user.id,token_hash:await sha256hex(token)});
    if(r.error){LD.toast(/scale_tokens|schema cache|does not exist/i.test(r.error.message)?'Run supabase/scale.sql in Supabase first (README step 5)':'Could not save: '+r.error.message);return;}
    LD.state.scale={token:token,at:new Date().toISOString()};LD.save();LD.render();LD.toast('Key created');
  },
  scaleCopy:async t=>{
    const v=t.dataset.k==='url'?scaleUrl():((LD.state.scale||{}).token||'');
    try{await navigator.clipboard.writeText(v);LD.toast(t.dataset.k==='url'?'URL copied':'Key copied');}
    catch(e){prompt('Copy this:',v);}
  },
  scaleTest:async()=>{
    // posts the weight you entered for today (or yesterday's), exactly like the Shortcut does
    const st=LD.state,t=LD.T(),kg=st.weights[t]!=null?st.weights[t]:st.weights[LD.add(t,-1)];
    if(kg==null){LD.toast('Enter a weight for today first, then test');return;}
    try{
      const res=await fetch(scaleUrl(),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({p_token:(st.scale||{}).token,p_kg:String(kg),p_when:t})});
      const body=await res.json().catch(()=>null);
      LD.toast(res.ok?String(body):'Test failed: '+((body&&body.message)||res.status));
      if(res.ok)refresh().then(()=>LD.render());
    }catch(e){LD.toast('Test failed: '+(e.message||e));}
  }
});

/* newest daily extra (curves / records) that the import stored in a row; null when there is none */
function newestWith(R,key){
  const ds=Object.keys(R||{}).sort();
  for(let i=ds.length-1;i>=0;i--){const v=(R[ds[i]]||{})[key];if(v&&typeof v==='object'&&Object.keys(v).length)return v;}
  return null;
}
/* the rows first; if no row has them any more, the last ones seen (they never disappear) */
const latestWith=key=>newestWith(cache.rows,key)||((cache.extras||{})[key])||null;

window.LDGarmin={curves:()=>latestWith('curves'),records:()=>latestWith('records'),merge:merge,refresh:refresh,resultText:resultText,status:status,hasData:()=>!!latestDate(),latest:latestDate,rows:dedRows,rawRows:()=>cache.rows,useRows:r=>{cache=Object.assign({},cache,{rows:r||{},scale:{}});}/* tests */,todayHtml:todayHtml,setupHtml:setupHtml,scaleHtml:scaleHtml};
LD.render();
})();
