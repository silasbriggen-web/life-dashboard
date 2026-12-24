/* Push logic tests. Run: node tests/push.test.mjs (no framework, no dependencies). */
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import vm from 'vm';
const require = createRequire(import.meta.url);
const A = require('../js/ampel.js');
const L = await import('../supabase/functions/push-reminders/logic.js');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok   ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); }
}
function ok(c, msg) { if (!c) throw new Error(msg || 'expected true'); }
function eq(a, b, msg) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((msg ? msg + ': ' : '') + 'expected ' + y + ', got ' + x);
}

/* 60 days of history before 2026-12-22: HRV 60..68 (mean 64), resting HR 50..54 (mean 52) */
const T = '2026-12-22';
function history() {
  const rows = {};
  for (let i = 1; i <= 60; i++) rows[A.add(T, -i)] = { hrv: 60 + (i % 9), rhr: 50 + (i % 5), sleep_score: 80, sleep_h: 7.5 };
  return rows;
}
const ms = (date, hm) => { // Zurich wall time → UTC ms (winter: UTC+1)
  const [h, m] = hm.split(':'); return Date.parse(`${date}T${h}:${m}:00+01:00`);
};
const days = [
  { d: '2026-12-22', t: 'Strength A · squat + push', desc: 'About 60 min. Squat, bench.', k: 's' },
  { d: '2026-12-23', t: 'Easy run', desc: '40–60 min, Zone 2.', k: 'c' },
  { d: '2026-12-24', t: 'Rest day', desc: 'Walk, mobility, sleep.', k: 'r' },
];
const P = L.mergePrefs(null);
const run = (hm, rows, extra = {}) => L.decide({ now: ms(T, hm), prefs: P, days, rows, sent: new Set(), ...extra });

