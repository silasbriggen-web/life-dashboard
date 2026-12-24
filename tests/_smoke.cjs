/* UI smoke test: loads the real app scripts with a tiny fake DOM and clicks through the main flows
   (all pages render, flexible week swap/apply/undo/move/skip, rest bar, running workout, Claude import keeps data).
   No browser, no network, synthetic data only. Run: node tests/_smoke.cjs  (exit code 1 on a failure) */
const fs=require('fs'),vm=require('vm'),path=require('path');
/* a fixed clock, so the result does not depend on the day the test runs: Tuesday 22 Dec 2026, 10:00 local time
   (the flows below assume a weekday early in the week: tomorrow and "in 3 days" are in the same week).
   SMOKE_DAY=YYYY-MM-DD picks another day. It keeps ticking from there, so ids made from Date.now() stay unique. */
{const RD=Date,[y,mo,da]=(process.env.SMOKE_DAY||'2026-12-22').split('-').map(Number),t0=new RD(y,mo-1,da,10,0).getTime(),r0=RD.now();
  const now=()=>t0+(RD.now()-r0);
  global.Date=class extends RD{constructor(...a){if(a.length)super(...a);else super(now());}static now(){return now();}};}
const els={};
const mk=()=>({innerHTML:'',textContent:'',value:'',className:'',style:{},dataset:{},children:[],classList:{add(){},remove(){},toggle(){},contains(){return false;}},
  addEventListener(){},removeEventListener(){},setAttribute(){},getAttribute(){return null;},removeAttribute(){},appendChild(){},remove(){},insertAdjacentHTML(){},
  querySelector:()=>mk(),querySelectorAll:()=>[],closest:()=>null,focus(){},blur(){},click(){},scrollTo(){},scrollIntoView(){},getBoundingClientRect:()=>({top:0,left:0,width:0,height:0})});
const el=s=>els[s]||(els[s]=mk());
const store={};
global.window=global;
global.localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v);},removeItem:k=>{delete store[k];}};
global.document={querySelector:s=>s[0]==='#'?el(s):null,querySelectorAll:()=>[],getElementById:id=>el('#'+id),addEventListener(){},removeEventListener(){},
  createElement:()=>mk(),body:mk(),head:mk(),documentElement:mk(),visibilityState:'visible',activeElement:null,title:''};
Object.defineProperty(global,'navigator',{value:{onLine:false,userAgent:'node',clipboard:null},configurable:true});
global.location={hostname:'x',protocol:'file:',search:'',hash:'',href:'file:///x'};
global.innerWidth=400;global.scrollY=0;global.scrollTo=()=>{};global.addEventListener=()=>{};global.matchMedia=()=>({matches:false,addEventListener(){},addListener(){}});
global.fetch=()=>Promise.reject(new Error('offline'));
global.setInterval=()=>0;global.requestAnimationFrame=f=>setTimeout(f,0);
const old={v:1,settings:{theme:'auto',footballEnd:'2026-12-07',fresh:'2026-11-09'},
  days:{'2026-12-15':{plan:'RIDE',sleep:7.5},'2026-12-18':{note:'x'}},weights:{'2026-12-20':80.1,'2026-12-19':'78,4','2026-12-17':''},measures:[],
  bench:{k5:[{date:'2026-11-15',v:1290}]},sessions:[{id:'s1',date:'2026-12-16',type:'A',sets:{}}],targets:{},weeks:{},gsrc:{},gdel:{},tomb:{},
  custom:{sessions:{MOB:{t:'Mobility + core',d:'30 min',k:'r'}},focus:{}}};
