/* Plan logic tests. Run: node tests/plan.test.mjs (no framework, no dependencies). */
import { createRequire } from 'module';
import { readFileSync } from 'fs';
const require = createRequire(import.meta.url);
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

/* ---------- helpers ---------- */
const S = P.sessionsOf({ sessions: {
  ZW_SS: { t: 'Zwift sweet spot', k: 'c', easy: 'RIDE' },
  FB: { t: 'Football training', k: 'c' },
  LR: { t: 'Long ride, long run or ski', k: 'c' }
} });
const MON = '2027-01-04'; // a Monday
const days = ids => ids.map((id, i) => ({ d: P.add(MON, i), id }));
const week = (ids, today, locks) => {
  const ds = days(ids);
  (locks || []).forEach(i => { ds[i].lock = true; });
  return { days: ds, sessions: S, today: today || MON };
};
const D = i => P.add(MON, i);
const hard = id => S[id] && S[id].tags.indexOf('hard') >= 0;
const legs = id => S[id] && S[id].tags.indexOf('legs') >= 0;
const isRest = id => !S[id] || S[id].k === 'r';
function noHardPairs(r, msg) {
  for (let k = 0; k + 1 < 7; k++) ok(!(hard(r.result[k]) && hard(r.result[k + 1])), (msg || '') + ' hard on ' + k + ' and ' + (k + 1) + ': ' + r.result.join(','));
}
function noLegsThenRunHard(r) {
  for (let k = 0; k + 1 < 7; k++) {
    const b = r.result[k + 1];
    ok(!(legs(r.result[k]) && hard(b) && P.sport(b, S[b]) === 'run'), 'legs then hard run on ' + k + ': ' + r.result.join(','));
  }
}
const count = (a, f) => a.filter(f).length;

/* ---------- rebalanceWeek ---------- */
test('0 a skipped strength session is not put on the day of a long session when another day is free', () => {
  const r = P.rebalanceWeek(week(['REST', 'REST', 'REST', 'A', 'REST', 'REST', 'LR'], D(3)), { type: 'skip', d: D(3) });
  ok(r.ok, r.err);
  const a = r.result.indexOf('A');
  ok(a < 0 || a !== r.result.indexOf('LR'), 'A not with LR: ' + r.result.join(','));
});
test('1 swap gym today for a run: gym comes back tomorrow, intervals move or get easy', () => {
  const r = P.rebalanceWeek(week(['A', 'RUN_I', 'B', 'RUN_E', 'C', 'RIDE', 'REST']), { type: 'swap', d: D(0), id: 'RUN_E' });
  ok(r.ok, r.err);
  eq(r.base[0], 'RUN_E');
  eq(r.result[1], 'A', 'strength A tomorrow');
  ok(r.result.indexOf('RUN_I') > 2 || r.result.indexOf('RUN_I') < 0 && r.result.indexOf('RUN_E') >= 0, 'intervals not right after legs');
  noHardPairs(r); noLegsThenRunHard(r);
  const tmr = r.changes.find(c => c.d === D(1));
  ok(tmr && /moved from Mon/.test(tmr.why), 'why says moved from Mon');
});

test('2 swap pulls the same session forward instead of doing it twice', () => {
  const r = P.rebalanceWeek(week(['A', 'RUN_E', 'B', 'RUN_I', 'C', 'RIDE', 'REST']), { type: 'swap', d: D(0), id: 'RUN_E' });
  ok(r.ok);
  eq(r.result.slice(0, 2), ['RUN_E', 'A']);
  eq(count(r.result, x => x === 'RUN_E'), 1, 'easy run once');
  eq(r.result.slice(2), ['B', 'RUN_I', 'C', 'RIDE', 'REST'], 'rest of the week unchanged');
});

test('3 past days never change', () => {
  const r = P.rebalanceWeek(week(['A', 'RUN_I', 'B', 'RUN_E', 'C', 'RIDE', 'REST'], D(2)), { type: 'swap', d: D(2), id: 'RIDE' });
  ok(r.ok);
  eq(r.result.slice(0, 2), ['A', 'RUN_I']);
  ok(!r.changes.some(c => c.d < D(2)), 'no change before today');
  eq(r.result[2], 'RIDE');
  ok(r.result.indexOf('B') > 2, 'B moved to a later day');
});

test('4 a change on a past day is refused', () => {
  const r = P.rebalanceWeek(week(['A', 'RUN_I', 'B', 'RUN_E', 'C', 'RIDE', 'REST'], D(3)), { type: 'skip', d: D(1) });
  eq(r.ok, false);
});

test('5 skip: the session moves to the next fitting day, the one rest day stays', () => {
  const r = P.rebalanceWeek(week(['A', 'RUN_E', 'B', 'RUN_I', 'C', 'RIDE', 'REST']), { type: 'skip', d: D(0) });
  ok(r.ok);
  eq(r.base[0], 'REST');
  ok(r.result.indexOf('A') > 0, 'A rescheduled');
  ok(count(r.result, isRest) >= 1, 'a rest day stays');
  eq(count(r.result, id => S[id] && S[id].k === 's'), 3, 'three strength sessions kept');
  noHardPairs(r); noLegsThenRunHard(r);
});

test('6 one rest day per week is kept even when the week is full', () => {
  const r = P.rebalanceWeek(week(['A', 'RUN_E', 'B', 'RUN_I', 'C', 'RIDE', 'REST']), { type: 'swap', d: D(0), id: 'RUN_I' });
  ok(r.ok);
  eq(r.result[6], 'REST', 'Sunday stays rest');
  eq(count(r.result, isRest), 1);
});

test('7 no two hard sessions in a row after a swap to intervals', () => {
  const r = P.rebalanceWeek(week(['A', 'ZW_SS', 'B', 'RUN_E', 'C', 'RIDE', 'REST']), { type: 'swap', d: D(0), id: 'RUN_I' });
  ok(r.ok);
  eq(r.result[0], 'RUN_I');
  ok(!hard(r.result[1]), 'tomorrow not hard: ' + r.result.join(','));
  noHardPairs(r);
});

test('8 after legs no hard run intervals the next day (move)', () => {
  // move C from Fri to Wed: Thu has intervals
  const r = P.rebalanceWeek(week(['B', 'RUN_E', 'REST', 'RUN_I', 'C', 'RIDE', 'A']), { type: 'move', d: D(4), to: D(2) });
  ok(r.ok, r.err);
  eq(r.result[2], 'C');
  noLegsThenRunHard(r);
  const thu = r.changes.find(c => c.d === D(3));
  ok(thu, 'Thursday changes');
});

test('9 move into a day with a session: that session finds another day', () => {
  const r = P.rebalanceWeek(week(['A', 'RUN_E', 'B', 'REST', 'C', 'RIDE', 'REST']), { type: 'move', d: D(0), to: D(1) });
  ok(r.ok);
  eq(r.result[0], 'REST');
  eq(r.result[1], 'A');
  ok(r.result.indexOf('RUN_E') > 1, 'easy run kept later in the week');
  ok(count(r.result, isRest) >= 1);
});

