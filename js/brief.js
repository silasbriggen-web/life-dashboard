/* Morning brief on Today: regional weather (Open-Meteo, live), SRF news and sport, new studies,
   and what training comes today and tomorrow. News come from data/brief.json, which a GitHub Action
   (brief/brief.py) refreshes every morning. The weather point is rounded to one decimal (about 10 km),
   so it names a region, not an address. Nothing is sent anywhere. */
(function(){
'use strict';
const LD=window.LD;
if(!LD)return;
const esc=LD.esc;
const WKEY=LD.KEY+'.weather8',BKEY=LD.KEY+'.brief';
const load=k=>{try{return JSON.parse(localStorage.getItem(k)||'null');}catch(e){return null;}};
const store=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));}catch(e){}};
let weather=load(WKEY),brief=load(BKEY),wxFail=false;

const WX='https://api.open-meteo.com/v1/forecast?latitude=46.8&longitude=7.6'
  +'&hourly=temperature_2m,precipitation_probability,weather_code'
  +'&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code,sunrise,sunset'
  +'&timezone=Europe%2FZurich&forecast_days=8';
async function refresh(){
  if(!navigator.onLine)return;
  let ch=false;
  if(!weather||Date.now()-weather.at>60*60*1000){
    try{const r=await fetch(WX);if(r.ok){weather={at:Date.now(),d:await r.json()};store(WKEY,weather);wxFail=false;}else wxFail=true;}catch(e){wxFail=true;}
    ch=true;
  }
  if(!brief||Date.now()-brief.at>30*60*1000){
    try{const r=await fetch('data/brief.json?t='+Date.now(),{cache:'no-store'});if(r.ok){brief={at:Date.now(),d:await r.json()};store(BKEY,brief);ch=true;}}catch(e){}
  }
  if(ch)LD.safeRender();
  applyWx();
}

/* Background follows the weather outside, quietly: tint, haze, rain, snow or stars over the mountains.
   ?wx=rain-night (or clear-day, cloudy, fog, snow, storm …) previews a state. */
const WXKIND=c=>c==null?null:c<=1?'clear':c<=3?'cloudy':c<=48?'fog':(c<=67||(c>=80&&c<=82))?'rain':(c<=77||c===85||c===86)?'snow':'storm';
function wxNow(){
  const q=new URLSearchParams(location.search).get('wx');
  if(q){const [k,t]=q.split('-');return {k:k,t:t||'day'};}
  if(!weather||!weather.d||!weather.d.hourly)return null;
  const d=weather.d,now=new Date(),day=LD.T(),hh=String(now.getHours()).padStart(2,'0');
  const code=hourVal(d,day,hh,'weather_code');
  const i=(d.daily.time||[]).indexOf(day);
  let t='day';
  if(i>=0&&d.daily.sunrise&&d.daily.sunset){
    const sr=new Date(d.daily.sunrise[i]),ss=new Date(d.daily.sunset[i]),m=45*60000;
    t=now<sr-m||now>+ss+m?'night':(Math.abs(now-sr)<=m||Math.abs(now-ss)<=m)?'dusk':'day';
  }else{const h=now.getHours();t=h<7||h>=18?'night':'day';}
  return {k:WXKIND(code),t:t};
}
function applyWx(){
  let el=document.getElementById('wx');
  const w=wxNow();
  if(!w||!w.k){if(el)el.remove();return;}
  if(!el){el=document.createElement('div');el.id='wx';el.setAttribute('aria-hidden','true');el.innerHTML='<i class="tint"></i><i class="fx a"></i><i class="fx b"></i><i class="flash"></i>';document.body.insertBefore(el,document.body.firstChild);}
  el.dataset.k=w.k;el.dataset.t=w.t;
}
setInterval(applyWx,10*60*1000);

const CODE=c=>c===0?'Clear':c<=2?'Partly cloudy':c===3?'Cloudy':c<=48?'Fog':c<=57?'Drizzle':c<=67?'Rain':c<=77?'Snow':c<=82?'Showers':c<=86?'Snow showers':'Thunderstorm';
function hourVal(d,day,hh,key){
  const i=(d.hourly.time||[]).indexOf(day+'T'+hh+':00');
  return i<0?null:d.hourly[key][i];
}
const RUNS=/RUN|R800|K5/;

applyWx();
/* data for the Today page (os.js draws it). sessions: the day's sessions [{p, at:'06:00', done}] (os.js slots);
   the run hint uses the weather at the time of the first open run (morning or evening), 17:00 when it has no time */
const isRun=p=>!!p&&(RUNS.test(p.id||'')||/run/i.test(p.t||''));
function weatherInfo(t,sessions){
  if(!weather||!weather.d||!weather.d.daily)return wxFail?{fail:1}:null;
  const d=weather.d,i=d.daily.time.indexOf(t);if(i<0)return null;
  const list=Array.isArray(sessions)?sessions:[{p:LD.planFor(t),at:null}];
  const r=list.filter(s=>s&&isRun(s.p)),s=r.find(x=>!x.done)||null;
  const hh=s&&/^\d{1,2}:\d\d$/.test(s.at||'')?String(s.at).split(':')[0].padStart(2,'0'):'17';
  const tH=s?hourVal(d,t,hh,'temperature_2m'):null,rH=s?hourVal(d,t,hh,'precipitation_probability'):null;
  return {mx:Math.round(d.daily.temperature_2m_max[i]),mn:Math.round(d.daily.temperature_2m_min[i]),rain:d.daily.precipitation_probability_max[i],label:CODE(d.daily.weather_code[i]),
    run:s&&tH!=null?'Run at '+hh+':00: '+Math.round(tH)+'°'+(rH!=null?', rain '+rH+' %':'')+'. '+((tH<3||(rH!=null&&rH>=50))?'Treadmill today: under 3 °C or rain likely.':(((LD.state.custom||{}).runHint)||'Outside is fine. Dress warm.')):''};
}
/* one line per day for the week tiles: max/min, rain chance and a kind for the icon */
function dayWx(t){
  if(!weather||!weather.d||!weather.d.daily)return null;
  const d=weather.d.daily,i=(d.time||[]).indexOf(t);if(i<0)return null;
  return {mx:Math.round(d.temperature_2m_max[i]),mn:Math.round(d.temperature_2m_min[i]),rain:d.precipitation_probability_max[i],k:WXKIND(d.weather_code[i]),label:CODE(d.weather_code[i])};
}
function items(t){
  const b=brief&&brief.d||{};
  return {at:b.generated||null,news:b.news||[],sport:b.sport||[],science:(b.science||[]).filter(x=>x.d&&LD.diff(x.d.slice(0,10),t)<=7)};
}
/* the stored forecast with the time it was fetched ({at, d}), for the weather card on Today (js/endure.js wxCheck) */
const wx=()=>weather&&weather.d&&weather.at?weather:null;
window.LDBrief={weatherInfo:weatherInfo,dayWx:dayWx,items:items,refresh:refresh,wx:wx};
refresh();
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refresh();});
})();
