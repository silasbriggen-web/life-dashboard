/* Aptitude test for sport science at the University of Bern (Eignungstest Sportwissenschaft). Off by default.
   Public code holds only public test facts (ISPW page and the Ausführungsbestimmungen, Stand 1 April 2026, read
   24 Dec 2026). Whether the page is on, the registration tick and your own results live in the private app state:
     state.exam = {on: true|false, reg: 'YYYY-MM-DD' | null, res: {<id>: {k, d, v}}}
   Sync (js/sync.js, three-way merge): on and reg are single values (the newer edit wins when both devices changed
   them); res is merged per result id, so results added on two devices are both kept and a deletion stays deleted.
   Points: the rules give 0 to 10 points per motor test, linear in between, but the 0- and 10-point times change
   after every test and are not published in the rules; the final rank is relative to that year's cohort. So the
   app shows times only, never points or a guessed grade. The 2000 m best from the watch is marked «from watch»;
   a result you entered (a real 2000 m on the track) always comes first. */
(function(root){
'use strict';
const SRC='https://www.ispw.unibe.ch/studium/eignungstest/index_ger.html';
const RULES='https://www.ispw.unibe.ch/unibe/portal/fak_humanwis/philhum_institute/inst_sport/content/e40129/e40130/e173326/section173372/files1058638/260302_de_AusfuehrungsbestimmungenEignungstest_Sportwissenschaft_ger.pdf';
const ZIB='https://www.unibe.ch/studium/studienangebote/bachelor/bewerbung/index_ger.html';
/* t: 's' whole seconds shown as m:ss, 'ds' tenths of a second; lo / hi: plausible range in seconds (a typo is refused) */
const PARTS=[
  {k:'run2000',n:'2000 m run',t:'s',lo:300,hi:1200,tries:1,
    how:'400 m track, 5 laps, group start, hand-timed to whole seconds. One attempt.'},
  {k:'swim100',n:'100 m swim',t:'s',lo:45,hi:420,tries:1,
    how:'25 m indoor pool, any stroke (on the back too), dive or water start, no standing on the bottom. Whole seconds. One attempt.'},
  {k:'wkp',n:'Wiener Koordinationsparcours',t:'ds',lo:10,hi:180,tries:2,
    how:'Coordination course: back and forward roll, 360° turn, balance on an upturned bench, figure eight under and over a rope, 2 kg medicine ball slalom, cross jumps, square hops on one leg, under and over the bars. Tenths of a second. Two attempts, the better counts.'},
  {k:'bbp',n:'Berner Ballparcours',t:'ds',lo:10,hi:240,tries:2,
    how:'Ball course: football with 4 double passes off benches and two slaloms, then the same course with floorball stick and ball. Tenths of a second. Two attempts, the better counts.'}
];
const BERN={uni:'Universität Bern · ISPW',reg:'2027-02-15',test:['2027-05-07','2027-05-08'],retest:'2027-06-12',src:SRC,rules:RULES,zib:ZIB,parts:PARTS,
  cog:'Reasoning test: figure matrices (find the missing field), written, mostly without language. About 90 min in all, 30–45 min of tasks. Weighted the same as the four motor tests together. No retest for this part.'};
const PART={};PARTS.forEach(p=>{PART[p.k]=p;});

const pd=s=>new Date(s+'T12:00:00');
const diff=(a,b)=>Math.round((pd(b)-pd(a))/864e5);
const isDate=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&!isNaN(pd(s));
const isObj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);

/* «7:05», «7.05»? no: m:ss with a colon, or plain seconds («425», «38.4», «38,4»); null when it is no time */
function parseTime(str,k){
  const p=PART[k];if(!p)return null;
  const s=String(str==null?'':str).trim().replace(',','.');
  let v=null;
  let m=s.match(/^(\d{1,2}):([0-5]?\d(?:\.\d+)?)$/);
  if(m)v=(+m[1])*60+(+m[2]);
  else if(/^\d+(?:\.\d+)?$/.test(s))v=+s;
  if(v==null||!isFinite(v))return null;
  v=p.t==='ds'?Math.round(v*10)/10:Math.round(v);
  return v>=p.lo&&v<=p.hi?v:null;
}
function fmt(v,k){
  const p=PART[k];if(v==null||!p)return '–';
  if(p.t==='ds'){const r=Math.round(v*10)/10;return r>=60?Math.floor(r/60)+':'+String((r%60).toFixed(1)).padStart(4,'0'):r.toFixed(1)+' s';}
  const r=Math.round(v);return Math.floor(r/60)+':'+String(r%60).padStart(2,'0');
}

/* state.exam as it is, without a crash on a broken copy */
function get(state){const e=state&&isObj(state.exam)?state.exam:{};return {on:e.on===true,reg:isDate(e.reg)?e.reg:null,res:isObj(e.res)?e.res:{}};}
/* your results of one test, oldest first (a broken entry is skipped, not shown) */
function list(state,k){
  const r=get(state).res;
  return Object.keys(r).map(id=>Object.assign({id:id},r[id])).filter(x=>isObj(x)&&x.k===k&&isDate(x.d)&&typeof x.v==='number'&&isFinite(x.v))
    .sort((a,b)=>a.d<b.d?-1:a.d>b.d?1:(a.at||'')<(b.at||'')?-1:1);
}
/* the line of one test: the newest and best of your own results; without any, the 2000 m from the watch (marked) */
function lineOf(state,k,watch){
  const L=list(state,k);
  if(L.length){const best=L.reduce((a,x)=>x.v<a.v?x:a,L[0]);return {src:'own',last:L[L.length-1],best:best,n:L.length};}
  if(k==='run2000'&&watch&&typeof watch.v==='number'&&watch.v>0)return {src:'watch',last:{v:Math.round(watch.v),d:isDate(watch.d)?watch.d:null},best:null,n:0};
  return null;
}
/* countdowns from day t: registration (until you tick «registered» or the day has passed) and the test */
function countdown(t,state){
  const e=get(state),B=BERN,toReg=diff(t,B.reg),toTest=diff(t,B.test[0]),after=diff(t,B.test[1]);
  return {reg:e.reg,toReg:toReg,regOpen:!e.reg&&toReg>=0,regMissed:!e.reg&&toReg<0,toTest:toTest,testNow:toTest<=0&&after>=0,past:after<0,toRetest:diff(t,B.retest)};
}

const API={BERN:BERN,PARTS:PARTS,PART:PART,parseTime:parseTime,fmt:fmt,get:get,list:list,lineOf:lineOf,countdown:countdown,diff:diff};
root.LDExam=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;

/* ================= in the app (needs js/app.js and js/os.js) ================= */
const LD=root.LD;
if(!LD||!root.document)return;
const esc=s=>LD.esc(s);
const st=()=>LD.state;
const on=()=>get(st()).on;
function exam(){const s=st();if(!isObj(s.exam))s.exam={};if(!isObj(s.exam.res))s.exam.res={};return s.exam;}
/* the 2000 m from the pace curve of the daily import (best of all time, else 12 months), with its day */
function watch2000(){
  try{const c=(root.LDGarmin&&root.LDGarmin.curves&&root.LDGarmin.curves())||{},pc=c.pace||{};
    for(const w of [pc.all,pc.year]){const i=w&&Array.isArray(w.x)?w.x.indexOf(2000):-1;if(i>=0&&w.v[i]>0)return {v:w.v[i],d:w.d?w.d[i]:null};}}catch(e){}
  return null;
}
const days=n=>n+' day'+(n===1?'':'s');
const dateTxt=d=>LD.fmtS(d)+' '+d.slice(0,4);

/* Today: one small card, only when switched on */
function card(t){
  if(!on())return '';
  const c=countdown(t,st());
  let m;
  if(c.past)m='Test day passed ('+LD.fmtS(BERN.test[0])+'–'+LD.fmtS(BERN.test[1])+')';
  else if(c.testNow)m='<b>Test today</b>';
  else if(c.regOpen)m='Register by '+LD.fmtS(BERN.reg)+' · <b>'+days(c.toReg)+'</b>';
  else if(c.regMissed)m='Registration closed '+LD.fmtS(BERN.reg)+', not ticked';
  else m='Registered ✓ · test in <b>'+days(c.toTest)+'</b>';
  return '<button class="os-panel os-goal" data-a="osD" data-t="exam"><span class="os-goal-k">Aptitude test</span><span class="os-goal-t">Sport science · Bern</span><span class="os-goal-m">'+m+'</span></button>';
}

function partHtml(p,t){
  const L=list(st(),p.k),ln=lineOf(st(),p.k,p.k==='run2000'?watch2000():null);
  let h='<div class="os-panel os-pad os-exam" id="ex-'+p.k+'" style="margin-bottom:10px"><div class="os-sh"><h3 style="margin:0;font-size:16px">'+esc(p.n)+'</h3>'
    +(ln?'<span><b>'+esc(fmt(ln.last.v,p.k))+'</b>'+(ln.src==='watch'?' <span class="os-from">from watch</span>':'')+'</span>':'<span class="os-muted">no result yet</span>')+'</div>';
  if(ln&&ln.src==='own')h+='<p class="os-note">Last '+esc(LD.fmtS(ln.last.d))+(ln.n>1?' · best '+esc(fmt(ln.best.v,p.k))+' ('+esc(LD.fmtS(ln.best.d))+') · '+ln.n+' results':'')+'</p>';
  if(ln&&ln.src==='watch')h+='<p class="os-note">Fastest 2000 m inside any run'+(ln.last.d?' ('+esc(LD.fmtS(ln.last.d))+')':'')+', not a track test. A 2000 m you enter here replaces it.</p>';
  h+='<p class="os-muted sm">'+esc(p.how)+'</p>';
  if(L.length>1&&root.LDOS&&root.LDOS.lineSvg)h+=root.LDOS.lineSvg([{pts:L.map(x=>({d:x.d,v:x.v}))}],{label:p.n+', your results',h:140,w:420,connect:1,invert:1,fy:v=>fmt(v,p.k),unit:''});
  h+='<div class="fgrid" style="margin-top:8px"><label>Date<input class="in" type="date" id="ex-d-'+p.k+'" value="'+esc(LD.ui.exD||t)+'" max="'+t+'"></label>'
    +'<label>'+(p.t==='ds'?'Time (s, e.g. 38.4)':'Time (m:ss)')+'<input class="in" inputmode="decimal" id="ex-v-'+p.k+'" placeholder="'+(p.t==='ds'?'38.4':'7:30')+'" aria-label="'+esc(p.n)+' time"></label></div>'
    +'<div class="btns"><button class="btn ghost" data-a="examAdd" data-k="'+p.k+'">Add result</button></div>';
  if(L.length)h+='<div class="os-list">'+L.slice().reverse().slice(0,8).map(x=>'<div class="os-r"><span class="os-rl">'+esc(dateTxt(x.d))+'</span><span class="os-rr"><b>'+esc(fmt(x.v,p.k))+'</b> <button class="os-x" data-a="examDel" data-id="'+esc(x.id)+'" aria-label="Delete '+esc(p.n)+' result of '+esc(LD.fmtS(x.d))+'">×</button></span></div>').join('')+'</div>';
  return h+'</div>';
}

/* the detail page (Today → the card, or Settings) */
function page(){
  const t=LD.T(),c=countdown(t,st()),O=root.LDOS,sec=(ti,b)=>'<section class="os-sec"><div class="os-sh"><h2 class="os-h2">'+ti+'</h2></div>'+b+'</section>';
  const back='<button class="os-back" data-a="osBack"><span aria-hidden="true">‹</span> Back</button>';
  const title=c.past?'Test days are over.':c.testNow?'Test today.':days(c.toTest)+' to the test.';
  let h=back+(O?O.hero('Aptitude test · Sport science Bern',esc(title),'',[c.reg?'Registered ✓':c.regOpen?'Register by '+LD.fmtS(BERN.reg)+' · '+days(c.toReg):'Registration closed',LD.fmtS(BERN.test[0])+'–'+LD.fmtS(BERN.test[1])+' '+BERN.test[0].slice(0,4)],null):'');
  const r=(a,b,s)=>'<div class="os-r" style="display:block"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 12px"><span>'+a+'</span><span>'+b+'</span></div>'+(s?'<small class="os-muted" style="display:block;margin-top:3px">'+s+'</small>':'')+'</div>';
  h+=sec('Dates','<div class="os-panel os-pad"><div class="os-list">'
    +r('Registration deadline',esc(dateTxt(BERN.reg))+(c.regOpen?' · <b>'+days(c.toReg)+'</b>':''),'Online at ZIB (University of Bern admissions), with Major or Minor')
    +r('Test (main date)',esc(LD.fmtS(BERN.test[0])+'–'+dateTxt(BERN.test[1]))+(c.toTest>0?' · <b>'+days(c.toTest)+'</b>':''),'Only held if more apply than there are places; the call comes at least 14 days before')
    +r('Retest',esc(dateTxt(BERN.retest)),'Motor tests only, after an approved request (e.g. illness)')
    +'</div><label style="display:flex;gap:10px;align-items:center;margin:10px 0 0"><input type="checkbox" data-chg="examReg"'+(c.reg?' checked':'')+'><span><b>I am registered</b>'+(c.reg?'<br><span class="muted sm">ticked '+esc(LD.fmtS(c.reg))+'</span>':'')+'</span></label>'
    +'<p class="os-note"><a href="'+esc(BERN.zib)+'" target="_blank" rel="noopener">Registration (ZIB)</a> · <a href="'+esc(BERN.src)+'" target="_blank" rel="noopener">ISPW test page</a></p></div>');
  h+=sec('Your results',BERN.parts.map(p=>partHtml(p,t)).join('')
    +'<div class="os-panel os-pad"><h3 style="margin:0 0 6px;font-size:16px">Reasoning test</h3><p class="os-muted sm">'+esc(BERN.cog)+'</p></div>');
  h+=sec('Points','<div class="os-panel os-pad"><p class="sm" style="margin:0 0 6px">No points here on purpose. Each motor test gives 0 to 10 points (men and women apart, linear in between), but the 0- and 10-point times are reset after every test and are not in the rules. The final rank puts the motor and the reasoning part against that year\'s applicants. A point value from this app would be a guess.</p>'
    +'<p class="os-note"><a href="'+esc(BERN.rules)+'" target="_blank" rel="noopener">Ausführungsbestimmungen (Art. 15–17)</a> · <a href="'+esc(BERN.src)+'" target="_blank" rel="noopener">ISPW: current point tables</a></p></div>');
  return h;
}

/* Settings: the switch (off by default, private: it lives in your synced data, not in the code) */
function html(){
  return '<section class="card"><div class="lab">Aptitude test</div><label style="display:flex;gap:10px;align-items:center;margin:8px 0"><input type="checkbox" data-chg="examOn"'+(on()?' checked':'')+'><span><b>Sport science · University of Bern</b><br><span class="muted sm">Countdown to the registration deadline and the test, a «registered» tick and your own results per test. Off until you switch it on.</span></span></label>'
    +(on()?'<button class="os-link" data-a="osD" data-t="exam">Open the test page →</button>':'')+'</section>';
}

let undo=null;
Object.assign(LD.ACT,{
  examAdd:el=>{
    const k=el.dataset.k,p=PART[k];if(!p)return;
    const di=document.getElementById('ex-d-'+k),vi=document.getElementById('ex-v-'+k),t=LD.T();
    const d=di&&isDate(di.value)?di.value:t,v=parseTime(vi?vi.value:'',k);
    if(d>t){LD.toast('Not saved: the date is in the future');return;}
    if(v==null){LD.toast('Not saved: enter a time like '+(p.t==='ds'?'38.4':'7:30')+' ('+fmt(p.lo,k)+' to '+fmt(p.hi,k)+')');return;}
    const id='x'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
    exam().res[id]={k:k,d:d,v:v,at:new Date().toISOString()};
    LD.ui.exD=d;LD.save();LD.toast(p.n+': '+fmt(v,k)+' saved',{a:'examUndo',l:'Undo'});undo={id:id};LD.render();
  },
  examDel:el=>{
    const id=el.dataset.id,e=exam(),x=e.res[id];if(!x)return;
    delete e.res[id];undo={id:id,x:x};LD.save();LD.toast('Result deleted',{a:'examUndo',l:'Undo'});LD.render();
  },
  examUndo:()=>{
    const u=undo;if(!u)return;undo=null;const e=exam();
    if(u.x)e.res[u.id]=u.x;else delete e.res[u.id];
    LD.save();LD.toast('Undone');LD.render();
  }
});
if(LD.CHG){
  LD.CHG.examOn=t=>{exam().on=!!t.checked;LD.save();LD.render();};
  LD.CHG.examReg=t=>{exam().reg=t.checked?LD.T():null;LD.save();LD.render();};
}
Object.assign(API,{card:card,page:page,html:html});
if(on())LD.render();
})(typeof window!=='undefined'?window:globalThis);
