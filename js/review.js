/* Week review and body weight as pure functions: no DOM, no app state. Loaded before os.js (window.LDReview) and by the node tests.
   Input is plain data that js/os.js collects; the same code makes the screen and the text for Claude. */
(function(root){
'use strict';
const num=v=>(v==null||v===''||isNaN(+v))?null:+v;
const mean=a=>a.length?a.reduce((x,y)=>x+y,0)/a.length:null;
const r1=v=>v==null?null:Math.round(v*10)/10;
const add=(s,n)=>{const d=new Date(s+'T12:00:00');d.setDate(d.getDate()+n);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const diff=(a,b)=>Math.round((new Date(b+'T12:00:00')-new Date(a+'T12:00:00'))/864e5);
const monday=s=>{const d=new Date(s+'T12:00:00');return add(s,-((d.getDay()+6)%7));};
const isoWeek=s=>{const d=new Date(s+'T12:00:00');d.setDate(d.getDate()+3-(d.getDay()+6)%7);const w1=new Date(d.getFullYear(),0,4);return 1+Math.round(((d-w1)/864e5-3+(w1.getDay()+6)%7)/7);};
/* the ISO year of a week's Monday: the key of a stored review, "2026-W52" */
const weekKey=m=>{const d=new Date(m+'T12:00:00');d.setDate(d.getDate()+3);return d.getFullYear()+'-W'+String(isoWeek(m)).padStart(2,'0');};
const WD=['Mo','Di','Mi','Do','Fr','Sa','So'];

/* ---------- body weight ---------- */
/* weights: {date: kg}. Each weigh-in with the average of the 7 days up to it */
function weightSeries(weights){
  const ks=Object.keys(weights||{}).filter(k=>num(weights[k])!=null).sort();
  return ks.map(k=>{const lo=add(k,-6);return {d:k,v:+weights[k],avg:mean(ks.filter(x=>x>=lo&&x<=k).map(x=>+weights[x]))};});
}
/* average per calendar week (Monday), oldest first */
function weekAverages(weights){
  const by={};
  Object.keys(weights||{}).forEach(k=>{if(num(weights[k])==null)return;(by[monday(k)]=by[monday(k)]||[]).push(+weights[k]);});
  return Object.keys(by).sort().map(m=>({m:m,avg:mean(by[m]),n:by[m].length}));
}
/* The target band: from the 7-day average at `from` (the start of the visible range), min..max kg per month (30.44 days).
   Returns null without a rate or without data. {from,kg0,lo:[{d,v}],hi:[{d,v}]} for the first and last day of the range. */
function targetBand(series,rate,from,to){
  if(!Array.isArray(rate)||rate.length!==2||num(rate[0])==null||num(rate[1])==null||!series.length)return null;
  const a=Math.min(+rate[0],+rate[1]),b=Math.max(+rate[0],+rate[1]);
  const p=series.find(s=>s.d>=from)||series[0],kg0=p.avg,d0=p.d,n=Math.max(1,diff(d0,to));
  const at=(r,d)=>kg0+r*diff(d0,d)/30.44;
  return {from:d0,to:to,kg0:kg0,lo:[{d:d0,v:kg0},{d:to,v:at(a,to)}],hi:[{d:d0,v:kg0},{d:to,v:at(b,to)}],n:n};
}
/* change per month over the last `days` days from the 7-day averages; null with fewer than 2 weigh-ins in the window */
function ratePerMonth(series,days){
  if(series.length<2)return null;
  const last=series[series.length-1],lo=add(last.d,-(days||28)),first=series.find(s=>s.d>=lo);
  if(!first||diff(first.d,last.d)<14)return null; /* two weighings 3 days apart are no monthly rate (50 agents #17) */
  return (last.avg-first.avg)/diff(first.d,last.d)*30.44;
}
/* "Weight this week": nothing in this ISO week yet? */
const hasWeightThisWeek=(weights,t)=>{const m=monday(t);for(let i=0;i<7;i++){if(num((weights||{})[add(m,i)])!=null)return true;}return false;};

/* ---------- week review ---------- */
/* inp: {mon, today,
     days:[{d, slots:[{code, plannedCode, state:'done'|'missed'|'open'|'skipped'|'moved', opt, to, from}]}]
       (state of each planned session; open = still to come; moved = moved away to day `to` (Mo/Di …); from = moved in from that day)
     mins:{Strength,Run,Ride,Other}  minutes of what was done
     rows:{date:{sleep_h,hrv}} · hrvBase:{mean}|null · ampel:{date:'green'|'yellow'|'red'|'sick'} · weights:{date:kg} · checkins:{date:{feel}} } */
function weekReview(inp){
  const days=inp.days||[],all=[];
  days.forEach(x=>(x.slots||[]).forEach(s=>all.push(Object.assign({d:x.d},s))));
  /* same count as the week stats on Plan: an optional session that was done counts as planned and done.
     state 'moved' (the day a session was moved away from) counts nowhere: the session counts on the day it moved to */
  const main=all.filter(s=>s.state!=='moved'&&(!s.opt||s.state==='done'));
  const swapped=all.filter(s=>s.plannedCode&&s.code&&s.plannedCode!==s.code&&s.state==='done'&&!s.from).length;
  const moved=all.filter(s=>s.state==='moved').length;
  const R={
    planned:main.length,
    done:main.filter(s=>s.state==='done').length,
    swapped:swapped,
    skipped:main.filter(s=>s.state==='skipped'||s.state==='missed').length,
    open:main.filter(s=>s.state==='open').length,
    optDone:all.filter(s=>s.opt&&s.state==='done').length,
    moved:moved
  };
  const m=inp.mins||{};R.mins={Strength:m.Strength||0,Run:m.Run||0,Ride:m.Ride||0,Other:m.Other||0};
  R.mins.total=R.mins.Strength+R.mins.Run+R.mins.Ride+R.mins.Other;
  const dates=days.map(x=>x.d),rows=inp.rows||{};
  const sl=dates.map(d=>num((rows[d]||{}).sleep_h)).filter(v=>v!=null),hv=dates.map(d=>num((rows[d]||{}).hrv)).filter(v=>v!=null);
  R.sleepAvg=sl.length?r1(mean(sl)):null;R.sleepN=sl.length;
  R.hrvAvg=hv.length?Math.round(mean(hv)):null;
  const hb=inp.hrvBase&&num(inp.hrvBase.mean);
  R.hrvBase=hb!=null?Math.round(hb):null;
  R.hrvPct=R.hrvAvg!=null&&hb?Math.round((R.hrvAvg-hb)/hb*100):null;
  R.ampel={green:0,yellow:0,red:0,sick:0};
  dates.forEach(d=>{const a=(inp.ampel||{})[d];if(a&&R.ampel[a]!=null)R.ampel[a]++;});
  R.ampelN=R.ampel.green+R.ampel.yellow+R.ampel.red+R.ampel.sick;
  const w=inp.weights||{},cur=dates.map(d=>num(w[d])).filter(v=>v!=null),prevD=dates.map(d=>add(d,-7)),prev=prevD.map(d=>num(w[d])).filter(v=>v!=null);
  R.weight=cur.length?r1(mean(cur)):null;R.weightPrev=prev.length?r1(mean(prev)):null;
  R.weightDelta=cur.length&&prev.length?r1(mean(cur)-mean(prev)):null;
  const fe=dates.map(d=>num(((inp.checkins||{})[d]||{}).feel)).filter(v=>v!=null);
  R.feelAvg=fe.length?r1(mean(fe)):null;R.feelN=fe.length;
  R.line=trainingLine(days);
  return R;
}
/* "Mo UK ✓ · Di OA ✓ · Mi OB ✓ (statt UK) · Do Z2 ✗" – rest days and optional sessions that were not done stay out */
function trainingLine(days){
  const out=[];
  (days||[]).forEach((x,i)=>(x.slots||[]).forEach(s=>{
    if(s.opt&&s.state!=='done')return;
    if(s.state==='moved'){out.push(WD[i]+' '+(s.plannedCode||s.code||'?')+' → '+(s.to||'?'));return;}
    const sw=s.plannedCode&&s.code&&s.plannedCode!==s.code&&!s.from;
    const mark=s.state==='done'?'✓':s.state==='open'?'–':'✗';
    out.push(WD[i]+' '+(s.code||s.plannedCode||'?')+' '+mark+(s.from?' (von '+s.from+')':'')+(sw?' (statt '+s.plannedCode+')':''));
  }));
  return out.join(' · ');
}
/* "14.–20.12." or "30.11.–6.12." */
function rangeLabel(m){
  const e=add(m,6),a=new Date(m+'T12:00:00'),b=new Date(e+'T12:00:00');
  return a.getMonth()===b.getMonth()?a.getDate()+'.–'+b.getDate()+'.'+(b.getMonth()+1)+'.':a.getDate()+'.'+(a.getMonth()+1)+'.–'+b.getDate()+'.'+(b.getMonth()+1)+'.';
}
const de1=v=>String(v).replace('.',',');
const hmTxt=min=>{const h=Math.floor(min/60),m=Math.round(min%60);return h+':'+String(m).padStart(2,'0')+' h';};
/* the German text for Claude: one row of the check-in table of the training log, then 3–5 lines of figures */
function reviewText(mon,R,saved){
  const s=saved||{},cell=v=>String(v==null?'':v).replace(/\|/g,'/').replace(/\s*\n\s*/g,' ').trim();
  const row='| '+rangeLabel(mon)+' | '+cell(s.note)+' | '+cell(s.good)+' | '+cell(s.change)+' | '+cell(R.line)+' |  |';
  const L=[];
  L.push('Einheiten: '+R.done+' von '+R.planned+' geplanten gemacht'+(R.swapped?', '+R.swapped+' getauscht':'')+(R.skipped?', '+R.skipped+' ausgelassen':'')+(R.optDone?', davon '+R.optDone+' optional':'')+'. Zeit '+hmTxt(R.mins.total)+(R.mins.total?' (Kraft '+Math.round(R.mins.Strength)+' · Lauf '+Math.round(R.mins.Run)+' · Rad '+Math.round(R.mins.Ride)+(R.mins.Other?' · Sonstiges '+Math.round(R.mins.Other):'')+' min).':'.'));
  const rec=[];
  if(R.sleepAvg!=null)rec.push('Schlaf Ø '+de1(R.sleepAvg)+' h');
  if(R.hrvAvg!=null)rec.push('HRV Ø '+R.hrvAvg+' ms'+(R.hrvPct!=null?' ('+(R.hrvPct>=0?'+':'')+R.hrvPct+' % zur Baseline '+R.hrvBase+')':''));
  if(rec.length)L.push(rec.join(' · ')+'.');
  if(R.ampelN)L.push('Ampel: '+R.ampel.green+' grün · '+R.ampel.yellow+' gelb · '+R.ampel.red+' rot'+(R.ampel.sick?' · '+R.ampel.sick+' krank':'')+'.');
  const bd=[];
  if(R.weight!=null)bd.push('Gewicht Ø '+de1(R.weight)+' kg'+(R.weightDelta!=null?' ('+(R.weightDelta>=0?'+':'')+de1(R.weightDelta)+' kg zur Vorwoche)':''));
  if(R.feelAvg!=null)bd.push('Check-in Ø '+de1(R.feelAvg)+'/10');
  if(bd.length)L.push(bd.join(' · ')+'.');
  return row+'\n\n'+L.join('\n');
}

const API={weekKey:weekKey,rangeLabel:rangeLabel,weightSeries:weightSeries,weekAverages:weekAverages,targetBand:targetBand,ratePerMonth:ratePerMonth,hasWeightThisWeek:hasWeightThisWeek,weekReview:weekReview,trainingLine:trainingLine,reviewText:reviewText};
root.LDReview=API;
if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window!=='undefined'?window:globalThis);