test('10 done and test days are locked', () => {
  const S2 = Object.assign({}, S, { 'T2027-01-06': { id: 'T2027-01-06', t: 'FTP test', k: 'c', tags: ['test', 'hard'] } });
  const w = { days: days(['A', 'RUN_E', 'T2027-01-06', 'RUN_I', 'C', 'RIDE', 'REST']), sessions: S2, today: MON };
  w.days[1].lock = true;
  const r = P.rebalanceWeek(w, { type: 'skip', d: D(0) });
  ok(r.ok);
  eq(r.result[1], 'RUN_E'); eq(r.result[2], 'T2027-01-06');
  const r2 = P.rebalanceWeek(w, { type: 'swap', d: D(2), id: 'RIDE' });
  eq(r2.ok, false, 'test day cannot be swapped');
});

test('11 weekly goals: strength and cardio counts stay when there is room', () => {
  const ids = ['A', 'RUN_E', 'B', 'REST', 'C', 'RIDE', 'REST'];
  const r = P.rebalanceWeek(week(ids), { type: 'skip', d: D(2) });
  ok(r.ok);
  eq(count(r.result, id => S[id] && S[id].k === 's'), 3);
  eq(count(r.result, id => S[id] && S[id].k === 'c'), 2);
  ok(count(r.result, isRest) >= 1);
});

test('12 a deliberate plan is not "fixed" on days the change does not touch', () => {
  // legacy rhythm: A then intervals on purpose. A change on Friday must not touch Tuesday.
  const r = P.rebalanceWeek(week(['A', 'RUN_I', 'B', 'ZW_SS', 'C', 'RIDE', 'RUN_E']), { type: 'swap', d: D(4), id: 'RUN_E' });
  ok(r.ok);
  eq(r.result.slice(0, 4), ['A', 'RUN_I', 'B', 'ZW_SS']);
});

test('13 invalid changes are refused with a reason', () => {
  const w = week(['A', 'RUN_E', 'B', 'RUN_I', 'C', 'RIDE', 'REST']);
  eq(P.rebalanceWeek(w, { type: 'swap', d: D(0), id: 'A' }).ok, false);
  eq(P.rebalanceWeek(w, { type: 'swap', d: D(0), id: 'NOPE' }).ok, false);
  eq(P.rebalanceWeek(w, { type: 'skip', d: D(6) }).ok, false);
  eq(P.rebalanceWeek(w, { type: 'move', d: D(0), to: D(0) }).ok, false);
  eq(P.rebalanceWeek(w, { type: 'swap', d: '2030-01-01', id: 'RIDE' }).ok, false);
});

test('14 is fast enough with a full free week', () => {
  const t0 = Date.now();
  P.rebalanceWeek(week(['A', 'RUN_I', 'B', 'ZW_SS', 'C', 'RIDE', 'RUN_E']), { type: 'swap', d: D(0), id: 'FB' });
  ok(Date.now() - t0 < 1500, 'took ' + (Date.now() - t0) + ' ms');
});

test('15 an empty day keeps its own rest session (deload stays deload)', () => {
  const S2 = Object.assign({}, S, { DELOAD: { id: 'DELOAD', t: 'Travel / deload', k: 'r', tags: [] } });
  const w = { days: days(['A', 'RUN_I', 'B', 'ZW_SS', 'C', 'DELOAD', 'DELOAD']), sessions: S2, today: MON };
  w.days[5].lock = true; w.days[6].lock = true; // another phase: locked by the app
  const r = P.rebalanceWeek(w, { type: 'swap', d: D(0), id: 'RUN_E' });
  ok(r.ok);
  eq(r.result.slice(5), ['DELOAD', 'DELOAD']);
  ok(r.result.indexOf('REST') < 0, 'no REST invented: ' + r.result.join(','));
  eq(r.result[1], 'A');
});

/* ---------- planFor ---------- */
test('planFor: default week, test date, phase and day override', () => {
  const plan = {
    sessions: { FTP: { t: 'FTP test', k: 'c' } },
    week: ['A', 'RUN_E', 'B', 'RUN_I', 'C', 'RIDE', 'REST'], weekSet: 1,
    phases: [{ from: '2027-02-01', to: '2027-02-07', name: 'Deload', week: ['REST', 'RUN_E', 'REST', 'RUN_E', 'REST', 'RIDE', 'REST'] }],
    tests: { '2027-01-06': { t: '5 km test', k: 'c' } }
  };
  eq(P.planFor(plan, MON).id, 'A', 'default Monday');
  eq(P.planFor(plan, D(3)).id, 'RUN_I');
  const t = P.planFor(plan, '2027-01-06');
  eq(t.id, 'T2027-01-06'); ok(t.tags.indexOf('test') >= 0, 'test tag');
  eq(P.planFor(plan, '2027-02-01').id, 'REST', 'phase Monday');
  eq(P.planFor(plan, '2027-02-08').id, 'A', 'after the phase: base week');
  eq(P.planFor(plan, MON, { plan: 'RIDE' }).id, 'RIDE', 'override wins');
  eq(P.planFor(plan, '2027-01-06', { plan: 'B' }).id, 'B', 'override beats test, like before');
  eq(P.planFor({}, MON).id, 'A', 'empty plan: neutral default');
});

test('planFor: before the first imported phase there is no plan (no built-in week in the past)', () => {
  const np = P.mergePlan(P.defaultPlan(), P.parsePlan({ sessions: { UK: { t: 'Lower', k: 's' } },
    phases: [{ from: '2026-12-21', week: ['UK', 'REST', 'UK', 'REST', 'UK', 'REST', 'REST'] }] }, id => !!P.sessionsOf({}).hasOwnProperty(id)).plan);
  eq(P.planFor(np, '2026-12-14').id, 'NOPLAN'); eq(P.planFor(np, '2026-12-14').k, 'r');
  eq(P.planFor(np, '2026-12-21').id, 'UK');
  eq(P.planFor(np, '2026-12-14', { plan: 'UK' }).id, 'UK', 'a day override still wins');
  const withWeek = P.mergePlan(np, P.parsePlan({ week: ['UK', 'REST', 'REST', 'REST', 'REST', 'REST', 'REST'] }, id => id === 'UK' || id === 'REST').plan);
  eq(P.planFor(withWeek, '2026-12-14').id, 'UK', 'an explicit week counts before the phases');
});

