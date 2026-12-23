/* Workouts for the watch and Zwift (Spec 3): js/workout.js and the wk field in the plan import.
   The numbers are format examples only, not a training plan. Run: node tests/workout.test.mjs */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const W = require('../js/workout.js');
const P = require('../js/plan.js');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok   ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); }
}
function eq(a, b, msg) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error((msg ? msg + ': ' : '') + 'expected ' + y + ', got ' + x);
}
function ok(v, msg) { if (!v) throw new Error(msg || 'expected true'); }

const SS = [
  { n: 'Warm-up', min: 15, lo: 50, hi: 65, u: 'ftp' },
  { rep: 3, steps: [{ n: 'Sweet spot', min: 10, lo: 88, hi: 93, u: 'ftp' }, { n: 'Easy', min: 5, lo: 50, hi: 55, u: 'ftp' }] },
  { n: 'Cool-down', min: 10, lo: 45, hi: 55, u: 'ftp' }
];
const RUN = [{ min: 15, lo: 70, hi: 80, u: 'lthr' }, { rep: 5, steps: [{ min: 3, lo: 100, hi: 105, u: 'pace' }, { min: 2, lo: 70, u: 'pace' }] }];
const MON = '2027-01-04';
function state(wko, days) {
  return {
    settings: { wko: wko },
    days: days || {},
    plan: { v: 1, weekSet: 1, phases: [], tests: {}, week: ['A', 'RUN_I', 'ZW_SS', 'RIDE', 'C', 'RIDE', 'REST'],
      sessions: { ZW_SS: { t: 'Zwift sweet spot', d: 'Sweet spot', k: 'c', wk: SS }, RUN_I: { t: 'Run intervals', d: 'x', k: 'c', wk: RUN } } }
  };
}

/* ---------- Abnahme 1: the text ---------- */
test('A1: sweet spot with 3 repeats gives the expected text with empty lines', () => {
  eq(W.text(SS), '- 15m 50-65%\n\n3x\n- 10m 88-93%\n- 5m 50-55%\n\n- 10m 45-55%');
});
test('text: watts, LTHR, pace, single values, seconds and cadence', () => {
  eq(W.text([{ min: 1.5, lo: 200, hi: 220, u: 'w', cad: 95 }, { min: 0.5, lo: 75, u: 'lthr' }, { min: 20, lo: 95, hi: 100, u: 'pace' }]),
    '- 1m30s 200-220w 95rpm\n- 30s 75% LTHR\n- 20m 95-100% Pace');
});
test('text: a repeat at the start and two repeats in a row', () => {
  eq(W.text([{ rep: 2, steps: [{ min: 1, lo: 120, u: 'ftp' }] }, { rep: 4, steps: [{ min: 2, lo: 60, u: 'ftp' }] }]),
    '2x\n- 1m 120%\n\n4x\n- 2m 60%');
});
test('clean is idempotent (a cleaned list cleans to itself)', () => {
  const c = W.clean(SS).wk;
  eq(W.clean(c).wk, c);
  eq(W.text(W.forPlan(SS).wk), W.text(SS));
});

/* ---------- targets are never guessed ---------- */
test('no target: «step 2 has no target», nothing sent', () => {
  eq(W.clean([{ min: 10, lo: 50, u: 'ftp' }, { n: 'Hard', min: 5 }]).err, 'step 2 has no target');
  eq(W.clean([{ min: 10, lo: 50, u: 'ftp' }, { rep: 3, steps: [{ min: 5, lo: 90, u: 'ftp' }, { min: 2 }] }]).err, 'step 2.2 has no target');
  eq(W.text([{ min: 10 }]), '');
});
test('bad input: nested repeat, unknown unit, upside-down range, no duration, empty', () => {
  ok(/repeat inside a repeat/.test(W.clean([{ rep: 2, steps: [{ rep: 2, steps: [{ min: 1, lo: 50, u: 'ftp' }] }] }]).err));
  ok(/unknown target unit/.test(W.clean([{ min: 1, lo: 50, u: 'zone' }]).err));
  ok(/upside down/.test(W.clean([{ min: 1, lo: 90, hi: 80, u: 'ftp' }]).err));
  eq(W.clean([{ lo: 90, u: 'ftp' }]).err, 'step 1 has no duration');
  eq(W.clean([]).err, 'no workout steps');
  eq(W.clean('15 min easy').err, 'no workout steps');
  ok(/out of range/.test(W.clean([{ min: 10, lo: 500, u: 'ftp' }]).err), 'a % FTP of 500 is a typo');
});

/* ---------- Abnahme 5: heart rate on Zwift ---------- */
test('A5: heart-rate target on VirtualRide is refused with a reason', () => {
  const r = W.check([{ min: 10, lo: 50, u: 'ftp' }, { min: 20, lo: 80, hi: 85, u: 'lthr' }], 'VirtualRide');
  ok(!r.ok);
  ok(/step 2 has a heart-rate target\. Zwift cannot follow heart-rate targets/.test(r.err), r.err);
  ok(W.check(RUN, 'Run').ok, 'a run with LTHR and pace is fine');
  ok(/power target/.test(W.check(SS, 'Run').err));
  ok(W.check(SS, 'VirtualRide').ok);
});