/* ---- the shared traffic light ---- */
test('js/ampel.js and the server copy are identical', () => {
  const a = readFileSync(new URL('../js/ampel.js', import.meta.url), 'utf8');
  const b = readFileSync(new URL('../supabase/functions/push-reminders/ampel.js', import.meta.url), 'utf8');
  if (a !== b) throw new Error('copy js/ampel.js to supabase/functions/push-reminders/ampel.js');
});
test('ampel: green / yellow / red from the baseline', () => {
  const rows = history();
  eq(A.ampelFor(rows, { hrv: 70, rhr: 50, sleep_score: 85 }, T), 'green');
  eq(A.ampelFor(rows, { hrv: 62, rhr: 53, sleep_score: 85 }, T), 'yellow');
  eq(A.ampelFor(rows, { hrv: 30, rhr: 52, sleep_score: 85 }, T), 'red');
  eq(A.ampelFor(rows, { hrv: 70, rhr: 50, sleep_score: 40 }, T), 'red');
});
test('ampel: no verdict without 14 days of baseline', () => {
  eq(A.ampelFor({}, { hrv: 70, rhr: 50 }, T), null);
});
test('ampel (Audit 1 M6): inside the shown normal range (mean ± half a spread) is green, not yellow', () => {
  const rows = history(), hb = A.baseline(rows, 'hrv', T), rb = A.baseline(rows, 'rhr', T);
  const lo = hb.m - hb.s / 2;
  eq(A.ampelFor(rows, { hrv: Math.ceil(lo * 10) / 10, rhr: Math.round(rb.m), sleep_score: 80 }, T), 'green', 'at the lower edge of the range');
  eq(A.ampelFor(rows, { hrv: Math.floor((lo - 0.3) * 10) / 10, rhr: Math.round(rb.m), sleep_score: 80 }, T), 'yellow', 'just below it');
});
test('ampel (Audit 1 M14): a sleep score under 50 alone is red, also when HRV or resting HR is missing', () => {
  eq(A.ampelFor(history(), { sleep_score: 35, sleep_h: 4 }, T), 'red');
  eq(A.ampelFor(history(), { sleep_score: 80 }, T), null, 'only a good score: no verdict');
});
/* ---- report 06: one night vs. the 7-day trend ---- */
const lowWeek = (rows, v = 50) => { for (let i = 1; i <= 7; i++) rows[A.add(T, -i)].hrv = v; return rows; };
test('verdict: night fine + week fine = go (green)', () => {
  const r = A.verdict(history(), { hrv: 66, rhr: 51, sleep_score: 85 }, T);
  eq([r.v, r.a, r.trend.n, r.trend.low, r.why], ['go', 'green', 7, false, null]);
});
test('verdict: one bad night with a normal week = night (yellow), with the value that made it bad', () => {
  const r = A.verdict(history(), { hrv: 30, rhr: 52, sleep_score: 85 }, T);
  eq([r.v, r.a, r.night, r.why, r.trend.low], ['night', 'yellow', 'red', 'hrv', false], 'a halved HRV does not drag its own week down');
  eq(A.verdict(history(), { hrv: 66, rhr: 51, sleep_score: 40 }, T).why, 'sleep');
  eq(A.verdict(history(), { hrv: 66, rhr: 70, sleep_score: 85 }, T).why, 'rhr');
});
test('verdict: night fine, week below range = slide (yellow); both low = back (red)', () => {
  const s = A.verdict(lowWeek(history()), { hrv: 64, rhr: 52, sleep_score: 85 }, T);
  eq([s.v, s.a, s.why], ['slide', 'yellow', 'trend']);
  const b = A.verdict(lowWeek(history()), { hrv: 30, rhr: 52, sleep_score: 85 }, T);
  eq([b.v, b.a], ['back', 'red']);
});
test('verdict: a night that was only "yellow" before (a bit off, not red) is Go now: only red counts for the night', () => {
  const rows = history();
  eq(A.ampelFor(rows, { hrv: 62, rhr: 53, sleep_score: 85 }, T), 'yellow');
  eq(A.verdict(rows, { hrv: 62, rhr: 53, sleep_score: 85 }, T).v, 'go');
});
test('verdict: fewer than 4 nights with HRV in the week → no trend, the night alone (ok / poor)', () => {
  const rows = history(); for (let i = 1; i <= 4; i++) delete rows[A.add(T, -i)].hrv;
  const ok1 = A.verdict(rows, { hrv: 66, rhr: 51 }, T), bad = A.verdict(rows, { hrv: 30, rhr: 51 }, T);
  eq([ok1.v, ok1.a, ok1.trend.n, ok1.trend.low], ['ok', 'green', 3, null]);
  eq([bad.v, bad.a], ['poor', 'red']);
});
test('verdict: no baseline → null; the start values are named in one place', () => {
  eq(A.verdict({}, { hrv: 70, rhr: 50 }, T), null);
  eq([A.START.TREND_DAYS, A.START.TREND_MIN, A.START.TREND_SD], [7, 4, 0.5]);
});
test('the server uses the same verdict as the app (same input → same result)', () => {
  const V = A.verdict(lowWeek(history()), { hrv: 64, rhr: 52, sleep_score: 85 }, T);
  eq(L.morningMsg(V, days[0]).title, 'Shorten Strength A today');
});

test('Audit 3 Sim 19: a badly formed days value ({}, "x", [null]) does not throw', () => {
  const rows = history(); rows[T] = { hrv: 70, rhr: 50, sleep_score: 85, sleep_h: 7.8 };
  for (const bad of [{}, 'x', [null], null]) {
    const r = L.decide({ now: ms(T, '07:05'), prefs: P, days: bad, rows, sent: new Set() });
    eq(r, [{ key: 'morning|' + T, silent: true }]);
  }
});