/* ---------- migrate ---------- */
// The rule of an old state without state.plan, now built only from its own private data (no dates in the public code).
function oldPlanAuto(st, s) {
  const L = P.LEGACY, c = st.custom || {}, PT = JSON.parse(JSON.stringify(L.sessions));
  Object.keys(c.sessions || {}).forEach(k => { const v = c.sessions[k]; if (v && v.t) PT[k] = Object.assign({}, PT[k] || {}, v); });
  const fe = st.settings.footballEnd, early = !!fe && s < fe;
  if (s < '2026-11-15') return 'REST'; // before the state's first entry (bench k5)
  let w = c.week ? { week: c.week, weekAfterFootball: c.weekAfterFootball } : null;
  (c.phases || []).filter(p => p && p.from && p.from <= s).sort((a, b) => a.from < b.from ? -1 : 1).forEach(p => { w = p; });
  const pick = w ? (early ? w.week : (w.weekAfterFootball || w.week)) : null;
  const wk = Array.isArray(pick) && pick.length === 7 ? pick : L.week;
  const id = wk[P.dow(s)];
  return PT[id] ? id : L.week[P.dow(s)];
}
function oldState() {
  return {
    v: 1,
    settings: { theme: 'auto', footballEnd: '2026-12-10' },
    days: { '2026-11-20': { plan: 'RIDE', sleep: 7.5 }, '2026-12-01': { note: 'x' } },
    weights: { '2026-11-20': 80.1 }, measures: [], bench: { k5: [{ date: '2026-11-15', v: 1290 }] },
    sessions: [{ id: 's1', date: '2026-11-18', type: 'A', sets: {} }], targets: {}, weeks: {},
    custom: {
      sessions: { MOB: { t: 'Mobility + core', d: '30 min', k: 'r' }, RIDE: { t: 'Long ride', d: '2 h Z2', k: 'c' } },
      week: ['A', 'FB', 'B', 'FB', 'C', 'RIDE', 'MOB'],
      weekAfterFootball: ['A', 'RUN_E', 'B', 'RUN_I', 'C', 'RIDE', 'MOB'],
      phases: [{ from: '2027-01-04', week: ['A', 'RUN_I', 'B', 'ZW_SS', 'C', 'RIDE', 'REST'] }],
      exercises: { A: [{ id: 'sq', n: 'Back squat', s: 4, r: [5, 8] }] }
    }
  };
}

test('migrate: an old state without plan gets its plan from its own private data, day by day', () => {
  const st = oldState(), before = JSON.parse(JSON.stringify(st));
  P.migrateState(st);
  ok(st.plan && st.plan.phases.length >= 3, 'plan with phases');
  eq(P.planFor(st.plan, '2026-12-01').id, 'RUN_I', 'own week before settings.footballEnd (FB unknown → base week)');
  eq(P.planFor(st.plan, '2026-12-15').id, 'RUN_E', 'own week after it');
  eq(P.planFor(st.plan, '2026-11-01').k, 'r', 'before the first entry: rest, nothing missed');
  let s = '2026-10-15', n = 0;
  while (s <= '2027-04-30') {
    const old = st.days[s] && st.days[s].plan ? st.days[s].plan : oldPlanAuto(before, s);
    const now = P.planFor(st.plan, s, st.days[s]).id;
    eq(now, old, s);
    s = P.add(s, 1); n++;
  }
  ok(n > 190);
  eq(P.planFor(st.plan, '2026-11-20', st.days['2026-11-20']).t, 'Long ride', 'custom session text kept');
});

test('migrate: a saved plan (with its own dates, tests and phases) stays exactly as it is', () => {
  const plan = { v: 1, from: 'legacy', sessions: { X: { t: 'Trip week', k: 'r' }, FB: { t: 'Team training', k: 'c' } },
    week: ['A', 'FB', 'B', 'FB', 'C', 'RIDE', 'RUN_E'], templates: {},
    phases: [{ from: '2031-03-01', to: '2031-03-07', name: 'Away', week: ['X', 'X', 'X', 'X', 'X', 'X', 'X'] }],
    tests: { '2031-02-20': { t: 'Test day 1', k: 's', tests: ['sq5'] } } };
  const st = { plan: JSON.parse(JSON.stringify(plan)), days: { '2031-01-05': { sleep: 7 } }, sessions: [{ id: 's', date: '2031-01-05' }], bench: {}, settings: { footballEnd: '2031-01-01' } };
  P.migrateState(st);
  eq(st.plan, plan, 'unchanged');
  eq(P.planFor(st.plan, '2031-03-03').id, 'X');
  eq(P.planFor(st.plan, '2031-02-20').id, 'T2031-02-20');
  eq(P.planFor(st.plan, '2031-03-11').id, 'FB', 'own session from the private plan');
});