/* ---------- what the app hands to the server ---------- */
test('off by default: no settings.wko → nothing to send, no reasons', () => {
  eq(W.buildDays(state(undefined), MON, P), { days: {}, why: {} });
  eq(W.buildDays(state({ ride: false, run: false }), MON, P), { days: {}, why: {} });
});
test('ride on, run off: only the Zwift sessions with wk; RIDE without wk says why', () => {
  const r = W.buildDays(state({ ride: true }), MON, P);
  eq(Object.keys(r.days), ['2027-01-06|main']);
  const e = r.days['2027-01-06|main'];
  eq([e.type, e.name, e.desc], ['VirtualRide', 'Zwift sweet spot', W.text(SS)]);
  eq(r.why['2027-01-07|main'], 'no workout steps from Claude yet');
  ok(!Object.keys(r.days).some(k => k.startsWith('2027-01-05')), 'runs stay off');
});
test('A3 (app side): moving Wed to Thu gives one entry, on Thu', () => {
  const r = W.buildDays(state({ ride: true }, { '2027-01-06': { plan: 'REST' }, '2027-01-07': { plan: 'ZW_SS' } }), MON, P);
  eq(Object.keys(r.days), ['2027-01-07|main']);
});
test('skip, Easy, Short and On the road remove the workout', () => {
  ['skip', 'easy', 'short', 'travel'].forEach(m => {
    const day = m === 'skip' ? { skip: true } : { mode: m };
    const r = W.buildDays(state({ ride: true }, { '2027-01-06': day }), MON, P);
    ok(!r.days['2027-01-06|main'], m);
  });
});
test('a bad wk is not sent, with the reason; the session time goes along; Send again changes the hash', () => {
  const st = state({ ride: true, run: true }, { '2027-01-06': { at: '18:30' } });
  st.plan.sessions.ZW_SS.wk = [{ min: 10, lo: 80, u: 'lthr' }];
  const r = W.buildDays(st, MON, P);
  ok(/heart-rate target/.test(r.why['2027-01-06|main']), JSON.stringify(r.why));
  eq(r.days['2027-01-05|main'].type, 'Run');
  st.plan.sessions.ZW_SS.wk = SS;
  const a = W.buildDays(st, MON, P).days['2027-01-06|main'];
  eq(a.at, '18:30');
  st.days['2027-01-06'].wkAgain = 123;
  const b = W.buildDays(st, MON, P).days['2027-01-06|main'];
  ok(a.h !== b.h && b.again === '123');
  eq(W.buildDays(st, MON, P).days['2027-01-06|main'].h, b.h, 'same plan, same hash');
});
test('only 7 days: today and the next 6', () => {
  /* Thu 7th: the window is 7th–13th, so next Wed (13th) is in and the past Wed (6th) is not */
  eq(Object.keys(W.buildDays(state({ ride: true }), '2027-01-07', P).days), ['2027-01-13|main']);
  /* Thu 14th: 14th–20th, Wed 20th in, Wed 13th not */
  eq(Object.keys(W.buildDays(state({ ride: true }), '2027-01-14', P).days), ['2027-01-20|main']);
  /* Thu 21st: the Wed before (20th) is past */
  ok(!Object.keys(W.buildDays(state({ ride: true }), '2027-01-21', P).days).includes('2027-01-20|main'));
});
test('status: never claims «on your watch»', () => {
  const e = { h: 'abc' };
  eq(W.status('k', e, null, null).t, 'Waiting');
  eq(W.status('k', e, null, { days: { k: { h: 'abc' } }, sent: {} }).t, 'Waiting for the next server run');
  eq(W.status('k', e, null, { days: {}, sent: { k: { id: 5, h: 'abc' } } }).t, 'Sent to intervals.icu');
  eq(W.status('k', e, null, { days: {}, sent: { k: { h: 'abc', err: 'HTTP 500, will retry' } } }).t, 'Not sent: HTTP 500, will retry');
  eq(W.status('k', e, null, { days: {}, sent: { k: { id: 5, h: 'old' } } }).t, 'Waiting', 'an older version was sent');
  eq(W.status('k', undefined, 'step 2 has no target', null).t, 'Not sent: step 2 has no target');
  eq(W.status('k', undefined, undefined, null), null);
});

/* ---------- import ---------- */
test('import: parsePlan keeps a valid wk (in Claude’s format) and drops a bad one with a warning', () => {
  const r = P.parsePlan({ sessions: { ZW_SS: { t: 'Zwift sweet spot', k: 'c', wk: SS }, ZW_X: { t: 'Zwift x', k: 'c', wk: [{ min: 10 }] }, A: { t: 'Strength A', k: 's', wk: SS } } }, () => true);
  eq(r.plan.sessions.ZW_SS.wk[1], { rep: 3, steps: [{ n: 'Sweet spot', min: 10, lo: 88, hi: 93, u: 'ftp' }, { n: 'Easy', min: 5, lo: 50, hi: 55, u: 'ftp' }] });
  ok(!('wk' in r.plan.sessions.ZW_X) && !('wk' in r.plan.sessions.A));
  ok(r.warn.some(w => /ZW_X: workout steps \(wk\) skipped, step 1 has no target/.test(w)), r.warn.join(' | '));
  ok(r.warn.some(w => /A: workout steps \(wk\) only for cardio/.test(w)), r.warn.join(' | '));
});
test('import: summary and readable lines for the preview', () => {
  eq(W.summary(SS), '4 steps · 70 min');
  eq(W.lines(SS)[1], '3 × (Sweet spot: 10 min 88–93 % FTP + Easy: 5 min 50–55 % FTP)');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