/* ---- morning message: silence means go (report 18) ---- */
const withNight = (x, rows = history()) => { rows[T] = { sleep_h: 7.5, ...x }; return rows; };
test('morning: nothing before the watch data is there', () => {
  eq(run('07:00', history()), []);
});
test('morning: a Go day sends nothing (decided once, marked, no message)', () => {
  const r = run('07:05', withNight({ hrv: 70, rhr: 50, sleep_score: 85 }));
  eq(r, [{ key: 'morning|' + T, silent: true }]);
});
test('morning: one bad night with a normal week sends nothing (train as planned)', () => {
  eq(run('07:00', withNight({ hrv: 30, rhr: 52, sleep_score: 85 })), [{ key: 'morning|' + T, silent: true }]);
});
test('morning: sliding week → «Shorten Strength A today» with what to do and why', () => {
  const r = run('07:00', withNight({ hrv: 64, rhr: 52, sleep_score: 85 }, lowWeek(history())));
  eq(r.length, 1); eq(r[0].title, 'Shorten Strength A today');
  ok(/First 3 exercises, 2 sets each/.test(r[0].body) && /7-day HRV is below your range/.test(r[0].body), r[0].body);
  const c = L.decide({ now: ms('2026-12-23', '07:00'), prefs: P, days, sent: new Set(),
    rows: withNight({ hrv: 64, rhr: 52, sleep_score: 85 }, lowWeek(history())) });
  eq(c, [], 'the rows are of the 22nd: on the 23rd at 07:00 it still waits for the night');
});
test('morning: night and week low → «Go easy instead of …» naming the value that made the night red', () => {
  const r = run('07:00', withNight({ hrv: 30, rhr: 52, sleep_score: 85 }, lowWeek(history())));
  eq(r[0].title, 'Go easy instead of Strength A');
  ok(/30 min Zone 2/.test(r[0].body) && /HRV is well below your normal/.test(r[0].body) && /week is low too/.test(r[0].body), r[0].body);
  const s = run('07:00', withNight({ hrv: 64, rhr: 52, sleep_score: 40 }, (() => { const h = history(); for (let i = 1; i <= 5; i++) delete h[A.add(T, -i)].hrv; return h; })()));
  ok(/Sleep score under 50/.test(s[0].body) && !/week is low/.test(s[0].body), 'no trend: the night alone, said as such: ' + s[0].body);
});
test('morning: no message on a rest day, or once the session has started (data came too late)', () => {
  const low = () => withNight({ hrv: 30, rhr: 52, sleep_score: 85 }, lowWeek(history()));
  eq(run('07:00', low(), { days: [{ ...days[0], k: 'r', t: 'Rest day' }] }), [{ key: 'morning|' + T, silent: true }]);
  eq(run('07:00', low(), { days: [{ ...days[0], at: '06:00' }] }), [{ key: 'morning|' + T, silent: true }]);
  eq(run('05:30', low(), { days: [{ ...days[0], at: '06:00' }] })[0].title, 'Go easy instead of Strength A');
});
test('morning: a broken import does not look like «all good»: no data (or no HRV) by the last hour → a message', () => {
  eq(run('08:00', history()), []);
  eq(run('10:05', history())[0].title, 'No watch data from last night');
  eq(run('10:05', withNight({ sleep_score: 80 }))[0].title, 'No HRV from last night');
  ok(/import is stuck/.test(run('10:05', history())[0].body));
});
test('morning: not before 05:00 and not after 11:00; only once a day; switched off', () => {
  const rows = withNight({ hrv: 70, rhr: 50 });
  eq(run('04:55', rows), []); eq(run('11:00', rows), []); eq(run('10:55', rows).length, 1);
  eq(run('07:00', rows, { sent: new Set(['morning|' + T]) }), []);
  eq(L.decide({ now: ms(T, '07:00'), prefs: L.mergePrefs({ morning: { on: false } }), days, rows, sent: new Set() }), []);
});
test('morning: DST – Zurich time in summer (UTC+2)', () => {
  const z = L.zurich(Date.parse('2026-07-01T05:10:00Z'));
  eq([z.date, z.min], ['2026-07-01', 7 * 60 + 10]);
});