test('privacy: the public plan code has no calendar dates and nothing personal', () => {
  const L = JSON.stringify(P.LEGACY);
  ok(!/\d{4}-\d{2}-\d{2}/.test(L), 'no dates in LEGACY');
  ok(!/football|match|deload|travel|trip|prep/i.test(L), 'no personal sessions in LEGACY');
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  ok(!/'T20\d\d-\d\d-\d\d'/.test(app), 'no dated test days in app.js');
  ok(!/footballEnd:'\d/.test(app), 'no football end date in the defaults');
  const brief = readFileSync(new URL('../js/brief.js', import.meta.url), 'utf8');
  const m = /latitude=([\d.]+)&longitude=([\d.]+)/.exec(brief);
  ok(m && m.slice(1).every(x => !/\.\d\d/.test(x)), 'weather point rounded to one decimal');
});

test('migrate: user data untouched, runs once, new installs get the neutral plan', () => {
  const st = oldState(), before = JSON.parse(JSON.stringify(st));
  P.migrateState(st);
  ['sessions', 'bench', 'weights', 'days', 'custom', 'settings'].forEach(k => eq(st[k], before[k], k));
  const plan1 = JSON.stringify(st.plan);
  P.migrateState(st);
  eq(JSON.stringify(st.plan), plan1, 'second run changes nothing');
  const fresh = P.migrateState({ days: {}, sessions: [], bench: {}, settings: {} });
  ok(fresh.plan.auto, 'fresh plan is the default');
  eq(P.planFor(fresh.plan, MON).id, 'A');
  // a default plan created before the first sync is replaced once history arrives
  fresh.days['2026-11-20'] = { sleep: 7 };
  P.migrateState(fresh);
  eq(fresh.plan.from, 'legacy');
});

test('parsePlan + mergePlan: add a phase and a test, replace keeps used sessions', () => {
  const st = oldState(); P.migrateState(st);
  const S0 = P.sessionsOf(st.plan);
  const r = P.parsePlan({ sessions: { TEMPO: { t: 'Tempo run', k: 'c', min: 40, tags: ['hard'] } },
    phases: [{ from: '2027-02-01', to: '2027-02-28', name: 'Build 2', week: ['A', 'TEMPO', 'B', 'RUN_E', 'C', 'RIDE', 'REST'] }, { from: 'bad', week: [] }],
    tests: { '2027-02-27': { t: '5 km test', k: 'c', tests: ['k5'] } } }, id => !!S0[id]);
  eq(r.warn.length, 1);
  const np = P.mergePlan(st.plan, r.plan);
  eq(P.planFor(np, '2027-02-02').id, 'TEMPO');
  eq(P.planFor(np, '2027-02-27').id, 'T2027-02-27');
  eq(P.planFor(np, '2027-03-02').id, 'RUN_I', 'after the phase: the older open phase again');
  const rep = P.mergePlan(np, P.parsePlan({ replace: true, week: ['A', 'RUN_E', 'B', 'RUN_E', 'C', 'RIDE', 'REST'] }, id => !!S0[id]).plan);
  eq(rep.phases.length, 0); ok(rep.sessions.MOB, 'old session kept for day overrides');
  eq(P.planFor(rep, '2027-02-02').id, 'RUN_E');
});

/* ---------- week A / B, evening sessions, optional days, buffer ---------- */
const ABP = P.mergePlan(P.defaultPlan(), P.parsePlan({
  sessions: {
    UK: { t: 'Lower', k: 's', tags: ['legs'] }, OA: { t: 'Upper A', k: 's', tags: ['upper'] }, OB: { t: 'Upper B', k: 's', tags: ['upper'] },
    FX: { t: 'Flex', k: 's', opt: 1, tags: ['legs'] }, WE: { t: 'Weekend', k: 'c', opt: 1, tags: ['easy', 'endurance'] },
    RI: { t: 'Run intervals', k: 'c', tags: ['hard'], easy: 'RE' }, RE: { t: 'Easy run', k: 'c', tags: ['easy'] },
    Z2: { t: 'Zwift Z2', k: 'c', tags: ['easy'] }, VI: { t: 'Bike intervals', k: 'c', tags: ['hard'] }
  },
  phases: [{ from: '2027-01-04', week: ['UK', 'OA', 'RI', 'OB', 'FX', 'WE', 'WE'], weekB: ['UK', 'OA', 'RE', 'OB', 'FX', 'WE', 'WE'],
    pm: ['', 'Z2', '', 'RE', '', '', ''], pmB: ['', 'Z2', 'VI', 'RE', '', '', ''] }],
  tests: { '2027-01-06': { t: 'FTP retest', k: 'c', tests: ['ftp'] }, '2027-01-27': { t: '5 km test', k: 'c', tests: ['k5'] } }
}, () => false).plan);
const SA = P.sessionsOf(ABP);
test('12 week A / B: odd ISO week = A, even = B, Wednesday differs', () => {
  eq(P.abOf(ABP, '2027-01-04'), 'A'); eq(P.abOf(ABP, '2027-01-11'), 'B'); eq(P.abOf(ABP, '2027-01-18'), 'A');
  eq(P.planFor(ABP, '2027-01-13').id, 'RE', 'week B Wed = easy run');
  eq(P.planFor(ABP, '2027-01-20').id, 'RI', 'week A Wed = intervals');
  eq(P.weekFor(ABP, '2027-01-12')[0], 'UK');
});
test('12b week A / B alternate across a 53-week year (W53 2026 → W1 2027) and match ISO parity in 2027–2028', () => {
  eq(P.abOf(ABP, '2026-12-28'), 'B', 'W53 2026'); eq(P.abOf(ABP, '2027-01-04'), 'A', 'W1 2027');
  eq(P.abOf(ABP, '2026-12-21'), 'A');
  ['2027-03-01', '2027-12-27', '2028-01-03', '2028-06-12'].forEach(d => eq(P.abOf(ABP, d), P.isoWeek(d) % 2 ? 'A' : 'B', d));
});
test('13 week switch with one tap (plan.ab) flips only that week', () => {
  const p = JSON.parse(JSON.stringify(ABP)); p.ab = { '2027-01-11': 'A' };
  eq(P.abOf(p, '2027-01-14'), 'A'); eq(P.planFor(p, '2027-01-13').id, 'RI'); eq(P.planFor(p, '2027-01-20').id, 'RI'); eq(P.abOf(p, '2027-01-25'), 'B');
  ok(P.hasAB(p, '2027-01-13')); ok(!P.hasAB(P.defaultPlan(), '2027-01-13'));
});
test('14 several sessions per day: evening session by week A / B', () => {
  eq(P.pmFor(ABP, '2027-01-05', SA).id, 'Z2'); eq(P.pmFor(ABP, '2027-01-06', SA), null, 'A Wed: no evening');
  eq(P.pmFor(ABP, '2027-01-13', SA).id, 'VI', 'B Wed: bike intervals in the evening');
  eq(P.pmFor(ABP, '2027-01-07', SA).id, 'RE'); eq(P.pmFor(ABP, '2027-01-04', SA), null);
});
test('15 tests replace the Wednesday session (also the evening)', () => {
  eq(P.planFor(ABP, '2027-01-06').id, 'T2027-01-06'); eq(P.planFor(ABP, '2027-01-27').id, 'T2027-01-27');
  eq(P.pmFor(ABP, '2027-01-27', SA), null, '27 Jan is a B week, still no evening bike session');
});
test('16 optional: Flex and weekend are flagged, normal sessions are not', () => {
  ok(P.isOpt('FX', SA)); ok(P.isOpt('WE', SA)); ok(!P.isOpt('OB', SA)); ok(!P.isOpt('REST', SA));
  eq(P.planFor(ABP, '2027-01-08').opt, 1); eq(P.planFor(ABP, '2027-01-09').opt, 1); eq(P.planFor(ABP, '2027-01-10').opt, 1);
});
const wk = (ids, today) => ({ days: ids.map((id, i) => ({ d: P.add('2027-01-11', i), id })), sessions: SA, today: today || '2027-01-11' });
test('17 buffer: a skipped Upper B moves to Friday instead of Flex (Flex is dropped, nothing mandatory lost)', () => {
  const r = P.rebalanceWeek(wk(['UK', 'OA', 'RE', 'OB', 'FX', 'WE', 'WE'], '2027-01-14'), { type: 'skip', d: '2027-01-14' });
  ok(r.ok, r.err); eq(r.result[3], 'REST', 'Thu stays skipped'); ok(r.result.indexOf('OB') > 3, 'OB comes later: ' + r.result.join(','));
  ok(r.result.indexOf('OB') <= 4 || r.result.indexOf('OB') >= 5);
  eq(r.result[4], 'OB', 'Fri takes Upper B'); eq(r.dropped.filter(x => x.id === 'OB').length, 0);
});
test('18 buffer: a skipped Upper A on Tue finds a day, optional Flex/weekend may give way', () => {
  const r = P.rebalanceWeek(wk(['UK', 'OA', 'RE', 'OB', 'FX', 'WE', 'WE']), { type: 'skip', d: '2027-01-12' });
  ok(r.ok, r.err); ok(r.result.indexOf('OA') >= 0, 'OA is still in the week: ' + r.result.join(','));
  eq(r.dropped.filter(x => x.id === 'OA').length, 0, 'mandatory session not dropped');
});
test('19 optional days never block a change and dropping them is free', () => {
  const r = P.rebalanceWeek(wk(['UK', 'OA', 'RE', 'OB', 'FX', 'WE', 'WE']), { type: 'swap', d: '2027-01-15', id: 'UK' });
  ok(r.ok, r.err); eq(r.result[4], 'UK');
});

/* ---------- the normal week with evening sessions (generic codes, no personal values) ----------
   Mon lower · Tue upper A + Zwift Z2 pm · Wed A: run intervals / B: easy run + bike intervals pm · Thu upper B + easy run pm · Fri Flex (opt) · Sat/Sun long (opt) */
const NW = {
  A: { ids: ['UK', 'OA', 'RI', 'OB', 'FX', 'WE', 'WE'], pm: ['', 'Z2', '', 'RE', '', '', ''] },
  B: { ids: ['UK', 'OA', 'RE', 'OB', 'FX', 'WE', 'WE'], pm: ['', 'Z2', 'VI', 'RE', '', '', ''] }
};
const nwk = (ab, today, o) => {
  o = o || {};
  const w = NW[ab], ds = w.ids.map((id, i) => ({ d: P.add('2027-01-11', i), id, pm: (o.pm || w.pm)[i] }));
  ds.forEach(x => { if (x.d < today) x.lock = true; });
  return { days: ds, sessions: SA, today, prev: { id: 'WE', pm: '' }, next: { id: 'UK', pm: '' }, late: !!o.late };
};
const tg = (id, t) => !!(SA[id] && SA[id].k !== 'r' && SA[id].tags.indexOf(t) >= 0);
const str = id => !!(SA[id] && SA[id].k === 's');
const hRun = id => tg(id, 'hard') && P.sport(id, SA[id]) === 'run';
const dayIds = (w, r, k) => k < 0 ? [w.prev.id] : k > 6 ? [w.next.id] : [r.result[k], w.days[k].pm].filter(x => x && SA[x] && SA[x].k !== 'r');
/* the rules Silas cares about, checked on main + evening session, including the Sunday before and the Monday after */
function sane(w, r, label) {
  const s = r.result.map((id, k) => id + (w.days[k].pm ? '+' + w.days[k].pm : '')).join(' | ');
  for (let k = -1; k < 7; k++) {
    const X = dayIds(w, r, k), Y = dayIds(w, r, k + 1);
    ok(!(X.some(x => str(x) && tg(x, 'upper')) && Y.some(y => str(y) && tg(y, 'upper'))), label + ': upper body two days in a row (' + k + '): ' + s);
    ok(!(X.some(x => str(x) && tg(x, 'legs')) && Y.some(y => str(y) && tg(y, 'legs'))), label + ': legs two days in a row (' + k + '): ' + s);
    ok(!(X.some(hRun) && Y.some(y => str(y) && tg(y, 'legs'))), label + ': hard run the day before legs (' + k + '): ' + s);
    ok(!(X.some(x => tg(x, 'legs')) && Y.some(hRun)), label + ': hard run the day after legs (' + k + '): ' + s);
  }
  for (let k = 0; k < 7; k++) {
    const X = dayIds(w, r, k);
    ok(X.filter(x => tg(x, 'hard') || (str(x) && tg(x, 'legs'))).length < 2, label + ': two hard efforts on one day (' + k + '): ' + s);
  }
  ['UK', 'OA', 'OB'].forEach(id => ok(r.result.indexOf(id) >= 0, label + ': ' + id + ' lost: ' + s));
  eq(r.warn, [], label + ' warnings');
}
test('20 evening sessions count: week B, Mon lower swapped for run intervals → lower body not on Tue (after hard run) nor Wed (bike intervals pm)', () => {
  const w = nwk('B', '2027-01-11'), r = P.rebalanceWeek(w, { type: 'swap', d: '2027-01-11', id: 'RI' });
  ok(r.ok, r.err);
  eq(r.result[0], 'RI');
  ok(r.result[1] !== 'UK' && r.result[2] !== 'UK', 'UK not Tue/Wed: ' + r.result.join(','));
  eq(r.result.slice(1, 4), ['OA', 'RE', 'OB'], 'Tue–Thu as planned (moving one session beats moving two)');
  eq(r.result[4], 'UK', 'lower body takes the optional Flex day');
  sane(w, r, 'swap');
});
test('21 never upper body two days in a row (the QA case: Upper A was moved to Fri right after Upper B)', () => {
  ['A', 'B'].forEach(ab => ['RI', 'RE', 'Z2'].forEach(id => {
    const w = nwk(ab, '2027-01-11'), r = P.rebalanceWeek(w, { type: 'swap', d: '2027-01-11', id });
    ok(r.ok, r.err); sane(w, r, ab + ' swap Mon → ' + id);
  }));
});
test('22 never a hard run the day before leg day, also across the week (Sunday before the Monday lower body)', () => {
  // week A, Wed intervals skipped: the intervals may not land on Sunday (Mon next week = lower body) nor before Flex legs
  const w = nwk('A', '2027-01-13'), r = P.rebalanceWeek(w, { type: 'skip', d: '2027-01-13' });
  ok(r.ok, r.err);
  ok(r.result[6] !== 'RI', 'no intervals on Sunday: ' + r.result.join(','));
  sane(w, r, 'skip Wed');
  // a hard run put on Sunday by hand is allowed, but the preview warns
  const r2 = P.rebalanceWeek(nwk('A', '2027-01-11'), { type: 'move', d: '2027-01-13', to: '2027-01-17' });
  ok(r2.ok, r2.err);
  ok(r2.warn.some(x => x.rule === 'runLegs' && x.d === '2027-01-17'), 'warns: ' + JSON.stringify(r2.warn));
});
test('23 scenario «gym today replaced by a run» (Mon, week A, easy run): lower body comes back, week stays sane', () => {
  const w = nwk('A', '2027-01-11'), r = P.rebalanceWeek(w, { type: 'swap', d: '2027-01-11', id: 'RE' });
  ok(r.ok, r.err);
  eq(r.result[0], 'RE');
  ok(r.result.indexOf('UK') > 0, 'lower body later in the week: ' + r.result.join(','));
  ok(r.result.indexOf('UK') !== 2, 'not on the intervals day');
  sane(w, r, 'gym→run');
  eq(r.dropped.filter(x => !P.isOpt(x.id, SA)), [], 'only optional sessions dropped');
});
test('24 scenario «Tue missed» (whole day, also the evening): Upper A finds a day without two upper days in a row', () => {
  ['A', 'B'].forEach(ab => {
    const pm = NW[ab].pm.slice(); pm[1] = '';
    const w = nwk(ab, '2027-01-12', { pm }), r = P.rebalanceWeek(w, { type: 'skip', d: '2027-01-12' });
    ok(r.ok, r.err);
    eq(r.result[1], 'REST');
    ok(r.result.indexOf('OA') > 1, ab + ': Upper A rescheduled: ' + r.result.join(','));
    sane(w, r, ab + ' Tue missed');
    eq(r.dropped.filter(x => !P.isOpt(x.id, SA)), [], 'nothing mandatory dropped');
  });
});
test('25 scenario «Thu moved»: Upper B to Fri (Flex gives way), the Thu evening run stays, no rule broken', () => {
  ['A', 'B'].forEach(ab => {
    const w = nwk(ab, '2027-01-14'), r = P.rebalanceWeek(w, { type: 'move', d: '2027-01-14', to: '2027-01-15' });
    ok(r.ok, r.err);
    eq(r.result[3], 'REST'); eq(r.result[4], 'OB');
    eq(r.result.slice(0, 3), NW[ab].ids.slice(0, 3), 'past days unchanged');
    sane(w, r, ab + ' Thu→Fri');
  });
  // moved to Wed in week A: intervals and Upper A next to it must make room
  const w = nwk('A', '2027-01-12'), r = P.rebalanceWeek(w, { type: 'move', d: '2027-01-14', to: '2027-01-13' });
  ok(r.ok, r.err); eq(r.result[2], 'OB');
  sane(w, r, 'A Thu→Wed');
});
test('26 late in the day: nothing new is planned for today', () => {
  const w = nwk('B', '2027-01-12', { late: true });
  const r = P.rebalanceWeek(w, { type: 'skip', d: '2027-01-14' });
  ok(r.ok, r.err); eq(r.result[1], 'OA', 'today keeps its own session');
  const r2 = P.rebalanceWeek(nwk('B', '2027-01-12'), { type: 'swap', d: '2027-01-13', id: 'UK' });
  ok(r2.ok, r2.err);
  const r3 = P.rebalanceWeek(nwk('B', '2027-01-12', { late: true }), { type: 'swap', d: '2027-01-13', id: 'UK' });
  ok(r3.result[1] === 'OA', 'late: today not touched: ' + r3.result.join(','));
});

/* ---------- evening sessions can be skipped, swapped and moved (QA 2 N1) ---------- */
test('27 pmOf: the day override skips, swaps or adds an evening session', () => {
  eq(P.pmOf(ABP, '2027-01-12', {}, SA).id, 'Z2', 'no override: the plan');
  eq(P.pmOf(ABP, '2027-01-12', { skipPm: true }, SA), null, 'skipped');
  eq(P.pmOf(ABP, '2027-01-12', { planPm: 'RE' }, SA).id, 'RE', 'swapped');
  eq(P.pmOf(ABP, '2027-01-16', { planPm: 'Z2' }, SA).id, 'Z2', 'moved onto a day without evening');
  eq(P.pmOf(ABP, '2027-01-12', { planPm: 'REST' }, SA).id, 'Z2', 'a rest id is no evening session');
  eq(P.pmOf(ABP, '2027-01-27', { planPm: 'Z2' }, SA), null, 'never on a test day');
});
test('28 changePm: skip, swap and move an evening session, the mornings stay', () => {
  const w = nwk('B', '2027-01-11');
  const s = P.changePm(w, { type: 'skip', d: '2027-01-12' });
  ok(s.ok, s.err); eq(s.pm[1], ''); eq(s.direct[0].kind, 'skip'); eq(s.direct[0].slot, 'pm');
  const sw = P.changePm(w, { type: 'swap', d: '2027-01-12', id: 'RE' });
  ok(sw.ok, sw.err); eq(sw.pm[1], 'RE'); ok(/swapped for/.test(sw.direct[0].why));
  const mv = P.changePm(w, { type: 'move', d: '2027-01-12', to: '2027-01-16' });
  ok(mv.ok, mv.err); eq(mv.pm[1], ''); eq(mv.pm[5], 'Z2'); eq(mv.direct.map(c => c.kind), ['moveOut', 'moveIn']);
  ok(!P.changePm(w, { type: 'move', d: '2027-01-12', to: '2027-01-14' }).ok, 'Thu evening is taken');
  ok(!P.changePm(w, { type: 'skip', d: '2027-01-11' }).ok, 'Mon has no evening');
  ok(!P.changePm(nwk('B', '2027-01-13'), { type: 'skip', d: '2027-01-12' }).ok, 'past evening');
});
test('29 changePm warns about a rule break it brings in, not about old ones', () => {
  const w = nwk('A', '2027-01-11');
  const r = P.changePm(w, { type: 'swap', d: '2027-01-12', id: 'RI' }); // Tue pm intervals, Wed run intervals
  ok(r.ok, r.err); ok(r.warn.some(x => x.rule === 'hardHard'), 'warns: ' + JSON.stringify(r.warn));
  const q = P.changePm(w, { type: 'move', d: '2027-01-14', to: '2027-01-16' }); // easy run to Sat evening
  ok(q.ok, q.err); eq(q.warn, [], 'an easy run on Saturday breaks nothing');
});
test('29b QA3 N-M1: a skipped key evening (bike intervals) gets a free evening later in the week that breaks no rule', () => {
  const w = nwk('B', '2027-01-12'), r = P.changePm(w, { type: 'skip', d: '2027-01-13' });
  ok(r.ok, r.err); eq(r.direct[0].kind, 'skip');
  eq(r.changes.length, 1, 'one suggestion: ' + JSON.stringify(r.changes));
  const c = r.changes[0], k = w.days.findIndex(x => x.d === c.d);
  eq(c.slot, 'pm'); eq(c.to, 'VI'); ok(c.d > '2027-01-13', 'later in the week: ' + c.d); ok(/moved from/.test(c.why));
  eq(r.pm[k], 'VI'); eq(r.pm[2], ''); eq(r.warn, [], 'no rule broken');
  // the whole week (main + evening) stays sane with the suggestion
  const res = { result: w.days.map(x => x.id), warn: [] }, w2 = Object.assign({}, w, { days: w.days.map((x, i) => Object.assign({}, x, { pm: r.pm[i] })) });
  sane(w2, res, 'pm skip');
  // nothing free: every evening taken → no suggestion, it drops out
  const full = nwk('B', '2027-01-12', { pm: ['Z2', 'Z2', 'VI', 'RE', 'Z2', 'Z2', 'Z2'] });
  const f = P.changePm(full, { type: 'skip', d: '2027-01-13' });
  ok(f.ok, f.err); eq(f.changes, []); eq(f.dropped.map(x => x.id), ['VI']);
});
test('29c QA3 N-L3/N-L5: a hard evening moved next to a long morning warns; late in the day today is no move target', () => {
  const w = nwk('B', '2027-01-12'), r = P.changePm(w, { type: 'move', d: '2027-01-13', to: '2027-01-16' });
  ok(r.ok, r.err); ok(r.warn.some(x => x.rule === 'longHard' && x.d === '2027-01-16'), 'warns: ' + JSON.stringify(r.warn));
  const pm = NW.B.pm.slice(); pm[1] = '';
  ok(P.changePm(nwk('B', '2027-01-12', { pm }), { type: 'move', d: '2027-01-13', to: '2027-01-12' }).ok, 'early: today is fine');
  ok(!P.changePm(nwk('B', '2027-01-12', { pm, late: true }), { type: 'move', d: '2027-01-13', to: '2027-01-12' }).ok, 'late: not today');
});

test('30 dropped sessions say if they are optional and if the same session is still in the week (QA 2 N4)', () => {
  const r = P.rebalanceWeek(nwk('A', '2027-01-14'), { type: 'move', d: '2027-01-14', to: '2027-01-15' });
  ok(r.ok, r.err);
  const fx = r.dropped.find(x => x.id === 'FX');
  ok(!fx || fx.opt, 'Flex that gives way is flagged optional: ' + JSON.stringify(r.dropped));
  eq(r.direct.find(c => c.kind === 'moveIn').from, 'FX', 'the move names what it replaces');
  const s = P.rebalanceWeek(nwk('B', '2027-01-11'), { type: 'swap', d: '2027-01-17', id: 'RI' });
  ok(s.ok, s.err);
  s.dropped.filter(x => x.id === 'WE').forEach(x => { ok(x.opt && x.still, 'weekend session still on Saturday: ' + JSON.stringify(x)); });
  ok(s.dropped.every(x => x.opt), 'nothing mandatory drops: ' + JSON.stringify(s.dropped));
});

test('31 nowSlot: by the clock the evening follows a morning that is done or over (QA 2 N2)', () => {
  const sl = (am, pm) => [{ key: 'main', at: '06:00', mins: 60, done: am }, { key: 'pm', at: '18:00', mins: 60, done: pm }];
  eq(P.nowSlot(sl(false, false), '06:30').next.key, 'main', 'morning: the morning session');
  eq(P.nowSlot(sl(false, false), '06:30').missed, []);
  const e = P.nowSlot(sl(false, false), '17:45');
  eq(e.next.key, 'pm', '17:45: the evening one'); eq(e.missed.map(x => x.key), ['main'], 'the morning shows as not logged');
  eq(P.nowSlot(sl(true, false), '07:10').next.key, 'pm', 'morning done: the evening');
  const n = P.nowSlot(sl(true, false), '21:30');
  eq(n.next, null, '21:30: nothing left'); eq(n.missed.map(x => x.key), ['pm']);
  eq(P.nowSlot([{ key: 'main', at: null, mins: 50, done: false }], '22:00').next.key, 'main', 'no time: never over');
  eq(P.nowSlot([{ key: 'main', at: '06:00', rest: true }], '08:00').next, null, 'rest is no session');
});
test('32 greeting follows the time of day', () => {
  eq(P.greeting('06:30'), 'Good morning.'); eq(P.greeting('13:00'), 'Good afternoon.'); eq(P.greeting('21:30'), 'Good evening.');
});

test('33 shortTitle drops a trailing translation, keeps numbers (QA 2 #19)', () => {
  eq(P.shortTitle('Flex block (Flex-Block)'), 'Flex block');
  eq(P.shortTitle('Run intervals (5 × 3 min)'), 'Run intervals (5 × 3 min)');
  eq(P.shortTitle('Upper body A'), 'Upper body A'); eq(P.shortTitle(''), ''); eq(P.shortTitle('(x)'), '(x)');
});

/* ---------- Audit 1 (23 Dec 2026) ---------- */
test('H1 a session missed yesterday can be moved to a free day later this week (and skipped)', () => {
  const w = week(['REST', 'B', 'REST', 'RUN_E', 'REST', 'RIDE', 'REST'], D(1));
  w.days[0].missed = 'C'; // Monday C not done; for the rules Monday is rest
  const r = P.rebalanceWeek(w, { type: 'move', d: D(0), to: D(2) });
  ok(r.ok, r.err);
  eq(r.base[2], 'C'); eq(r.base[0], 'REST');
  const out = r.direct.find(c => c.kind === 'moveOut'), inn = r.direct.find(c => c.kind === 'moveIn');
  eq([out.d, out.toD, inn.d, inn.fromD], [D(0), D(2), D(2), D(0)], 'the pair of days');
  ok(P.rebalanceWeek(w, { type: 'skip', d: D(0) }).ok, 'skip works too');
  const w2 = week(['C', 'B', 'REST', 'RUN_E', 'REST', 'RIDE', 'REST'], D(1));
  eq(P.rebalanceWeek(w2, { type: 'move', d: D(0), to: D(2) }).ok, false, 'a past day without «missed» (done or rest) stays locked');
  const r3 = P.rebalanceWeek(w, { type: 'move', d: D(0), to: D(0) });
  eq(r3.ok, false);
});
test('H1 a missed evening of a past day can be moved to a free evening', () => {
  const w = week(['A', 'B', 'REST', 'C', 'REST', 'RIDE', 'REST'], D(1));
  w.days[0].pmMissed = 'RUN_E';
  const r = P.changePm(w, { type: 'move', d: D(0), to: D(2) });
  ok(r.ok, r.err); eq(r.pm[2], 'RUN_E'); eq(r.pm[0], '');
});
test('M1 a missed (not done) day counts as rest for the rules: no «legs two days in a row»', () => {
  const w = week(['REST', 'B', 'REST', 'RUN_E', 'REST', 'RIDE', 'REST'], D(1));
  w.days[0].missed = 'C';
  const r = P.rebalanceWeek(w, { type: 'swap', d: D(1), id: 'A' });
  ok(r.ok, r.err);
  ok(!r.warn.concat(r.warnBase).some(x => /legs two days/.test(x.why)), JSON.stringify(r.warn));
});
test('M2/M3 two hard days in a row are reported for a morning change, also for «Only this change»', () => {
  const r = P.rebalanceWeek(week(['A', 'RUN_E', 'B', 'ZW_SS', 'C', 'RIDE', 'REST']), { type: 'move', d: D(3), to: D(1) });
  ok(r.ok, r.err);
  ok(Array.isArray(r.warnBase), 'warnBase');
  const r2 = P.rebalanceWeek(week(['A', 'REST', 'B', 'ZW_SS', 'REST', 'RIDE', 'REST']), { type: 'swap', d: D(4), id: 'RUN_I' });
  ok(r2.warnBase.some(x => x.rule === 'hardHard'), 'Thu ZW_SS then Fri RUN_I: ' + JSON.stringify(r2.warnBase));
});
test('50 agents #06: taking the last rest day of the week is a heads-up', () => {
  const w = week(['A', 'RUN_E', 'B', 'ZW_SS', 'C', 'RUN_E', 'REST']);
  const r = P.rebalanceWeek(w, { type: 'swap', d: D(6), id: 'RUN_E' });
  ok(r.ok, r.err);
  ok(r.warnBase.some(x => x.rule === 'noRest' && x.d === D(6)), JSON.stringify(r.warnBase));
  const r2 = P.rebalanceWeek(week(['A', 'REST', 'B', 'REST', 'C', 'RUN_E', 'REST']), { type: 'swap', d: D(6), id: 'RUN_E' });
  ok(!r2.warnBase.some(x => x.rule === 'noRest'), 'rest days left: no heads-up');
});
test('50 agents #05/#06: an added session counts for the rules', () => {
  const w = week(['A', 'REST', 'B', 'REST', 'C', 'RUN_E', 'REST']);
  const r0 = P.rebalanceWeek(w, { type: 'swap', d: D(3), id: 'ZW_SS' });
  ok(!r0.warnBase.some(x => x.rule === 'hardHard'), 'without the extra: ' + JSON.stringify(r0.warnBase));
  w.days[3 - 1].ex = ['RUN_I'];
  const r = P.rebalanceWeek(w, { type: 'swap', d: D(3), id: 'ZW_SS' });
  ok(r.warnBase.some(x => x.rule === 'hardHard'), 'hard extra on Wed, then hard Thu: ' + JSON.stringify(r.warnBase));
});
test('50 agents #09: a new base week ends the open «Base» phases of the migration, other phases stay', () => {
  const cur = { v: 1, sessions: {}, week: ['A', 'REST', 'B', 'REST', 'C', 'REST', 'REST'], tests: {}, phases: [
    { from: '2026-11-01', to: '2026-12-31', name: 'Base', week: ['A', 'REST', 'B', 'REST', 'C', 'REST', 'REST'] },
    { from: '2027-01-02', to: null, name: 'Base', week: ['A', 'RUN_E', 'B', 'REST', 'C', 'REST', 'REST'] },
    { from: '2027-02-01', to: '2027-02-28', name: 'Build', week: ['A', 'RUN_I', 'B', 'REST', 'C', 'REST', 'REST'] }] };
  const nw = ['A', 'RUN_E', 'B', 'RUN_E', 'C', 'RIDE', 'REST'];
  const p = P.mergePlan(cur, { week: nw }, '2027-01-10');
  ok(p.phases.find(x => x.from === '2027-01-02').to === '2027-01-09', JSON.stringify(p.phases));
  ok(p.phases.some(x => x.name === 'Build' && x.to === '2027-02-28'), 'a dated block stays');
  const p2 = P.mergePlan(cur, { week: nw }, '2026-12-20');
  ok(!p2.phases.some(x => x.from === '2027-01-02'), 'a coming open Base phase is dropped');
  ok(P.mergePlan(cur, { week: nw }).phases.length === 3, 'without a date nothing changes');
});
test('50 agents #09: a day locked by another phase says so', () => {
  const w = week(['A', 'REST', 'B', 'REST', 'C', 'RUN_E', 'REST']);
  w.days[5].lock = true; w.days[5].lockWhy = 'Another plan phase (Deload) starts on this day.';
  const r = P.rebalanceWeek(w, { type: 'move', d: D(4), to: D(5) });
  ok(!r.ok && /Deload/.test(r.err), JSON.stringify(r));
});
test('M15 a long session on a work-day morning is a heads-up, never on the weekend', () => {
  const S2 = P.sessionsOf({ sessions: { LONG: { t: 'Long ride', k: 'c', min: 120, tags: ['easy', 'endurance'] } } });
  const w = { days: days(['A', 'REST', 'B', 'REST', 'C', 'REST', 'REST']), sessions: S2, today: MON };
  const r = P.rebalanceWeek(w, { type: 'swap', d: D(1), id: 'LONG' });
  ok(r.warnBase.some(x => x.rule === 'longMorning' && x.d === D(1)), JSON.stringify(r.warnBase));
  const r2 = P.rebalanceWeek(w, { type: 'swap', d: D(5), id: 'LONG' });
  ok(!r2.warnBase.some(x => x.rule === 'longMorning'), 'Saturday: no heads-up');
});
test('T8 legs two days in a row is found also when both days train upper body too', () => {
  const S2 = P.sessionsOf({ sessions: { FX: { t: 'Flex full body', k: 's', tags: ['legs', 'upper'] } } });
  const w = { days: days(['REST', 'REST', 'REST', 'REST', 'FX', 'REST', 'REST']), sessions: S2, today: MON };
  const r = P.rebalanceWeek(w, { type: 'swap', d: D(5), id: 'FX' });
  ok(r.warnBase.some(x => /legs two days/.test(x.why)), JSON.stringify(r.warnBase));
});

/* ---------- Spec 1: one day plan (push, Coming up, Training) ---------- */
test('Spec 1: dayPlan lists morning, evening and added sessions with skip and mode', () => {
  const plan = { v: 1, week: ['A', 'REST', 'B', 'REST', 'C', 'RIDE', 'REST'], pm: ['RIDE', 'RUN_E', '', '', '', '', ''], sessions: P.DEFAULT.sessions };
  const Sx = P.sessionsOf(plan);
  const a = P.dayPlan(plan, MON, { skip: true, modePm: 'easy', extra: [{ id: 'RUN_E' }] }, Sx);
  eq(a.map(x => [x.key, x.id, x.skip, x.mode]), [['main', 'A', true, null], ['pm', 'RIDE', false, 'easy'], ['x0', 'RUN_E', false, null]]);
  const b = P.dayPlan(plan, MON, { skipPm: true }, Sx);
  eq(b.map(x => [x.key, x.skip]), [['main', false], ['pm', true]], 'a skipped evening stays in the list as skipped');
});
test('Spec 1 acceptance 1: morning skipped, no evening → rest (no evening push)', () => {
  eq(P.pushLine([{ key: 'main', id: 'A', t: 'Upper body A', k: 's', skip: true, min: 0 }]).k, 'r');
  eq(P.pushLine([]).k, 'r');
});
test('Spec 1 acceptance 2: rest in the morning, run in the evening → the run', () => {
  const l = P.pushLine([{ key: 'main', id: 'REST', t: 'Rest', k: 'r', min: 0 }, { key: 'pm', id: 'RUN_E', t: 'Easy run', k: 'c', min: 30 }]);
  eq([l.t, l.desc, l.k], ['Easy run', '30 min', 'c']);
});
test('Spec 1 acceptance 3: two sessions → both names, minutes summed, mode in the title', () => {
  const l = P.pushLine([{ key: 'main', id: 'A', t: 'Upper body A · gym', k: 's', mode: 'short', min: 25 }, { key: 'pm', id: 'ZW_SS', t: 'Zwift Zone 2', k: 'c', min: 60 }]);
  eq([l.t, l.desc, l.k], ['Upper body A (short) + Zwift Zone 2', '85 min', 's']);
  ok(!/ · /.test(l.t), 'no « · » in the title: the server cuts the title there');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
