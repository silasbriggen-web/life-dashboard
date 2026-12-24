/* Endurance tests (js/endure.js): same heartbeat, easy cap, treadmill mode, weather. Synthetic data only.
   Run: node tests/endure.test.mjs */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const E = require('../js/endure.js');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); } }
function eq(a, b) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error('expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'not true'); }
const add = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const T = '2027-03-01';
/* an easy run: min minutes at pace p (sec/km) and heart rate hr, 90 % in Zone 1–2 */
const run = (d, p, hr, o) => Object.assign({ d, id: 'r' + d, type: 'running', min: 50, km: 50 * 60 / p, hr, hrz: [5, 40, 5, 0, 0], elev: 20 }, o || {});

test('same heartbeat: too few easy runs says how many are there', () => {
  const r = E.sameBeat([run(add(T, -20), 330, 145), run(add(T, -10), 330, 145)], 'out', T);
  eq([r.n, r.need, r.line], [2, 6, undefined]);
});
test('same heartbeat: only easy, long enough, flat runs of the right place count', () => {
  const L = [run(add(T, -30), 330, 145), run(add(T, -29), 330, 145, { min: 20 }), run(add(T, -28), 330, 145, { hrz: [0, 10, 30, 10, 0] }),
    run(add(T, -27), 330, 145, { elev: 300 }), run(add(T, -26), 330, 145, { trainer: true }), run(add(T, -25), 330, 145, { type: 'cycling' }), run(add(T, -24), 330, 145, { hrz: null })];
  eq(E.beatRuns(L, 'out').map(a => a.d), [add(T, -30)]);
  eq(E.beatRuns(L, 'belt').map(a => a.d), [add(T, -26)]);
});
test('same heartbeat: faster at the same pulse over 8 weeks is a gain, scaled to the median pulse', () => {
  const L = []; for (let i = 0; i < 12; i++) L.push(run(add(T, -84 + i * 7), 340 - i * 2, 145 + (i % 2 ? 1 : -1)));
  const r = E.sameBeat(L, 'out', T);
  ok(r.n === 12 && r.ref === 145, 'n and ref ' + r.n + ' ' + r.ref);
  ok(r.delta > 8 && !r.level, 'faster now: ' + r.delta + ' s, scatter ' + r.s);
  ok(r.thenD <= add(T, -56) && !r.since, 'compared with 8 weeks ago: ' + r.thenD);
  /* scaling: the same speed at a higher pulse is a slower pace at the reference pulse */
  const a = E.sameBeat([run(T, 330, 150)].concat(L.slice(0, 5)), 'out', T).pts.find(p => p.d === T);
  ok(a.v > a.raw, 'a run at a higher pulse counts slower: ' + a.v + ' vs ' + a.raw);
});
test('same heartbeat: a change inside the scatter is «level»; without 8 weeks it compares with the start', () => {
  const L = []; for (let i = 0; i < 8; i++) L.push(run(add(T, -35 + i * 5), 330 + (i % 2 ? 6 : -6), 145));
  const r = E.sameBeat(L, 'out', T);
  ok(r.level, 'level: delta ' + r.delta + ' scatter ' + r.s);
  ok(r.since && r.thenD === L[3].d, 'since the first full median: ' + r.thenD);
  ok(r.last.inside, 'the newest run is inside the band');
});
test('easy cap: top of Zone 2 of the newest activity of the sport', () => {
  const L = [{ d: '2027-01-01', type: 'running', hrz_b: [130, 150, 160] }, { d: '2027-01-02', type: 'cycling', hrz_b: [120, 140, 155] }, { d: '2027-01-03', type: 'running', hrz_b: [131, 148, 160] }, { d: '2027-01-04', type: 'running' }];
  eq(E.capOf(L, 'run'), { bpm: 148, d: '2027-01-03' });
  eq(E.capOf(L, 'ride'), { bpm: 140, d: '2027-01-02' });
  eq(E.capOf([], 'run'), null);
});
test('easy cap: 80 % under the cap is kept, the minutes are named', () => {
  eq(E.capVerdict({ hrz: [10, 31, 3, 0], hrz_b: [130, 148, 160] }), { cap: 148, kept: true, under: 41, tot: 44, above: 3 });
  eq(E.capVerdict({ hrz: [5, 22, 15, 2], hrz_b: [130, 148, 160] }).kept, false);
  eq(E.capVerdict({ hrz: [5, 22], hrz_b: null }), null);
  eq(E.capVerdict({ hrz: [2, 3], hrz_b: [130, 148] }), null);
});
test('treadmill: the plan text reads into parts, the reps keep their jogs (same minutes as planned)', () => {
  const s = E.segments('15 min easy, 5 × 3 min hard / 2 min jog, 10 min cool-down. Below 0 °C do it indoors.');
  ok(s && s.length === 12, 'parts ' + (s && s.length));
  eq(s[0], { k: 'easy', sec: 900 }); eq(s[1], { k: 'hard', sec: 180, rep: 1, of: 5 }); eq(s[2], { k: 'jog', sec: 120, rep: 1, of: 5 }); eq(s[11], { k: 'cool', sec: 600 });
  eq(E.beltTotal(s), 50 * 60);
});
test('treadmill: anything unclear gives no treadmill mode', () => {
  eq(E.segments('40–60 min, Zone 2: you can speak in full sentences.'), null);
  eq(E.segments('15 min easy, 6 × 800 m / 400 m jog, 10 min cool-down'), null);
  eq(E.segments('15 min warm-up, 3 × 10 min at 88–93 % FTP with 5 min easy between, 10 min cool-down'), null);
  eq(E.segments('15 min easy, 10 min cool-down'), null);
  eq(E.segments(''), null);
});
test('treadmill: where the run is by the clock', () => {
  const s = E.segments('10 min easy, 2 × 1 min hard / 1 min jog, 5 min cool-down');
  eq(E.beltAt(s, 0).i, 0); eq(E.beltAt(s, 599).left, 1); eq(E.beltAt(s, 600).seg, { k: 'hard', sec: 60, rep: 1, of: 2 });
  eq(E.beltAt(s, 10 * 60 + 4 * 60 + 5 * 60).done, true);
});
test('treadmill: next speed +0.2 only when all reps held with more in the tank, −0.2 after too much', () => {
  eq(E.nextSpeed({ reps: [14, 14, 14, 14, 14], of: 5, feel: 'more' }).kmh, 14.2);
  eq(E.nextSpeed({ reps: [14, 14, 14, 14], of: 5, feel: 'more' }).kmh, 14);
  eq(E.nextSpeed({ reps: [14, 14.2, 14, 14, 14], of: 5, feel: 'right' }).kmh, 14);
  eq(E.nextSpeed({ reps: [14, 14, 13.8, 14, 14], of: 5, feel: 'much' }).kmh, 13.6);
  eq(E.nextSpeed({ reps: [], of: 5 }), null);
  eq([E.speedOk('14,2'), E.speedOk('2'), E.speedOk('x'), E.speedOk('30')], [14.2, null, null, null]);
});
/* weather: hourly values for two days, made here */
const W = (fill) => { const time = [], t = [], p = [], c = []; ['2027-01-05', '2027-01-06'].forEach(d => { for (let h = 0; h < 24; h++) { const v = fill(d, h); time.push(d + 'T' + String(h).padStart(2, '0') + ':00'); t.push(v[0]); p.push(v[1]); c.push(v[2]); } });
  return { hourly: { time, temperature_2m: t, precipitation_probability: p, weather_code: c }, daily: { time: ['2027-01-05', '2027-01-06'], sunrise: ['2027-01-05T08:10', '2027-01-06T08:10'], sunset: ['2027-01-05T16:55', '2027-01-06T16:56'] } }; };
const at = (d, hm) => new Date(d + 'T' + hm + ':00').getTime();
test('weather: cold, rain, storm at the session hours are bad; mild and dry is fine', () => {
  const now = at('2027-01-05', '19:00'), o = { d: '2027-01-06', at: '06:00', mins: 50, sport: 'run', now, fetched: now - 3600e3 };
  let r = E.wxCheck(W((d, h) => [h < 9 ? -4 : 3, 20, 3]), o); ok(r.bad && r.cold && r.t === -4, 'cold ' + JSON.stringify(r));
  r = E.wxCheck(W(() => [5, 80, 73]), o); ok(r.bad && r.wet && r.snow && r.p === 80, 'snow ' + JSON.stringify(r));
  r = E.wxCheck(W(() => [8, 30, 95]), o); ok(r.bad && r.storm, 'storm');
  r = E.wxCheck(W(() => [5, 20, 3]), o); ok(r && !r.bad, 'fine');
  r = E.wxCheck(W((d, h) => [h === 6 ? 5 : -3, 10, 3]), Object.assign({}, o, { at: '06:30' })); ok(r.bad && r.t === -3, 'the second hour of a session (06:30 + 50 min) counts too');
  r = E.wxCheck(W((d, h) => [h === 6 ? 5 : -3, 10, 3]), o); ok(!r.bad, '06:00 + 50 min stays in the 06 hour');
});
test('weather: an old forecast says nothing, too far ahead or already started says nothing', () => {
  const now = at('2027-01-05', '19:00'), w = W(() => [-5, 90, 73]);
  eq(E.wxCheck(w, { d: '2027-01-06', at: '06:00', mins: 50, sport: 'run', now, fetched: now - 7 * 3600e3 }), { stale: true });
  eq(E.wxCheck(w, { d: '2027-01-06', at: '06:00', mins: 50, sport: 'run', now }), { stale: true });
  eq(E.wxCheck(w, { d: '2027-01-05', at: '18:00', mins: 50, sport: 'run', now, fetched: now }), null);
  eq(E.wxCheck(w, { d: '2027-01-07', at: '18:00', mins: 50, sport: 'run', now, fetched: now }), null);
});
test('weather: a ride after sunset is a Zwift ride; a run in the dark is fine', () => {
  const now = at('2027-01-05', '19:00'), w = W(() => [6, 10, 2]);
  const r = E.wxCheck(w, { d: '2027-01-06', at: '17:00', mins: 90, sport: 'ride', now, fetched: now });
  ok(r.bad && r.dark && r.sunset === '16:56', 'dark ride ' + JSON.stringify(r));
  ok(!E.wxCheck(w, { d: '2027-01-06', at: '17:00', mins: 45, sport: 'run', now, fetched: now }).bad, 'a run in the dark');
});
test('weather: without a time only a day that is bad all day long counts', () => {
  const now = at('2027-01-05', '19:00'), o = { d: '2027-01-06', at: null, mins: 120, sport: 'ride', now, fetched: now };
  ok(!E.wxCheck(W((d, h) => [h < 12 ? -2 : 4, 10, 2]), o).bad, 'a dry afternoon: no card');
  const r = E.wxCheck(W(() => [4, 85, 63]), o); ok(r.bad && r.allDay && r.wet, 'rain all day');
});
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