/* ---- Lights out (report 09) instead of the fixed evening preview ---- */
test('lightsOut: up = start − lead, lights out = up − need − 20 min, push an hour before; start values in one place', () => {
  const lo = A.lightsOut('06:00', 45, 480);
  eq([lo.up, lo.out, lo.push, lo.outMin], ['05:15', '20:55', '19:55', -185]);
  eq(A.lightsOut('06:00', 30, 540).out, '20:10');
  eq(A.lightsOut('06:00', 'x', 99).out, '20:55', 'bad values fall back to 45 min and 8 h');
  eq(A.lightsOut('17:00', 45, 480), null, 'a late start is no early start');
  eq([A.START.FALL_ASLEEP, A.START.PUSH_BEFORE, A.START.EARLY_MAX], [20, 60, 600]);
});
test('wakeAt: the first early session, else the usual start for a morning session without a time on weekdays', () => {
  eq(A.wakeAt({ d: '2026-12-23', at: '06:30', k: 'c' }, '06:00'), '06:30');
  eq(A.wakeAt({ d: '2026-12-23', at: '18:00', am: true, k: 's' }, '06:00'), '06:00', 'Wednesday, untimed morning + evening run');
  eq(A.wakeAt({ d: '2026-12-26', am: true, k: 's' }, '06:00'), null, 'Saturday: no usual start');
  eq(A.wakeAt({ d: '2026-12-23', am: true, k: 's' }, null), null, 'no usual start set');
  eq(A.wakeAt({ d: '2026-12-23', at: '06:00', k: 'r' }, '06:00'), null, 'rest day');
});
const ldays = [{ d: T, t: 'Rest', desc: '', k: 'r' }, { d: '2026-12-23', t: 'Upper body A · bench', desc: '50 min', k: 's', at: '06:00' }];
const eve = (hm, extra = {}) => L.decide({ now: ms(T, hm), prefs: P, days: ldays, rows: {}, sent: new Set(), ...extra });
test('evening: «Lights out 20:55 · Upper body A at 06:00» an hour before, with how it is counted', () => {
  eq(eve('19:50'), []);
  const r = eve('19:55');
  eq(r.length, 1); eq(r[0].title, 'Lights out 20:55 · Upper body A at 06:00'); eq(r[0].body, 'Up 05:15: 8h 00 sleep + 20 min to fall asleep.');
  eq(eve('21:20').length, 1, 'catch-up within 90 min'); eq(eve('21:30'), []);
  eq(eve('20:00', { sent: new Set(['evening|' + T]) }), [], 'once only');
});
test('evening: lead and need from the app move the time; no early start tomorrow → no message (no fixed 20:00 preview)', () => {
  const p = L.mergePrefs({ evening: { on: true, lead: 30, need: 540, def: '06:00' } });
  eq(L.decide({ now: ms(T, '19:10'), prefs: p, days: ldays, rows: {}, sent: new Set() })[0].title, 'Lights out 20:10 · Upper body A at 06:00');
  eq(run('20:00', {}), [], 'tomorrow is an untimed Easy run on Wednesday... without am: nothing');
  const am = [days[0], { ...days[1], am: true }];
  eq(L.decide({ now: ms(T, '19:55'), prefs: P, days: am, rows: {}, sent: new Set() })[0].title, 'Lights out 20:55 · Easy run at 06:00', 'the usual start on a weekday');
  eq(L.decide({ now: ms(T, '19:55'), prefs: L.mergePrefs({ evening: { def: null } }), days: am, rows: {}, sent: new Set() }), [], 'no usual start: nothing');
  eq(L.decide({ now: ms(T, '19:55'), prefs: L.mergePrefs({ evening: { on: false } }), days: ldays, rows: {}, sent: new Set() }), [], 'switched off');
});
test('Sunday 18:00: off by default, on when switched on', () => {
  const sun = '2026-12-27';
  eq(L.decide({ now: ms(sun, '18:00'), prefs: P, days, rows: {}, sent: new Set() }), []);
  const p = L.mergePrefs({ week: { on: true } });
  eq(L.decide({ now: ms(sun, '18:05'), prefs: p, days, rows: {}, sent: new Set() })[0].title, 'Plan your week');
  eq(L.decide({ now: ms(T, '18:05'), prefs: p, days, rows: {}, sent: new Set() }), []); // Tuesday
});
test('mergePrefs: bad values fall back to defaults', () => {
  const p = L.mergePrefs({ morning: { from: '25:00', to: '06:00' }, evening: { at: 'x' } });
  eq(p.morning.to, '06:00'); eq(p.morning.from, '05:00'); eq(p.evening.at, '20:00');
  const e = L.mergePrefs({ evening: { lead: 999, need: 'x', def: '6' } }).evening; eq([e.lead, e.need, e.def], [45, 480, '06:00']);
  const q = L.mergePrefs({ morning: { from: '09:00', to: '08:00' } });
  eq([q.morning.from, q.morning.to], ['05:00', '11:00']);
});
test('durationOf / shortTitle', () => {
  eq(L.durationOf('About 60 min. Squat'), '60 min'); eq(L.durationOf('Eat 1–2 h before'), null);
  eq(L.shortTitle('Strength B · pull + upper body'), 'Strength B');
});