store['silas.life.v1']=JSON.stringify(old);
const root=path.join(__dirname,'..','js');
let pass=0,fail=0;
const ok=(v,msg)=>{if(v){pass++;}else{fail++;console.log('FAIL '+msg);}};
['config','workout','plan','ampel','watch','endure','review','lift','app','sync','garmin','brief','os','belt','push','wko','exam'].forEach(f=>{try{vm.runInThisContext(fs.readFileSync(path.join(root,f+'.js'),'utf8'),{filename:f+'.js'});}catch(e){ok(false,'load '+f+': '+e.stack);}});
const LD=window.LD,view=()=>el('#view').innerHTML,strip=h=>h.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
const go=(a,ds)=>LD.ACT[a]({dataset:ds||{}});
const sheet=()=>{const h=view(),i=h.indexOf('class="os-sheet"');return i<0?'':strip(h.slice(i));};
try{
  const st=LD.state,t=LD.T(),wk=()=>LD.weekDays(LD.monday(t)).map(d=>LD.planFor(d).id+(st.days[d]&&st.days[d].skip?'(skip)':'')).join(',');
  ok(st.plan&&st.plan.from==='legacy','old state migrated to a plan');
  ok(st.weights['2026-12-19']===78.4&&!('2026-12-17' in st.weights)&&st.weights['2026-12-20']===80.1,'weights saved as text by an old version are numbers again: '+JSON.stringify(st.weights));
  ok(!LD.unsaved(),'nothing unsaved at the start');LD.ui.draft={x:{kg:20}};ok(LD.unsaved(),'a draft set counts as unsaved (no automatic update reload)');LD.ui.draft={};
  ['today','cal','train','prog','more'].forEach(tab=>{LD.ui.tab=tab;LD.render();ok(view().length>500,'page '+tab+' renders ('+view().length+')');ok(!/undefined|NaN/.test(strip(view())),'page '+tab+' has no undefined/NaN: '+(strip(view()).match(/.{0,40}(undefined|NaN).{0,40}/)||[''])[0]);});
  LD.ui.tab='cal';LD.render();
  if(LDOS.dw?LDOS.dw(LD.T())<5:new Date().getDay()%6!==0)ok(/Full review/.test(view())&&!/How was the week\?/.test(view()),'weekday: this week’s review is one line');
  go('osRevOpen');
  ok(view().includes('os-phl'),'block has a phase legend');
  ok(/Week review/.test(view())&&/Copy for Claude/.test(view()),'plan shows the week review');
  go('osRevNote',{m:LD.monday(LD.T()),v:'8'});ok(((LD.state.wreviews||{})[LDReview.weekKey(LD.monday(LD.T()))]||{}).note===8,'week grade is saved per ISO week');
  const before=wk();
  go('osSheet',{t:'adjust',d:t});
  ok(view().includes('os-sw-id')&&view().includes('<optgroup'),'adjust sheet with grouped swap list');
  ok(/value="" selected disabled/.test(view()),'swap list has no preselected session');
  if(LD.planFor(t).k!=='r')ok(/<optgroup label="Rest">/.test(view()),'swap always offers a rest day');
  el('#os-sw-id').value='RUN_E';go('osSwap');
  ok(LD.ui.osSheet&&LD.ui.osSheet.t==='rebal','swap opens the rebalance preview');
  ok(/Rest of the week/.test(sheet()),'preview text');
  go('osRebApply');
  ok(LD.planFor(t).id==='RUN_E','apply: today is the easy run');
  LD.render();ok(view().includes('os-why'),'changed day shows why');
  go('osUndo');
  ok(wk()===before,'undo restores the week: '+wk()+' vs '+before);
  go('osSheet',{t:'adjust',d:LD.add(t,1)});go('osMove',{to:LD.add(t,3)});
  ok(LD.ui.osSheet&&LD.ui.osSheet.t==='rebal','move opens the preview');
  go('osRebOnly');
  ok(wk()!==before,'only this change: week changed');
  go('osUndo');ok(wk()===before,'undo after move');
  go('osSheet',{t:'adjust',d:LD.add(t,2)});go('osAdj',{v:'skip'});
  ok(/skipped/.test(sheet()),'skip preview');go('osClose');
  // evening session: own Change, skip with preview + undo, swap, move to a free evening (QA 2 N1)
  {const P=window.LDPlan,ph=P.phaseAt(st.plan,t)||st.plan,keep=ph.pm,arr=['','','','','','',''];arr[P.dow(t)]='RUN_E';ph.pm=arr;
    const pmId=()=>{const q=P.pmOf(st.plan,t,st.days[t]||{},LD.PT);return q?q.id:'';};
    LD.ui.tab='today';LD.render();
    ok(/data-k="pm"/.test(view()),'evening session has its own Change');
    go('osSheet',{t:'adjust',d:t,k:'pm'});
    ok(/Adjust the evening/.test(sheet())&&/Morning/.test(sheet())&&/Evening/.test(sheet()),'evening adjust sheet with morning | evening');
    go('osAdjPm',{v:'skip'});
    ok(/evening: Easy run skipped/.test(sheet()),'evening skip preview: '+sheet().slice(0,120));
    go('osRebApply');ok(pmId()==='','evening skipped');
    // QA3 N-L2: the note belongs to the evening, not to the morning session
    ok(!(st.days[t]||{}).why&&/skipped/.test((st.days[t]||{}).whyPm||''),'evening skip note is the evening one');
    LD.ui.tab='cal';LD.render();ok(/Evening skipped/.test(strip(view())),'plan says «Evening skipped»');LD.ui.tab='today';
    go('osUndo');ok(pmId()==='RUN_E','undo brings the evening back');
    // QA3 N-L1/N-L7: Easy instead in the evening shows in the plan and in Training, a second tap turns it off with Undo
    go('osSheet',{t:'adjust',d:t,k:'pm'});go('osAdjPm',{v:'easy'});ok((st.days[t]||{}).modePm==='easy','evening easy set');
    LD.ui.tab='cal';LD.render();ok(/Easy run\s*(<[^>]+>\s*)*[0-9:]*\s*(<[^>]+>\s*)*<span class="os-chip mode">Easy instead/.test(view()),'plan shows the evening mode at the evening session');
    LD.ui.tab='train';LD.ui.date=t;LD.render();ok(/Also today: Easy run[^.]*Easy instead/.test(strip(view())),'Training shows the evening mode: '+(strip(view()).match(/Also today.{0,80}/)||[''])[0]);
    LD.ui.tab='today';
    go('osSheet',{t:'adjust',d:t,k:'pm'});ok(/On\. Tap again to turn it off/.test(sheet()),'an active mode says a tap turns it off');
    go('osAdjPm',{v:'easy'});ok(!(st.days[t]||{}).modePm,'second tap turns it off');
    go('osUndo');ok((st.days[t]||{}).modePm==='easy','undo brings the mode back');
    go('osSheet',{t:'adjust',d:t,k:'pm'});go('osAdjPm',{v:'orig'});ok(!(st.days[t]||{}).modePm,'original plan');
    // QA3 N-L4: an evening ticked off with Done shows in what was done today
    go('osDone',{d:t,k:'pm'});LD.ui.osSheet=null;LD.render();ok(/Easy run ✓/.test(strip(view())),'evening done by hand is listed as done');
    go('osDone',{d:t,k:'pm'});LD.ui.osSheet=null;
    go('osSheet',{t:'adjust',d:t,k:'pm'});el('#os-sw-id').value='ZW_SS';go('osSwap');go('osRebApply');
    ok(pmId()==='ZW_SS','evening swapped');go('osUndo');
    const nx=LD.add(t,1);
    if(LD.monday(nx)===LD.monday(t)){go('osSheet',{t:'adjust',d:t,k:'pm'});go('osMove',{to:nx});go('osRebApply');
      ok(pmId()===''&&(P.pmOf(st.plan,nx,st.days[nx]||{},LD.PT)||{}).id==='RUN_E','evening moved to tomorrow');
      // QA3 N-L3: the morning of the day it moved to gets no made-up 06:00
      LD.ui.tab='cal';LD.render();{const v=view(),i=v.indexOf('data-date="'+nx+'"'),cell=v.slice(i,v.indexOf('class="os-day',i+10));
        if(!LD.planFor(nx).d||!/06:00/.test(LD.planFor(nx).d))ok(!/>06:00</.test(cell),'no 06:00 on the day an evening moved to: '+strip(cell).slice(0,90));}
      LD.ui.tab='today';go('osUndo');}
    ok(pmId()==='RUN_E','week back to the plan');
    if(keep)ph.pm=keep;else delete ph.pm;LD.ui.tab='cal';}
  // Audit 1 M4/M5/H2: a move is a pair of days. Bringing it back (on either day) never doubles or loses it,
  // the review counts it once (moved, not skipped), Undo keeps a tick made later
  {const d1=LD.add(t,1),d3=LD.add(t,3),orig=wk(),m=LD.monday(t),R=()=>LDReview.weekReview(LDOS.reviewInput(m)),sk0=R().skipped;
   if(LD.planFor(d1).k!=='r'&&LD.monday(d3)===m){
    const mv=()=>{go('osSheet',{t:'adjust',d:d1});go('osMove',{to:d3});go('osRebOnly');};
    mv();ok(st.days[d1].skip&&st.days[d1].movedTo===d3&&st.days[d3].movedFrom===d1,'the move stores both days');
    ok(R().moved===1&&R().skipped===sk0,'review: moved once, not skipped (skipped '+R().skipped+' vs '+sk0+')');
    ok(/→/.test(R().line),'copy text says where it went: '+R().line);
    go('osSheet',{t:'adjust',d:d1});go('osAdj',{v:'skip'});ok(wk()===orig,'bring it back on the first day: the week as planned, no double: '+wk());
    mv();go('osSheet',{t:'adjust',d:d3});go('osAdj',{v:'orig'});ok(wk()===orig&&!(st.days[d1]||{}).skip,'«Original plan» on the second day: back on the first day: '+wk());
    // H2: Easy today, then a tick on another day, then Undo: the mode goes, the tick stays
    const dd=JSON.stringify(st.days[d1]||null);go('osAmpel',{v:'easy'});go('osDone',{d:d1,k:'main'});LD.ui.osSheet=null;
    go('osUndo');ok(!(st.days[t]||{}).mode&&((st.days[d1]||{}).done||{}).main,'undo takes back only the change, a later tick stays');
    go('osDone',{d:d1,k:'main'});LD.ui.osSheet=null;if(dd==='null')delete st.days[d1];
    // M12: a session picked in Training goes through the preview (no silent change)
    LD.ui.tab='train';LD.ui.date=d3;go('nav',{id:'train'});LD.CHG.planSel({value:'RUN_E'});
    if(LD.planFor(d3).id!=='RUN_E')ok(LD.ui.osSheet&&LD.ui.osSheet.t==='rebal','Training: picking a session opens the preview');
    LD.ui.osSheet=null;LD.ui.date=t;LD.ui.tab='cal';}}
  // H1: yesterday's session that was not done: Today offers to move it, the move puts it on a later day
  {const y=LD.add(t,-1),before=wk(),d2=LD.add(t,2);
   if(LD.monday(y)===LD.monday(t)&&LD.planFor(y).k!=='r'&&!(st.days[y]||{}).skip){
    LD.ui.tab='today';LD.render();ok(/Yesterday: .* not logged/.test(strip(view())),'Today names yesterday’s missed session');
    const id=LD.planFor(y).id;go('osSheet',{t:'adjust',d:y,k:'main'});go('osMove',{to:d2});
    ok(LD.ui.osSheet&&LD.ui.osSheet.t==='rebal','a past missed session can be moved (preview)');go('osRebOnly');
    ok(LD.planFor(d2).id===id&&st.days[y].skip&&st.days[y].movedTo===d2,'it is on the new day');
    go('osUndo');ok(wk()===before,'undo');LD.ui.tab='cal';}}
  // M16: switching week A / B keeps the days already past
  {const P=window.LDPlan,ph=P.phaseAt(st.plan,t)||st.plan,keepB=ph.weekB,y=LD.add(t,-1),m=LD.monday(t);
   ph.weekB=['REST','REST','REST','REST','REST','REST','REST'];const pastId=LD.planFor(y).id,ab0=P.abOf(st.plan,m);
   if(LD.monday(y)===m){go('osAB',{d:m});ok(P.abOf(st.plan,m)!==ab0&&LD.planFor(y).id===pastId,'A/B switch: yesterday keeps '+pastId+' (now '+LD.planFor(y).id+')');
     go('osUndo');ok(P.abOf(st.plan,m)===ab0&&!(st.days[y]||{}).plan,'undo of the switch');}
   if(keepB)ph.weekB=keepB;else delete ph.weekB;}
  // QA3 N-L5/N-L6: by the clock (a fake Date at 08:00 and 21:30 today): check-in only in the morning, late today is no move target
  {const RD=Date,[y,mo,da]=t.split('-').map(Number),at=(h,m)=>{global.Date=class extends RD{constructor(...a){if(a.length)super(...a);else super(y,mo-1,da,h,m);}static now(){return new RD(y,mo-1,da,h,m).getTime();}};};
    const ciOn=()=>{LD.ui.tab='today';LD.ui.osSheet=null;LD.render();return /class="os-ci2"/.test(view());};
    const nx=LD.add(t,1),hasCi=!!((st.checkins||{})[t]);
    at(8,0);if(!hasCi)ok(ciOn(),'no watch data: the check-in asks in the morning');
    /* quiet morning: a Go day asks nothing, only the small link; a sliding week asks */
    {const A=LDAmpel,rv=A.verdict,rg=window.LDGarmin;window.LDGarmin={rows:()=>({[t]:{hrv:60,rhr:50,sleep_h:8}})};
     A.verdict=()=>({v:'go',a:'green',night:'green',trend:{n:7,of:7,low:false},why:null});
     if(!hasCi){ok(!ciOn()&&/data-a="osCiOpen">Something off\?/.test(view()),'Go: no check-in card, only «Something off?»');
       A.verdict=()=>({v:'slide',a:'yellow',night:'green',trend:{n:7,of:7,low:true},why:'trend'});ok(ciOn()&&/7-day HRV below your range/.test(view()),'sliding: the card asks and says why');
       /* pain is no illness: no «Rest today», an Easy offer that changes nothing by itself */
       A.verdict=()=>({v:'go',a:'green',night:'green',trend:{n:7,of:7,low:false},why:null});st.checkins=st.checkins||{};st.checkins[t]={pain:'knee',at:'x'};const md0=(st.days[t]||{}).mode;ciOn();
       if(LDOS.slots(t).some(s=>s.p.k!=='r'))ok(/Knee hurts\. Make/.test(strip(view()))&&!/Rest today/.test(strip(view()))&&(st.days[t]||{}).mode===md0,'pain: Easy offered, nothing changed, not ill');
       ok(LD.painOn(t),'pain in the check-in counts for the gym log (no weight up)');
       delete st.checkins[t];
       /* report 13 thumb debrief: pain noted after a session is asked about before the next one of that sport; change only on tap */
       const ms=LDOS.slots(t).find(s=>s.key==='main'&&s.p.k!=='r');
       if(ms&&!(LDOS.slots(t).some(s=>s.key==='pm'))){const sp=LDWatch.sportOfSlot(ms.p,LDPlan.sport),fk=LD.add(t,-3)+'|main',dk=JSON.stringify(st.days[t]||null);st.fb=st.fb||{};
         st.fb[fk]={feel:5,area:'knee',pain:true,sport:sp,at:'x'};ciOn();
         ok(/knee hurt\. Still there\?/.test(strip(view())),'the question in today’s session of the same sport ('+sp+')');
         go('osPainAns',{id:fk,v:'yes'});ok(st.fb[fk].still===t&&/Knee still hurts/.test(strip(view()))&&/Easy instead/.test(strip(view()))&&(st.days[t]||{}).mode===md0,'«Yes»: Easy offered, nothing changed');
         go('osPainAns',{id:fk,v:'ok'});ok(st.fb[fk].cleared===t&&!/Still there\?|still hurts/.test(strip(view())),'«All good»: not asked again');
         ok(!LD.painOn(LD.add(t,-3)),'a pain said to be gone no longer stops weight increases');
         st.fb[fk]={feel:5,area:'knee',pain:true,sport:'other-sport',at:'x'};ciOn();ok(!/Still there\?/.test(strip(view())),'another sport: no question');
         st.fb[fk]={area:'knee',pain:true,sport:sp,at:'x'};st.fb[LD.add(t,-30)+'|main']={area:'back',pain:true,sport:sp};delete st.fb[fk];ciOn();ok(!/Still there\?/.test(strip(view())),'older than 3 weeks: no question');
         delete st.fb[LD.add(t,-30)+'|main'];
         go('osDone',{d:t,k:'main'});ok(!LD.ui.osSheet&&/Something hurt\?/.test(strip(view())),'ticking off opens no sheet; «Something hurt?» sits under the session');
         go('osHurt',{d:t,k:'main',v:'shin'});const fq=st.fb[t+'|main'];ok(fq&&fq.area==='shin'&&fq.pain&&fq.sport===sp,'one tap notes the place and the sport');
         LD.ui.tab='train';LD.ui.date=t;LD.render();ok(!/undefined/.test(view())&&/How did it go\?/.test(view()),'Training: no «Felt undefined/10», «How did it go?» stays (review)');LD.ui.tab='today';
         go('osHurt',{d:t,k:'main',v:'shin'});ok(!st.fb[t+'|main'],'a second tap takes it back (nothing else was noted)');
         if(dk==='null')delete st.days[t];else st.days[t]=JSON.parse(dk);}}
     A.verdict=rv;window.LDGarmin=rg;}
    /* report 09 Lights out: from 18:00 the card counts back from tomorrow's first session; after the time, the sleep left */
    if(LD.planFor(nx).k!=='r'){const keep=JSON.stringify(st.days[nx]||null),ks=JSON.stringify(st.settings.sleep||null);st.days[nx]=Object.assign({},st.days[nx]||{},{at:'06:00'});
      at(17,0);ciOn();ok(!/Lights out/.test(view()),'no lights-out card before 18:00');
      at(19,0);ciOn();ok(/Lights out 20:55/.test(strip(view()))&&/Up 05:15/.test(strip(view())),'19:00: Lights out 20:55, up 05:15 ('+(strip(view()).match(/Lights out.{0,60}/)||[''])[0]+')');
      at(23,0);ciOn();ok(/If you switch off now: 5h 55 of sleep/.test(strip(view())),'23:00: the sleep that is left');
      LD.CHG.sleepSet({dataset:{k:'need'},value:'540'});LD.CHG.sleepSet({dataset:{k:'lead'},value:'30'});at(19,0);ciOn();ok(/Lights out 20:10/.test(strip(view())),'need 9 h, up 30 min before: 20:10');
      LD.CHG.sleepSet({dataset:{k:'lead'},value:'999'});ok(st.settings.sleep.lead===30,'a bad value is not saved');
      ok(LDPush.prefs().evening.need===540&&!('need' in ((st.settings.push||{}).evening||{})),'the push gets need from settings.sleep');
      if(keep==='null')delete st.days[nx];else st.days[nx]=JSON.parse(keep);if(ks==='null')delete st.settings.sleep;else st.settings.sleep=JSON.parse(ks);}
    at(21,30);ok(!ciOn(),'no check-in card at 21:30');ok(/data-a="osCiOpen">Something off\?/.test(view()),'the check-in stays reachable at 21:30 (small link)');
    if(LD.monday(nx)===LD.monday(t)&&LD.planFor(nx).k!=='r'){
      at(8,0);go('osSheet',{t:'adjust',d:nx});ok(view().includes('data-to="'+t+'"'),'morning: today is a move target');
      at(21,30);LD.render();ok(!view().includes('data-to="'+t+'"'),'21:30: today is no move target');go('osClose');}
    global.Date=RD;LD.ui.osSheet=null;}
  // gym log: log a set → rest bar with "Next", finish stops it, a running workout survives a tab change
  LD.ui.tab='train';LD.ui.date=t;LD.ui.tmode='B';LD.render();
  ok(view().includes('data-a="setOk"'),'gym log renders sets');
  ok(/data-chg="planSel"[^>]*><option value="" selected>Plan: auto<\/option><optgroup/.test(view()),'Training session list is grouped like Swap');
  ok(!/>PREP</.test(view())&&!/Prep day/.test(view()),'no old helper sessions in the Training list');
  go('setOk',{ex:'pu',i:'0'});
  ok(/rtimer show/.test(el('#rest').className),'rest bar shows after a set');
  ok(/Next: /.test(el('#rest').innerHTML),'rest bar says what comes next');
  ok(LD.activeWorkout()&&LD.activeWorkout().type==='B','workout is running');
  go('nav',{id:'today'});LD.render();
  ok(/Workout running/.test(view()),'Today shows the running workout');
  go('nav',{id:'train'});
  ok(LD.ui.tmode==='B','back on Training the running workout is still open');
  ok(/rest-space/.test(view()),'gym log keeps room for the rest bar');
  ok(/no rest → A2|rest /.test(strip(view())),'set header says the rest');
  LD.render();go('finish');
  ok(LD.activeWorkout()&&/1 of \d+ sets logged · tap again to finish/.test(strip(view())),'finish with few sets asks once');
  go('finish');
  ok(el('#rest').className==='rtimer','finish stops the rest timer');
  ok(!LD.activeWorkout(),'finished workout is not running any more');
  // M10: Finish tapped again later keeps the duration; the end is the last ✓, not the tap
  {const z=st.sessions.find(q=>q.date===t&&q.type==='B'),now=Date.now();
    z.start=now-50*60000;z.last=now-10*60000;z.end=null;z.min=null;
    LD.ui.armed='finish';go('finish');ok(z.min===40,'duration runs to the last ✓, not to the Finish tap: '+z.min);
    z.min=40;const e=z.end;LD.ui.armed='finish';go('finish');ok(z.min===40&&z.end===e,'a second Finish does not change the duration');
    go('sumDone');LD.ui.tab='train';LD.ui.tmode='B';
    const y=LD.add(t,-3),zy={id:'sy'+now,date:y,type:'B',sets:{pu:[{kg:null,reps:5}]}};st.sessions.push(zy);
    LD.ui.date=y;LD.ui.stm='B';LD.ui.armed='finish';go('finish');
    ok(!zy.min,'finishing an old day by hand gives it no clock duration');
    st.sessions=st.sessions.filter(q=>q!==zy);LD.ui.date=t;LD.ui.sum=null;}
  // next weight: shown with its reason, only a tap puts it into the open sets; logged sets stay; pain: no increase; own step
  {const ex=LD.EX.B.find(e=>!e.sec&&!e.bw),id=ex.id,hi=ex.r[1],lo=ex.r[0],L=window.LDLift,keepS=JSON.parse(JSON.stringify(st.sessions)),keepFb=st.fb;
    const prev={id:'adv1',date:LD.add(t,-7),type:'B',sets:{}};prev.sets[id]=Array.from({length:ex.s},()=>({kg:40,reps:hi,rir:2}));st.sessions.push(prev);
    const z=st.sessions.find(q=>q.date===t&&q.type==='B');z.sets[id]=[{kg:40,reps:hi}];
    LD.ui.draft={};LD.ui.tab='train';LD.ui.date=t;LD.ui.tmode='B';LD.ui.sum=null;LD.render();
    const up=L.advise(ex,{date:prev.date,sets:prev.sets[id]},{date:t}).v,txt=strip(view());
    ok(up>40&&txt.includes('↑ Up to '+up+' kg × '+lo+' · '+ex.s+'×'+hi+' at RIR 2 last time'),'advice with its reason: '+(txt.match(/.{0,20}Up to.{0,60}/)||[''])[0]);
    ok(view().includes('data-a="advUse" data-ex="'+id+'"'),'«Use» button for the open sets');
    ok(!Object.keys(LD.ui.draft).length&&z.sets[id].length===1,'nothing changed by itself');
    go('advUse',{ex:id});
    ok(z.sets[id][0].kg===40&&z.sets[id][0].reps===hi&&z.sets[id].length===1,'the logged set stays as it was');
    const dk=i=>(LD.ui.draft||{})[t+'|B|'+id+'|'+i]||{};
    ok(dk(1).kg===up&&dk(1).reps===lo&&(ex.s<3||dk(ex.s-1).kg===up)&&!dk(0).kg,'the open sets get the advice as drafts: '+JSON.stringify(LD.ui.draft));
    LD.render();ok(!view().includes('data-a="advUse" data-ex="'+id+'"'),'«Use» gone once the open sets show the advice');
    LD.ui.draft={};st.fb=Object.assign({},keepFb||{});st.fb[t+'|main']={feel:5,pain:true,note:''};LD.render();
    ok(strip(view()).includes('Stay at 40 kg · Pain noted: no increase'),'pain today: no increase');
    st.fb=keepFb;LD.CHG.liftStep({dataset:{ex:id},value:'2'});
    ok(st.liftStep[id]===2&&strip(view()).includes('↑ Up to 42 kg'),'own step: the advice on its grid');
    ok(view().includes('data-a="stp" data-ex="'+id+'" data-i="1" data-f="kg" data-d="2"'),'+ / − use the own step');
    LD.CHG.liftStep({dataset:{ex:id},value:'abc'});ok(st.liftStep[id]===2,'a bad step is not saved');
    delete st.liftStep[id];st.sessions=keepS;LD.ui.draft={};LD.render();}
  // Spec 2 in the app: Garmin + Zwift give one session; feel stays when the second source comes later; a deleted
  // ride does not come back over the other source; old Garmin sessions next to the new intervals.icu ones are joined
  {const G=window.LDGarmin,d=LD.add(t,-2),keepS=JSON.parse(JSON.stringify(st.sessions)),keepDel=Object.assign({},st.gdel),keepTomb=Object.assign({},st.tomb);
    const gar={id:'g71',type:'cycling',start:d+'T18:02:00',min:60,hr:140},zw={id:'z71',type:'virtualride',start:d+'T18:03:00',min:59,watts:210,km:30};
    G.useRows({[d]:{activities:[gar]}});G.merge();
    let mine=st.sessions.filter(z=>z.date===d&&z.gid);ok(mine.length===1&&mine[0].gid==='g71','first source: one session');
    mine[0].feel=4;
    G.useRows({[d]:{activities:[gar,zw]}});G.merge();
    mine=st.sessions.filter(z=>z.date===d&&z.gid);
    ok(mine.length===1&&mine[0].feel===4&&mine[0].w===210&&mine[0].hr===140,'second source later: still one, feel kept, watts filled in: '+JSON.stringify(mine));
    LD.ui.armed='sess'+mine[0].id;go('delSess',{id:mine[0].id});
    G.useRows({[d]:{activities:[zw]}});G.merge();
    ok(!st.sessions.some(z=>z.date===d&&z.gid),'a deleted ride does not come back over the other source');
    // source switch: an old Garmin session (id no longer in the rows) next to the new one of the same ride
    const d2=LD.add(t,-3);st.sessions.push({id:'gOLD5',gid:'OLD5',date:d2,type:'cardio',kind:'Zwift',min:61,dist:null,w:null,hr:null,feel:5,note:'my note'});
    G.useRows({[d2]:{activities:[{id:'i88',type:'cycling',start:d2+'T07:00:00',min:60,km:31}]}});
    const spBefore=window.LDSync.spares?window.LDSync.spares().length:0;G.merge();
    const two=st.sessions.filter(z=>z.date===d2&&z.gid);
    ok(two.length===1&&two[0].gid==='i88'&&two[0].feel===5&&two[0].note==='my note','old and new copy joined, feel and note kept: '+JSON.stringify(two));
    ok(!!st.tomb.gOLD5,'the joined copy gets a tombstone');
    ok(!window.LDSync.spares||window.LDSync.spares().length>=Math.min(spBefore+1,2)||spBefore>=2,'a spare copy is kept first');
    // two real rides of the same length the same day stay two
    // storage full: no spare copy possible, so nothing is joined or removed
    {const S=window.LDSync,ks=S.keepSpare,d4=LD.add(t,-5);S.keepSpare=()=>false;
    st.sessions.push({id:'gOLD6',gid:'OLD6',date:d4,type:'cardio',kind:'Ride',min:60,note:'x'},{id:'gi89',gid:'i89',date:d4,type:'cardio',kind:'Ride',min:60,note:'y'});
    G.useRows({[d4]:{activities:[{id:'i89',type:'cycling',start:d4+'T07:00:00',min:60}]}});G.merge();
    ok(st.sessions.filter(z=>z.date===d4).length===2&&!st.tomb.gOLD6,'no spare copy possible: both sessions stay');
    S.keepSpare=ks;G.merge();
    ok(st.sessions.filter(z=>z.date===d4).length===1&&!!st.tomb.gOLD6,'with a spare copy they are joined');}
    const d3=LD.add(t,-4);G.useRows({[d3]:{activities:[{id:'r1',type:'cycling',start:d3+'T07:00:00',min:60},{id:'r2',type:'cycling',start:d3+'T18:00:00',min:60}]}});G.merge();
    ok(st.sessions.filter(z=>z.date===d3&&z.gid).length===2,'two rides the same day stay two');
    st.sessions.push({id:'gO1',gid:'O1',date:d3,type:'cardio',kind:'Zwift',min:60},{id:'gO2',gid:'O2',date:d3,type:'cardio',kind:'Zwift',min:60});G.merge();
    ok(st.sessions.filter(z=>z.date===d3&&z.gid).length===2,'two old + two new copies of two rides → two sessions, not one');
    st.sessions=keepS;st.gdel=keepDel;st.tomb=keepTomb;G.useRows({});LD.render();}
  // Spec 4 in the gym log: «Short» folds the rest away, «Easy» shows the card with Done and «Log strength anyway»
  {const d1=LD.add(t,1),keepD=st.days[d1],tb=LD.ui.tab;
    st.days[d1]={plan:'A',mode:'short'};LD.ui.tab='train';LD.ui.date=d1;LD.ui.tmode='day';LD.ui.slot=null;LD.render();let v=view();
    const main=v.split('Not today')[0];
    ok(/Short version/.test(v)&&/Not today · \d+ more exercise/.test(v),'Short: the rest is folded under «Not today»');
    ok((main.match(/data-a="setOk"/g)||[]).length<=8,'Short: about 3 exercises × 2 sets before the fold');
    st.days[d1]={plan:'A',mode:'easy'};LD.render();v=view();
    ok(/Log strength anyway/.test(v)&&/data-a="osDone"/.test(v)&&!/data-a="setOk"/.test(v),'Easy: the card instead of the log');
    go('logAnyway',{k:d1+'|A'});ok(/data-a="setOk"/.test(view()),'«Log strength anyway» opens the log');
    st.days[d1]={plan:'A'};LD.ui.logAnyway=null;LD.render();ok(!/Not today/.test(view()),'without the mode the full list is back');
    if(keepD)st.days[d1]=keepD;else delete st.days[d1];LD.ui.date=t;LD.ui.tab=tb;LD.render();}
  // Spec 1: the evening push uses the whole day: skipped morning without evening → rest; an added session → both names
  {const PD=()=>window.LDPush.planDays(),d1=LD.add(t,1),keepD=st.days[d1];
    const pick=()=>PD().find(x=>x.d===d1);
    st.days[d1]={plan:'A',skip:true};ok(pick().k==='r','skipped morning, no evening: no evening push for that day');
    {const tb=LD.ui.tab;LD.ui.tab='today';LD.render();ok(/Tomorrow<\/span>.{0,200}<em>Skipped<\/em>/.test(view()),'Coming up says «Skipped»');LD.ui.tab=tb;}
    st.days[d1]={plan:'A',extra:[{id:'RUN_E'}],mode:'short'};const p=pick();
    ok(/\(short\) \+ /.test(p.t)&&p.k!=='r'&&/^\d+ min$/.test(p.desc),'two sessions: both names, mode, minutes: '+JSON.stringify(p));
    if(keepD)st.days[d1]=keepD;else delete st.days[d1];
    // acceptance 4: «Open» for the evening session opens it in Training (steps), not the gym log
    const keepT=st.days[t],tb=LD.ui.tab;st.days[t]=Object.assign({},keepT||{},{plan:'A',planPm:'RIDE'});
    go('nav',{id:'train',slot:'pm'});let v=view();
    ok(/data-a="slotSel" data-k="pm">Evening/.test(v)&&/class="on" data-a="slotSel" data-k="pm"/.test(v),'two sessions: Morning | Evening, evening chosen');
    ok(!/data-a="setOk"/.test(v),'the evening ride shows, not the gym log');
    go('slotSel',{k:'main'});ok(/data-a="setOk"/.test(view()),'Morning shows the gym log');
    LD.ui.slot=null;if(keepT)st.days[t]=keepT;else delete st.days[t];LD.ui.tab=tb;LD.render();}
  // report 11: swapped in a superset after one set → partner stays last of the group, replacement only needs the open sets
  {const LLf=window.LDLift,ids=Object.keys(LD.EXALL),tm='TSS';
    LD.EX[tm]=[Object.assign({},LD.EXALL[ids[0]],{g:'A',s:3}),Object.assign({},LD.EXALL[ids[1]],{g:'A',s:3}),Object.assign({},LD.EXALL[ids[2]],{g:undefined,s:2})];
    {const L0=LD.EX[tm],a=L0.find(e=>e.g),other=Object.keys(LD.EXALL).find(id=>!L0.some(e=>e.id===id));
      const z={id:'sw1',date:t,type:tm,sets:{[a.id]:[{kg:10,reps:5}]},swap:{[a.id]:other}};
      const L=LD.liveList(tm,z),r=L.find(e=>e.id===other),back=L.find(e=>e.id===a.id);
      ok(r&&r.g===a.g&&r.s===Math.max(1,a.s-1),'replacement keeps the group and needs only the open sets');
      ok(back&&!back.g&&back.s===1,'the logged original stays as a closed entry outside the group');
      const last=L.map((e,i)=>e.g===a.g?i:-1).filter(i=>i>=0).pop();
      ok(LLf.isGroupLast(L,last)&&L[last].id!==a.id,'the partner still ends the group, so the rest timer starts');
      ok(LLf.finishCheck(z,L).total===L0.filter(e=>!e.opt).reduce((s,e)=>s+e.s,0),'set count stays the plan’s count after a swap');
      ok(/superset A/.test(LD.claudeExport()),'report 11: the Claude export names the superset group');}
    delete LD.EX[tm];}
  go('sumDone');LD.render();
  ok(/Strength B[^✓]*✓ · \d+ min · \d+ sets/.test(strip(view())),'Today says what was done: '+(strip(view()).match(/NOW.{0,160}/i)||[''])[0]);
  ok(!/<span><i aria-hidden="true">·<\/i><\/span>/.test(view()),'no lone separator in the headline');
  // a week before the plan is a logbook: names, trained time and counts, not "No plan yet / 0 / 0" (QA 8)
  {const keep=st.plan,P=window.LDPlan,nm=LD.add(LD.monday(t),7);
    st.plan={v:1,auto:true,sessions:{},week:P.DEFAULT.week.slice(),phases:[{from:nm,to:LD.add(nm,27),name:'Build 1',week:P.DEFAULT.week.slice()}],tests:{}};
    LD.ui.tab='cal';LD.ui.osw=LD.monday(t);LD.render();const v=strip(view());
    ok(LD.planFor(t).id==='NOPLAN','test setup: no plan this week');
    ok(/Before the plan/.test(v)&&/Strength B/.test(v),'past week shows what was trained: '+(v.match(/This week.{0,200}/)||[''])[0]);
    ok(/Trained/.test(v)&&/Sessions 1 \/ 1/.test(v),'week stats count the logged session');
    ok(/Edit focus/.test(v),'this week: focus can be edited');
    go('osWeekPrev');ok(!/Edit focus/.test(view()),'a past week: no Edit focus');
    ok(/No training logged/.test(view())&&!/No plan yet/.test(strip(view()).split('Week focus')[0]),'a past day without a log says so, not «No plan yet»');go('osWeekNow');
    go('osD',{t:'week',d:LD.monday(t)});ok(/No plan this week/.test(strip(view()))&&!/0\.0 h planned/.test(strip(view())),'week detail without "0.0 h planned"');
    go('osBack');st.plan=keep;LD.ui.osw=null;}
  // Claude import keeps the user's data
  LD.ui.tab='more';LD.render();
  const n0={s:st.sessions.length,b:st.bench.k5.length,w:Object.keys(st.weights).length};
  el('#cl-imp').value='```lifedash\n{"lifedash":1,"summary":"New block","plan":{"sessions":{"TEMPO":{"t":"Tempo run","k":"c","min":40,"tags":["hard"]},"FLEXB":{"t":"Flex block (Flex-Block)","k":"c","opt":1}},"phases":[{"from":"2027-01-04","to":"2027-01-31","name":"Build 1","week":["A","TEMPO","B","RUN_E","C","RIDE","REST"],"pm":["","RUN_E","","","","",""]}],"tests":{"2027-01-30":{"t":"5 km test","k":"c","tests":["k5"]}}}}\n```';
  go('clCheck');
  ok(/New session: Tempo run/.test(strip(view())),'import preview in plain words');
  ok(/Mon Strength A · Tue Tempo run/.test(strip(view())),'phase week with names, not codes');
  ok(/evenings: Tue Easy run/.test(strip(view())),'phase preview shows the evening sessions');
  ok(/New session: Flex block/.test(strip(view()))&&!/Flex-Block/.test(strip(view().replace(/<textarea[\s\S]*?<\/textarea>/g,''))),'names without the doubled translation');
  ok(/<textarea id="cl-imp"[^>]*>[^<]*Flex-Block/.test(view()),'pasted text stays in the field until it is applied');
  go('clApply');
  ok(LD.planFor('2027-01-05').id==='TEMPO','imported phase applies');
  ok(st.sessions.length===n0.s&&st.bench.k5.length===n0.b&&Object.keys(st.weights).length===n0.w,'import keeps sessions, tests and weights');
  ok((st.custom.sessions||{}).MOB,'own sessions kept');
  // watch activity ticks the planned session, undo with one tap
  {const realG=window.LDGarmin,dd=st.days[t]?JSON.parse(JSON.stringify(st.days[t])):null,sess=st.sessions.length;
   st.days[t]=Object.assign({},st.days[t],{plan:'RUN_E'});delete st.days[t].skip;delete st.days[t].unauto;
   window.LDGarmin={rows:()=>({[t]:{activities:[{id:991,type:'running',start:t+' 07:05:00',min:40}]}})};
   LD.ui.tab='today';LD.render();ok(/os-from/.test(view())&&/data-a="osUnwatch"/.test(view()),'a watch run ticks the planned run, marked "from watch"');
   go('osUnwatch',{d:t,id:'991'});LD.render();ok(!/os-from/.test(view())&&st.days[t].unauto['991'],'one tap undoes it');
   go('osRewatch');LD.render();ok(/os-from/.test(view())&&!st.days[t].unauto,'Undo in the toast puts the watch tick back (report 20)');
   go('osUnwatch',{d:t,id:'991'});go('osSheet',{t:'adjust',d:t});go('osAdj',{v:'orig'});ok(!(st.days[t]||{}).unauto,'«Original plan» brings it back too');st.days[t]=Object.assign({},st.days[t],{plan:'RUN_E'});
   window.LDGarmin={rows:()=>({[t]:{activities:[{id:993,type:'running',start:t+' 07:05:00',min:6}]}})};LD.render();
   ok(!/os-from/.test(view()),'a 6 min run does not tick a planned 45 min run (Audit 1 H3)');
   window.LDGarmin={rows:()=>({[t]:{activities:[{id:992,type:'cycling',start:t+' 07:05:00',min:60}]}})};delete st.days[t].unauto;LD.render();
   ok(!/os-from/.test(view())&&st.days[t].plan==='RUN_E','a ride does not tick a planned run and moves nothing');
   window.LDGarmin=realG;if(dd)st.days[t]=dd;else delete st.days[t];LD.render();}
  // report 08 «Easy Cap», 12/10 «Same Heartbeat»: the cap before an easy run, kept or not after, the curve in Progress
  {const realG=window.LDGarmin,dd=st.days[t]?JSON.parse(JSON.stringify(st.days[t])):null,R={},zb=[130,148,160,170,180];
   st.days[t]=Object.assign({},st.days[t],{plan:'RUN_E'});delete st.days[t].skip;delete st.days[t].unauto;delete st.days[t].mode;
   for(let i=1;i<=3;i++)R[LD.add(t,-7*i)]={activities:[{id:'e'+i,type:'running',start:LD.add(t,-7*i)+' 07:00:00',min:50,km:9+(8-i)*0.05,hr:145,hrz:[5,40,5,0,0],hrz_b:zb}]};
   window.LDGarmin={rows:()=>R};LD.ui.tab='prog';LD.render();
   ok(/3 of 6 easy runs collected/.test(strip(view())),'Progress: too few easy runs says how many');
   for(let i=4;i<=8;i++)R[LD.add(t,-7*i)]={activities:[{id:'e'+i,type:'running',start:LD.add(t,-7*i)+' 07:00:00',min:50,km:9+(8-i)*0.05,hr:145,hrz:[5,40,5,0,0],hrz_b:zb}]};
   LD.ui.tab='today';LD.render();
   ok(/Keep it under 148 bpm/.test(strip(view())),'easy run today: the cap before');
   R[t]={activities:[{id:'e0',type:'running',start:t+' 07:05:00',min:44,km:8.2,hr:150,hrz:[4,36,4,0,0],hrz_b:zb}]};LD.render();
   ok(/Easy kept\. 40 of 44 min under 148/.test(strip(view()))&&!/Keep it under/.test(strip(view())),'after: easy kept with the minutes: '+(strip(view()).match(/Easy kept.{0,40}|Not easy.{0,40}/)||[''])[0]);
   ok(/Same heartbeat: \d:\d\d \/km at 145 bpm · /.test(strip(LDOS.cardioDay(t))),'Training: today’s run on the same-heartbeat scale: '+(strip(LDOS.cardioDay(t)).match(/Same heartbeat.{0,80}/)||[''])[0]);
   LD.ui.tab='prog';LD.render();let v=strip(view());
   ok(/Am I getting fitter\?/.test(v)&&/At 145 bpm you run \d:\d\d \/km/.test(v)&&/faster since|faster than 8 weeks ago|Level/.test(v),'Progress: the same-heartbeat curve: '+(v.match(/At \d+ bpm.{0,90}/)||[''])[0]);
   ok(/Easy days kept easy · 4 weeks \d+ of \d+/.test(v),'Progress: easy days kept: '+(v.match(/Easy days kept.{0,40}/)||[''])[0]);
   ok(!/Treadmill runs/.test(v),'no treadmill block without treadmill runs');
   LD.ui.tab='today';R[t].activities[0].hrz=[4,20,16,4,0];LD.render();ok(/Not easy: 20 min above 148/.test(strip(view())),'after: not easy');
   st.days[t].plan='RUN_I';LD.render();ok(!/Keep it under|Easy kept|Not easy/.test(strip(view())),'a hard session gets no cap');
   window.LDGarmin=realG;if(dd)st.days[t]=dd;else delete st.days[t];LD.render();}
  // report «Belt Mode»: intervals on the treadmill. Speeds once, clock on Date.now(), ±0.2 per part, the run is saved, next time a suggestion
  {const dd=st.days[t]?JSON.parse(JSON.stringify(st.days[t])):null,kb=st.belt,BL=window.LDBelt;
   st.days[t]=Object.assign({},st.days[t],{plan:'RUN_I'});delete st.days[t].skip;delete st.days[t].mode;delete st.days[t].done;delete st.belt;
   LD.ui.tab='today';LD.render();ok(/data-a="beltOpen"/.test(view()),'interval run today: «Start on treadmill»');
   st.days[t].mode='easy';LD.render();ok(!/data-a="beltOpen"/.test(view()),'Easy instead: no treadmill mode');delete st.days[t].mode;
   st.days[t].plan='RUN_E';LD.render();ok(!/data-a="beltOpen"/.test(view()),'an easy run without intervals: no treadmill mode');st.days[t].plan='RUN_I';
   go('beltOpen',{d:t,k:'main'});ok(BL.view()==='setup'&&/Set your speeds once/.test(strip(el('#belt').innerHTML)),'first time: set the speeds once');
   el('#bl-easy').value='9.5';el('#bl-hard').value='30';el('#bl-jog').value='8,5';go('beltSave');ok(!st.belt||!st.belt.speeds,'a bad speed is not saved');
   el('#bl-hard').value='14';go('beltSave');ok(st.belt.speeds.easy===9.5&&st.belt.speeds.hard===14&&st.belt.speeds.jog===8.5&&BL.view()==='ready','speeds saved, ready to start');
   ok(/5 × 3 min hard 14\.0 \/ 2 min jog 8\.5/.test(strip(el('#belt').innerHTML)),'the parts with their speeds: '+strip(el('#belt').innerHTML).slice(0,160));
   go('beltGo');const R=BL.cur();ok(R&&R.t0&&BL.on()&&store['silas.life.v1.beltrun'],'running: clock kept on this device');
   ok(/Warm-up/.test(strip(el('#belt').innerHTML))&&/9\.5/.test(strip(el('#belt').innerHTML))&&/Next: hard · rep 1 14\.0/.test(strip(el('#belt').innerHTML)),'warm-up shows the speed and what comes next: '+strip(el('#belt').innerHTML).slice(0,120));
   R.t0-=(15*60+3*60+2*60+60)*1000;BL.tick();ok(R.reps[0]===14&&/Hard · Rep 2 of 5/.test(strip(el('#belt').innerHTML)),'by the clock: rep 2, rep 1 logged at 14.0');
   go('beltAdj',{v:'0.2'});ok(R.sp.hard===14.2&&/14\.2/.test(strip(el('#belt').innerHTML)),'+0.2 on a hard rep');
   go('beltPause');const p0=R.pause;ok(p0&&!/Hard · Rep 3/.test(strip(el('#belt').innerHTML)),'pause stops the clock');go('beltPause');ok(!R.pause,'resume');
   R.t0-=60*60*1000;BL.tick();ok(BL.view()==='end'&&/Done · 5 of 5 reps at 14\.0–14\.2/.test(strip(el('#belt').innerHTML))&&!BL.on(),'the end: reps and the question: '+strip(el('#belt').innerHTML).slice(0,80));
   go('beltFeel',{v:'more'});const lg=st.belt.log[t+'|main'];
   ok(lg&&lg.id==='RUN_I'&&lg.reps.length===5&&lg.reps[0]===14&&lg.reps[4]===14.2&&lg.feel==='more'&&!store['silas.life.v1.beltrun'],'saved in the log, the clock cleared: '+JSON.stringify(lg));
   ok(BL.sugText(BL.suggest(LD.add(t,7),'RUN_I'))==='Last time 5 × 14.0–14.2, you had more. Try 14.2.','next time: '+BL.sugText(BL.suggest(LD.add(t,7),'RUN_I')));
   go('beltOpen',{d:t,k:'main'});go('beltGo');BL.cur().t0-=(15*60+5*60+30)*1000;BL.tick();go('beltStop');ok(BL.on(),'Stop asks once');go('beltStop');
   ok(BL.view()==='end'&&/1 of 5 reps/.test(strip(el('#belt').innerHTML)),'stopped early: the reps run so far');go('beltFeel',{v:'much'});
   ok(BL.suggest(LD.add(t,7),'RUN_I').kmh===13.8,'too much: −0.2 from the lowest rep ('+BL.suggest(LD.add(t,7),'RUN_I').kmh+')');
   if(dd)st.days[t]=dd;else delete st.days[t];if(kb)st.belt=kb;else delete st.belt;LD.render();}
  // reports «Dry Slot» / «Outside or Zwift»: a card on the evening before (and the day), one tap indoors with Undo, never strength or tests, an old forecast says nothing
  {const RD=Date,[y,mo,da]=t.split('-').map(Number),nx=LD.add(t,1),B=window.LDBrief,wx0=B.wx,kd=JSON.stringify(st.days[nx]||null);
   global.Date=class extends RD{constructor(...a){if(a.length)super(...a);else super(y,mo-1,da,19,0);}static now(){return new RD(y,mo-1,da,19,0).getTime();}};
   const mkW=(fill)=>{const time=[],tt=[],pp=[],cc=[];[t,nx].forEach(d=>{for(let h=0;h<24;h++){const v=fill(h);time.push(d+'T'+String(h).padStart(2,'0')+':00');tt.push(v[0]);pp.push(v[1]);cc.push(v[2]);}});
     return {hourly:{time,temperature_2m:tt,precipitation_probability:pp,weather_code:cc},daily:{time:[t,nx],sunrise:[t+'T08:10',nx+'T08:10'],sunset:[t+'T16:50',nx+'T16:50'],temperature_2m_max:[1,1],temperature_2m_min:[-5,-5],precipitation_probability_max:[10,10],weather_code:[3,3]}};};
   let W=mkW(()=>[-4,10,3]),at=Date.now();B.wx=()=>({at:at,d:W});
   const card=()=>{LD.ui.tab='today';LD.ui.osSheet=null;LD.render();return (view().match(/<section class="os-wxc"[\s\S]*?<\/section>/)||[''])[0];};
   st.days[nx]={plan:'RUN_I',at:'06:00'};
   ok(/Tomorrow 06:00 · Run intervals: −4°\./.test(strip(card()))&&/Treadmill instead/.test(card()),'evening before: the card with the reason: '+strip(card()));
   go('osWxIn',{d:nx,k:'main'});ok(st.days[nx].where==='in'&&!card()&&st.days[nx].plan==='RUN_I'&&st.days[nx].at==='06:00','one tap: the same session indoors, nothing else changed');
   go('osUndo');ok(!st.days[nx].where&&!!card(),'Undo brings the card back');
   go('osWxOut',{d:nx,k:'main'});ok(st.days[nx].where==='out'&&!card(),'«Go anyway» hides the card');delete st.days[nx].where;
   at=Date.now()-7*3600e3;ok(!card(),'a forecast older than 6 h: no card');at=Date.now();
   W=mkW(()=>[5,20,3]);ok(!card(),'mild and dry: no card');W=mkW(()=>[-4,10,3]);
   st.days[nx]={plan:'A',at:'06:00'};ok(!card(),'strength: never');
   {const tid=Object.keys(LD.PT).find(k=>LD.PT[k].k==='c'&&LDPlan.sport(k,LD.PT[k])==='run'&&LDPlan.tagsOf(k,LD.PT[k]).indexOf('test')>=0);
    if(tid){st.days[nx]={plan:tid,at:'06:00'};ok(!card(),'test day ('+tid+'): never');}
    else{st.plan.tests=st.plan.tests||{};const kt=st.plan.tests[nx];st.plan.tests[nx]={t:'5 km test run',k:'c',d:'5 km all out',tests:['k5']};st.days[nx]={at:'06:00'};
      const s0=LDOS.slots(nx)[0];ok(s0&&/test/i.test(s0.p.t)&&!card(),'test day: never ('+(s0&&s0.p.id)+')');if(kt)st.plan.tests[nx]=kt;else delete st.plan.tests[nx];}}
   st.days[nx]={plan:'RUN_I',at:'06:00',mode:'travel'};ok(!card(),'on the road: no card');
   st.days[nx]={plan:'RIDE',at:'17:00'};W=mkW(()=>[6,10,2]);ok(/Tomorrow 17:00 · .*dark from 16:50/.test(strip(card()))&&/Zwift instead/.test(card()),'a ride after sunset: Zwift: '+strip(card()));
   go('osWxIn',{d:nx,k:'main'});LD.ui.tab='today';LD.render();ok(st.days[nx].where==='in','ride on Zwift');
   global.Date=class extends RD{constructor(...a){if(a.length)super(...a);else super(y,mo-1,da,17,0);}static now(){return new RD(y,mo-1,da,17,0).getTime();}};
   W=mkW(()=>[-4,10,3]);at=Date.now();ok(!card(),'17:00: no card for tomorrow yet');
   global.Date=RD;B.wx=wx0;if(kd==='null')delete st.days[nx];else st.days[nx]=JSON.parse(kd);LD.render();}
  // traffic light → plan: one tap, existing mode, Undo
  {const kept=JSON.stringify(st.days[t]||null);st.days[t]=Object.assign({},st.days[t]);delete st.days[t].mode;delete st.days[t].skip;
   const m0=LDOS.weekStats(LD.monday(t)).mins;
   go('osAmpel',{v:'easy'});ok(st.days[t].mode==='easy','Easy sets the existing mode for today');
   if(LD.planFor(t).k!=='r')ok(LDOS.weekStats(LD.monday(t)).mins!==m0||LDOS.slots(t)[0].p.min===40,'Easy changes the planned minutes of the week (T4): '+m0+' → '+LDOS.weekStats(LD.monday(t)).mins);
   go('osUndo');ok(!(st.days[t]||{}).mode,'Undo takes the mode back');
   go('osAmpel',{v:'short'});ok(st.days[t].mode==='short','Short sets the short mode');go('osUndo');
   go('osAmpel',{v:'rest'});ok(LD.ui.osSheet&&LD.ui.osSheet.t==='rebal','Rest opens the usual preview, nothing moves yet');LD.ui.osSheet=null;
   if(kept==='null')delete st.days[t];else st.days[t]=JSON.parse(kept);}
  {const A=LDAmpel,realF=A.verdict,realG=window.LDGarmin;window.LDGarmin={rows:()=>({[t]:{hrv:50,rhr:50,sleep_h:7}})};
   /* the verdict of the day (js/ampel.js): red = back off (night and week low), yellow = sliding, green = go */
   const VV={red:'back',yellow:'slide',green:'go'},VA={back:'red',slide:'yellow',go:'green',night:'yellow'};
   const setV=c=>{A.verdict=c==null?realF:()=>{const v=VV[c]||c;return {v:v,a:VA[v],night:v==='back'||v==='night'?'red':'green',trend:{n:7,of:7,low:v==='back'||v==='slide'},why:v==='back'?'hrv':v==='slide'?'trend':null};};};
   const dd=Object.assign({},st.days[t]);delete st.days[t];
   ['red','yellow'].forEach(c=>{setV(c);LD.ui.tab='today';LD.render();const v=strip(view());
     ok(c==='red'?/Easy/.test(v)&&/Rest/.test(v)&&/data-a="osAmpel"/.test(view()):/Short/.test(v)&&/data-a="osAmpel" data-v="short"/.test(view())&&!/data-v="rest"/.test(view()),c+' light offers the right buttons');
     /* Audit 2 #11: the offer sits in the Now card, Start is no longer the gold button there; offered once */
     const nb=(view().match(/<section class="os-nowb"[\s\S]*?<\/section>/)||[''])[0];
     if(/data-a="nav" data-id="train"/.test(nb)){ok(/data-a="osAmpel"/.test(nb),c+': offer in the Now card');ok(!/class="btn os-go" data-a="nav"/.test(nb),c+': Start steps back');
       ok((view().match(/data-a="osAmpel" data-v="(easy|short)"/g)||[]).length===1,c+': offered once');}});
   setV('green');LD.render();ok(!/data-a="osAmpel"/.test(view()),'green offers nothing');
   // 50 agents #04: a chosen mode can be turned off in one tap
   setV('red');LD.render();{const kk=(view().match(/data-a="osAmpel" data-v="easy" data-k="(\w+)"/)||[])[1];
    if(kk){go('osAmpel',{v:'easy',k:kk});const off=(view().match(/data-a="osModeOff" data-k="(\w+)"/)||[])[1];ok(off===kk,'mode on: «Turn off» offered');
     go('osModeOff',{k:kk});ok(!(kk==='pm'?st.days[t].modePm:st.days[t].mode),'«Turn off» takes the mode back');}}
   setV('green');LD.render();
   // Audit 1 H4: only yesterday's values (watch not synced yet): no verdict, no offer
   setV('red');window.LDGarmin={rows:()=>({[LD.add(t,-1)]:{hrv:50,rhr:50,sleep_h:7}})};LD.render();
   ok(/Waiting for last night’s data/.test(strip(view()))&&!/data-a="osAmpel"/.test(view())&&!/Back off/.test(strip(view())),'yesterday only: waiting, no traffic light, no offer');
   // M14: today only sleep → says what is missing, not «after 14 days»
   setV(null);window.LDGarmin={rows:()=>({[t]:{sleep_h:7.2,sleep_score:75}})};LD.render();
   ok(/HRV and resting HR missing today/.test(strip(view()))&&!/after 14 days/.test(strip(view())),'missing values are named: '+(strip(view()).match(/.{0,30}missing.{0,30}/)||[''])[0]);
   // T7: green, but feeling 2/10 → yellow with the offer; the check-in can be opened again to correct it
   setV('green');window.LDGarmin={rows:()=>({[t]:{hrv:50,rhr:50,sleep_h:7}})};st.checkins=st.checkins||{};const ci0=st.checkins[t];st.checkins[t]={feel:2,note:'',sick:false};LD.render();
   ok(/data-a="osAmpel" data-v="short"/.test(view()),'feeling 2/10 is not green');
   ok(/data-a="osCiOpen">Feeling 2\/10/.test(view()),'the saved check-in can be opened again');
   if(ci0)st.checkins[t]=ci0;else delete st.checkins[t];
   setV(null);window.LDGarmin=realG;if(Object.keys(dd).length)st.days[t]=dd;LD.ui.tab='more';LD.render();}
  // report 06: no readiness number any more; the verdict needs the 14-day baseline, the HRV dial and the detail page show no score
  {const realG=window.LDGarmin,ci0=(st.checkins||{})[t];if(st.checkins)delete st.checkins[t];
   const mk=n=>{const r={};for(let i=1;i<=n;i++)r[LD.add(t,-i)]={hrv:40+(i%3),rhr:60-(i%2)};r[t]={hrv:80,rhr:45};return r;};
   window.LDGarmin={rows:()=>mk(3)};ok(LDOS.verdictFor({hrv:80,rhr:45},t)===null,'3 days of data: no verdict');
   window.LDGarmin={rows:()=>mk(20)};const full=LDOS.verdictFor({hrv:80,rhr:45},t);
   ok(full&&full.v==='go'&&full.trend.n===7,'20 days of data: a verdict with its nights ('+JSON.stringify(full&&full.v)+')');
   LD.ui.tab='today';LD.render();const v=strip(view());
   ok(!/Readiness/.test(v)&&/HRV · 7 days/.test(v)&&/Based on 7 of 7 nights/.test(v),'Today: no readiness, the HRV dial and the nights behind the verdict');
   go('osD',{t:'rd'});const dv=strip(view());ok(/Today · Recovery/.test(dv)&&!/of 100/.test(dv)&&/start values/.test(dv),'detail page: verdict, no score, start values named');go('osBack');
   LD.ui.tab='more';window.LDGarmin=realG;if(ci0)st.checkins[t]=ci0;}
  // 50 agents #04/#07: a skipped morning session without an evening one shows no full log in Training, only «Log anyway»
  {let d=null;for(let i=1;i<14&&!d;i++){const q=LD.add(t,i);if(LD.planFor(q).k==='s'&&!LDOS.slots(q).some(x=>x.key==='pm'))d=q;}
   if(d){const keep=JSON.stringify(st.days[d]||null);st.days[d]=Object.assign({},st.days[d]||{},{skip:true});
    const tab=LD.ui.tab,dt=LD.ui.date,tm=LD.ui.tmode;LD.ui.tab='train';LD.ui.date=d;LD.ui.tmode='day';LD.render();const v=strip(view());
    ok(/is skipped/.test(v)&&/Log anyway/.test(v)&&/Skipped:/.test(v),'skipped day: Training says so and offers «Log anyway»');
    ok(!/data-a="setOk"/.test(view()),'skipped day: no set rows');
    if(keep==='null')delete st.days[d];else st.days[d]=JSON.parse(keep);LD.ui.tab=tab;LD.ui.date=dt;LD.ui.tmode=tm;LD.render();}
   else ok(true,'no strength day in the next 2 weeks (skip test not run)');}
  // 50 agents #05: a day set by the Claude import drops its skip / move, and the other side of the move goes back
  {const d1=LD.add(t,20),d2=LD.add(t,21),k1=JSON.stringify(st.days[d1]||null),k2=JSON.stringify(st.days[d2]||null),id=LD.planFor(d2).id||'REST';
   st.days[d1]={skip:true,why:'moved',movedTo:d2};st.days[d2]={plan:id,movedFrom:d1};
   el('#cl-imp').value='```lifedash\n{"lifedash":1,"summary":"day","days":{"'+d2+'":"'+id+'"}}\n```';go('clCheck');go('clApply');
   ok(!st.days[d1].skip&&!st.days[d1].movedTo,'source day of the move is back');
   ok(st.days[d2].plan===id&&!st.days[d2].movedFrom,'target day keeps the imported session, no move link');
   if(k1==='null')delete st.days[d1];else st.days[d1]=JSON.parse(k1);if(k2==='null')delete st.days[d2];else st.days[d2]=JSON.parse(k2);}
  // 50 agents #01: the Now card shows the shortened minutes and the mode
  {const dd=JSON.stringify(st.days[t]||null),tab=LD.ui.tab,main=LDOS.slots(t).find(x=>x.key==='main');
   if(main&&main.p.k!=='r'&&!LDOS.slots(t).some(x=>x.key==='pm')){st.days[t]=Object.assign({},st.days[t]||{},{mode:'easy',done:null});LD.ui.tab='today';LD.render();
    const nb=strip((view().match(/<section class="os-nowb"[\s\S]*?<\/section>/)||[''])[0]);
    ok(!/Tonight/.test(nb)?/40 min/.test(nb)&&/Easy/.test(nb):true,'Now card: Easy with 40 min: '+nb.slice(0,160));}
   else ok(true,'no single main session today (Now test not run)');
   if(dd==='null')delete st.days[t];else st.days[t]=JSON.parse(dd);LD.ui.tab=tab;LD.render();}
  // 50 agents #04: an Easy cardio day shows the Easy text instead of the planned steps; #24: a failed weather load is said
  {let d=null;for(let i=1;i<14&&!d;i++){const q=LD.add(t,i);if(LD.planFor(q).k==='c')d=q;}
   if(d){const keep=JSON.stringify(st.days[d]||null);st.days[d]=Object.assign({},st.days[d]||{},{mode:'easy'});
    const h=strip(LDOS.cardioDay(d));ok(/Easy/.test(h)&&/30 min easy Zone 2/.test(h)&&!/The session/.test(h),'Easy cardio day: mode text, no steps');
    if(keep==='null')delete st.days[d];else st.days[d]=JSON.parse(keep);}
   const B=window.LDBrief,wi=B&&B.weatherInfo;if(B){B.weatherInfo=()=>({fail:1});const tab=LD.ui.tab;LD.ui.tab='today';LD.render();
    ok(/Weather unavailable/.test(strip(view())),'failed weather load is said on Today');B.weatherInfo=wi;LD.ui.tab=tab;LD.render();}}
  // 50 agents #13: a kg/lb slip is no new record in the summary or PR list
  {const id=Object.keys(LD.EXALL).find(k=>!LD.EXALL[k].bw&&!LD.EXALL[k].sec),n0=st.sessions.length;
   [[-9,40],[-6,42],[-3,44],[0,100]].forEach(([o,kg],i)=>st.sessions.push({id:'e1t'+i,date:LD.add(t,o),type:'A',sets:{[id]:[{kg:kg,reps:5}]}}));
   const g=LD.e1Good(id).map(e=>e.date);ok(g.indexOf(t)<0&&g.indexOf(LD.add(t,-3))>=0,'e1RM slip of today is left out of records');
   st.sessions.splice(n0);}
  // weight target band: import, chart, Today quick input
  el('#cl-imp').value='```lifedash\n{"lifedash":1,"summary":"rate","goals":{"weightRate":[1.2,0.8]}}\n```';
  go('clCheck');ok(/Weight target: 0\.8 to 1\.2 kg per month/.test(strip(view())),'import preview names the weight target');
  go('clApply');ok(st.settings.wrMin===0.8&&st.settings.wrMax===1.2,'weightRate is stored sorted');
  st.weights[LD.add(t,-20)]=78;st.weights[LD.add(t,-2)]=78.6;LD.ui.tab='prog';LD.render();ok(/target band/i.test(view())&&!/NaN|undefined/.test(strip(view())),'chart shows the band');
  {const bw=Object.keys(LD.EXALL).find(id=>LD.EXALL[id].bw&&!LD.EXALL[id].sec);
    if(bw){st.sessions.push({id:'bwt1',date:LD.add(t,-9),type:'B',sets:{[bw]:[{kg:null,reps:6}]}},{id:'bwt2',date:LD.add(t,-5),type:'B',sets:{[bw]:[{kg:10,reps:8}]}});LD.render();
      ok(/best reps per session/.test(view()),'M13: body-weight lifts show in Progress');
      st.sessions=st.sessions.filter(z=>z.id!=='bwt1'&&z.id!=='bwt2');LD.render();}}
  st.settings.wrMin=null;st.settings.wrMax=null;LD.render();ok(!/shaded: target band/.test(view()),'no rate = no band');
  const wq=()=>{st.weights={};st.settings.wDismiss=null;LD.ui.tab='today';LD.render();return /os-wq/.test(view());};
  {const real=Date;global.Date=class extends real{constructor(...a){a.length?super(...a):super(real.now());}getHours(){return 8;}};
   ok(wq(),'morning without a weight this week: quick input');go('osWSkip');ok(!/os-wq/.test(view()),'quick input can be dismissed');
   st.settings.wDismiss=null;st.weights[t]=80;LD.render();ok(!/os-wq/.test(view()),'no quick input once this week has a weight');global.Date=real;}
  // workouts to watch and Zwift (Spec 3): off by default, switch in Settings, preview of wk, one line per session
  {LD.ui.tab='more';LD.render();ok(/Workouts to watch and Zwift/.test(strip(view()))&&!/data-chg="wko"[^>]*checked/.test(view()),'workouts: off by default');
   el('#cl-imp').value='```lifedash\n{"lifedash":1,"summary":"wk","plan":{"sessions":{"ZW_T":{"t":"Zwift tempo","k":"c","wk":[{"min":10,"lo":50,"u":"ftp"},{"rep":3,"steps":[{"min":5,"lo":90,"u":"ftp"}]}]}}}}\n```';
   go('clCheck');ok(/workout for watch\/Zwift: 2 steps · 25 min/.test(strip(view())),'import preview names the workout: '+(strip(view()).match(/New session: Zwift.{0,80}/)||[''])[0]);
   go('clApply');ok(st.plan.sessions.ZW_T&&st.plan.sessions.ZW_T.wk.length===2,'wk stored in the plan');
   const dd=st.days[t]?JSON.parse(JSON.stringify(st.days[t])):null;st.days[t]=Object.assign({},st.days[t],{plan:'ZW_T'});delete st.days[t].skip;delete st.days[t].mode;
   LD.ui.tab='today';LD.render();ok(!/os-wko/.test(view()),'off: no line at the session');
   LD.CHG.wko({dataset:{k:'ride'},checked:true});ok(st.settings.wko.ride===true&&st.settings.wko.run===false,'switch on rides only');
   LD.ui.tab='today';LD.render();ok(/os-wko wait/.test(view())&&/Waiting/.test(strip(view())),'on: the session says Waiting');
   ok(!/on your watch/i.test(strip(view())),'never claims «on your watch»');
   st.plan.sessions.ZW_T.wk=[{min:10,lo:80,u:'lthr'}];LD.render();ok(/Not sent: step 1 has a heart-rate target/.test(strip(view())),'the reason at the session');
   LD.ui.tab='more';LD.render();ok(/data-chg="wko" data-k="ride" checked/.test(view()),'Settings shows the switch on');
   LD.CHG.wko({dataset:{k:'ride'},checked:false});delete st.plan.sessions.ZW_T;if(dd)st.days[t]=dd;else delete st.days[t];LD.render();}
  // aptitude test Bern (js/exam.js): off by default, switch in Settings, card on Today, page with results, no points
  {LD.ui.tab='more';LD.render();ok(/Aptitude test/.test(strip(view()))&&!/data-chg="examOn" checked/.test(view()),'aptitude test: off by default in Settings');
   LD.ui.tab='today';LD.render();ok(!/data-t="exam"/.test(view()),'off: no card on Today');
   LD.CHG.examOn({checked:true});ok(st.exam&&st.exam.on===true,'switched on in the private state');
   LD.ui.tab='today';LD.render();ok(/Register by 15 Feb · 55 days/.test(strip(view())),'Today: countdown to the deadline: '+(strip(view()).match(/Aptitude test.{0,80}/)||[''])[0]);
   go('osD',{t:'exam'});const pg=strip(view());ok(/136 days to the test/.test(pg)&&/Wiener Koordinationsparcours/.test(pg)&&/Berner Ballparcours/.test(pg)&&/Reasoning test/.test(pg),'test page with countdown and all parts');
   ok(!/undefined|NaN/.test(pg),'test page has no undefined/NaN');{const yr=pg.slice(pg.indexOf('Your results'),pg.lastIndexOf('Points'));ok(/No points here/.test(pg)&&yr.length>100&&!/point|grade/i.test(yr),'no points or grades at the results');}
   const G=window.LDGarmin,rw=G.rawRows();G.useRows(Object.assign({},rw,{'2026-12-21':{curves:{pace:{all:{x:[1000,2000],v:[200,431.4],d:['2026-12-01','2026-12-02']}}}}}));LD.render();
   ok(/2000 m run 7:11 from watch/.test(strip(view()))&&/Fastest 2000 m inside any run \(2 Dec\)/.test(strip(view())),'no own 2000 m: the watch best, marked from watch: '+(strip(view()).match(/2000 m run.{0,60}/)||[''])[0]);
   el('#ex-d-run2000').value=t;el('#ex-v-run2000').value='7.45';go('examAdd',{k:'run2000'});ok(!Object.keys(st.exam.res||{}).length,'a time without a colon below the range is refused');
   el('#ex-v-run2000').value='7:45';go('examAdd',{k:'run2000'});const ids=Object.keys(st.exam.res);ok(ids.length===1&&st.exam.res[ids[0]].v===465&&st.exam.res[ids[0]].d===t,'2000 m saved: '+JSON.stringify(st.exam.res));
   ok(/2000 m run 7:45/.test(strip(view()))&&!/from watch/.test(strip(view())),'own result comes before the faster watch best, not marked from watch');G.useRows(rw);
   el('#ex-d-wkp').value=LD.add(t,1);el('#ex-v-wkp').value='38.4';go('examAdd',{k:'wkp'});ok(Object.keys(st.exam.res).length===1,'a future date is refused');
   go('examDel',{id:ids[0]});ok(!st.exam.res[ids[0]],'result deleted');go('examUndo');ok(st.exam.res[ids[0]]&&st.exam.res[ids[0]].v===465,'Undo brings it back');
   LD.CHG.examReg({checked:true});ok(st.exam.reg===t,'registered tick with the day');LD.ui.osD=null;LD.ui.tab='today';LD.render();ok(/Registered ✓ · test in 136 days/.test(strip(view())),'Today after registering');
   LD.CHG.examOn({checked:false});LD.render();ok(!/data-t="exam"/.test(view())&&st.exam.res[ids[0]],'switched off: card gone, results kept');delete st.exam;LD.ui.tab='more';LD.render();}
  // Reset all data: the fresh state has a plan at once (no reload needed), Training renders, Undo brings the data back
  ok(/Last backup file: /.test(strip(view())),'Settings says when the last backup file was made (50 agents #29)');
  {const n=LD.state.sessions.length;LD.ui.tab='more';LD.render();go('reset');go('reset');
   ok(LD.state.plan&&Array.isArray(LD.state.plan.week)&&LD.state.sessions.length===0,'reset: empty data with a plan');
   ok(!LD.state.plan.auto,'reset: the built-in plan is a chosen plan, the first logged session does not replace it (50 agents #30)');
   LD.ui.tab='train';LD.render();ok(view().length>500&&!/undefined|NaN/.test(strip(view())),'Training renders after reset');
   go('undoReplace');ok(LD.state.sessions.length===n,'undo after reset');}
}catch(e){ok(false,'exception '+e.stack);}
console.log(pass+' passed, '+fail+' failed');
process.exit(fail?1:0);