test('morning (review): HRV in, resting HR or sleep score not yet → wait, not a final quiet morning; the last hour decides', () => {
  const low = () => lowWeek(history());
  const r = low(); r[T] = { hrv: 64, sleep_h: 7 };
  eq(run('07:00', r), [], 'waits for resting HR and the score');
  r[T] = { hrv: 64, rhr: 52, sleep_h: 7, sleep_score: 85 }; eq(run('07:05', r)[0].title, 'Shorten Strength A today');
  const q = low(); q[T] = { hrv: 64, rhr: 52, sleep_h: 7 }; eq(run('10:05', q)[0].title, 'Shorten Strength A today', 'no score by the last hour: decided without it');
});
test('morning (review): no-data warning not on a rest day, not after the start; a short window warns only in its own time', () => {
  eq(run('10:05', history(), { days: [{ ...days[0], k: 'r', t: 'Rest' }] }), [{ key: 'morning|' + T, silent: true }]);
  eq(run('10:05', history(), { days: [{ ...days[0], at: '06:00' }] }), [{ key: 'morning|' + T, silent: true }]);
  const p = L.mergePrefs({ morning: { from: '07:00', to: '07:30' } });
  eq(L.decide({ now: ms(T, '07:00'), prefs: p, days, rows: history(), sent: new Set() })[0].title, 'No watch data from last night');
});

/* ---- «ill» in the check-in: you said so yourself, the morning stays quiet ---- */
const sickDays = [{ ...days[0], sick: true }, days[1], days[2]];
test('sick: no message (not even with low values), decided once and only in the window', () => {
  const low = withNight({ hrv: 30, rhr: 52, sleep_score: 85 }, lowWeek(history()));
  eq(run('07:00', low, { days: sickDays }), [{ key: 'morning|' + T, silent: true }]);
  eq(run('07:00', history(), { days: sickDays }), [{ key: 'morning|' + T, silent: true }], 'also before the watch data');
  eq(run('07:00', history(), { days: sickDays, sent: new Set(['morning|' + T]) }), []);
  eq(run('04:30', history(), { days: sickDays }), []);
});

/* ---- the app side (js/push.js) uploads the flag ---- */
test('js/push.js: planDays() marks today as sick after the check-in, 14 days ahead', () => {
  const src = readFileSync(new URL('../js/push.js', import.meta.url), 'utf8');
  const add = (d, n) => A.add(d, n);
  const LD = {
    KEY: 'k', hooks: { save: [] }, ACT: {}, CHG: {}, ui: {}, render() {}, toast() {}, esc: s => s,
    state: { settings: {}, checkins: { [T]: { feel: 3, sick: true }, [A.add(T, 3)]: { pain: 'knee' } } },
    T: () => T, add, planFor: d => (d === add(T, 2) ? null : { t: 'Easy run', d: '40 min', k: 'c' })
  };
  const ctx = {
    LD, LD_CONFIG: {}, navigator: { userAgent: 'node' }, localStorage: { getItem: () => null, setItem() {} },
    document: { addEventListener() {}, visibilityState: 'hidden' }, location: { search: '' },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0
  };
  ctx.window = ctx;
  vm.createContext(ctx); vm.runInContext(src, ctx);
  const d = JSON.parse(JSON.stringify(ctx.LDPush.planDays()));
  eq(d.length, 13); // 14 days, one without a plan
  eq(d[0].sick, true); ok(!('sick' in d[1])); ok(d.find(x => x.d === A.add(T, 3)).sick, 'pain goes as sick (the push function running today would say «train as planned»)');
  LD.planFor = () => null;
  eq(JSON.parse(JSON.stringify(ctx.LDPush.planDays())), [{ d: T, t: '', desc: '', k: 'r', sick: true }, { d: A.add(T, 3), t: '', desc: '', k: 'r', sick: true }]);
  /* report 18 / 09: the start of the day goes along (at, am); a rest day gets none */
  ctx.LDOS = { dayStart: () => ({ at: '06:00', am: true }) };
  LD.planFor = d => (d === add(T, 1) ? { t: 'Rest', d: '', k: 'r' } : { t: 'Easy run', d: '40 min', k: 'c' });
  const st = JSON.parse(JSON.stringify(ctx.LDPush.planDays()));
  eq([st[0].at, st[0].am, 'at' in st[1]], ['06:00', true, false]);
  delete ctx.LDOS;
  /* 50 agents #42: a refused time is not saved and the page is drawn again (the field showed it as if saved) */
  let r = 0; LD.render = () => { r++; }; LD.save = () => {};
  LD.CHG.pushPref({ dataset: { k: 'morning.from' }, type: 'time', value: 'xx' });
  ok(r === 1 && !(LD.state.settings.push && LD.state.settings.push.morning && LD.state.settings.push.morning.from === 'xx'), 'bad time: drawn again, not stored');
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
