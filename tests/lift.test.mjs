/* Strength templates and data import tests (synthetic data only). Run: node tests/lift.test.mjs */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const L = require('../js/lift.js');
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

const block = () => ({
  lifedash: 1,
  templates: { zt: { t: 'Test template', max: 40, ex: [
    { id: 'aa', name: 'Alpha', sets: 3, reps: [8, 10], kg: '20,5', group: 'g1' },
    { id: 'bb', n: 'Beta', s: 2, r: 12, opt: 1, alt: [{ id: 'cc', n: 'Gamma', s: 3, r: [5, 5] }] },
    { id: 'aa', n: 'Duplicate id' }, { note: 'no name' }
  ] }, old1: { t: 'Old', old: 1, ex: [{ id: 'oo', n: 'Old one' }] }, bad: { t: 'x', ex: [] } },
  sessions: [
    { date: '2027-01-05', type: 'zt', min: 41, feel: 7, sets: { aa: [[20, 8], [20, 7, 2]], bb: [{ kg: 10, reps: 12 }] }, note: 'n' },
    { date: 'nope', type: 'zt' }
  ],
  bench: { sq5: [{ date: '2027-01-05', v: 100 }], zz: [] },
  weights: { '2027-01-03': '70,5', '2027-01-10': 5 },
  notes: { '2027-01-04': 'easy run, felt fine' }
});
const empty = () => ({ plan: { sessions: {}, week: ['A', 'B', 'C', 'A', 'B', 'C', 'REST'], phases: [], tests: {} }, sessions: [], bench: {}, weights: {}, days: {} });

test('parseData normalizes templates, sets, tests and weights', () => {
  const x = L.parseData(block());
  eq(Object.keys(x.templates).sort(), ['OLD1', 'ZT']);
  const t = x.templates.ZT;
  eq(t.max, 40); eq(t.ex.length, 2, 'duplicate id and nameless exercise dropped');
  eq(t.ex[0], { id: 'aa', n: 'Alpha', s: 3, r: [8, 10], rest: '90 s', kg: 20.5, g: 'g1' });
  eq(t.ex[1].r, [12, 12]); eq(t.ex[1].opt, 1); eq(t.ex[1].alt[0].id, 'cc');
  ok(x.templates.OLD1.old === 1);
  eq(x.sessions.length, 1);
  eq(x.sessions[0].sets.aa[1], { kg: 20, reps: 7, rir: 2 });
  eq(x.weights, { '2027-01-03': 70.5 });
  ok(x.warn.some(w => /Template bad/.test(w)) && x.warn.some(w => /Session 2/.test(w)));
});

test('applyData on an empty state: templates, plan session, history, tests, weight, note', () => {
  const st = empty(), x = L.parseData(block());
  const r = L.applyData(st, x);
  eq(r.added, 1); eq(r.templates, 2);
  ok(st.plan.templates.ZT.ex.length === 2);
  eq(st.plan.sessions.ZT.k, 's'); eq(st.plan.sessions.ZT.tm, 'ZT'); eq(st.plan.sessions.ZT.min, 40);
  ok(!st.plan.sessions.OLD1, 'history-only template creates no plan session');
  eq(st.sessions[0].min, 41); eq(st.sessions[0].sets.aa.length, 2);
  eq(st.bench.sq5, [{ date: '2027-01-05', v: 100 }]);
  eq(st.weights['2027-01-03'], 70.5);
  eq(st.days['2027-01-04'].note, 'easy run, felt fine');
});

test('importing twice does not duplicate anything', () => {
  const st = empty();
  L.applyData(st, L.parseData(block()));
  const r = L.applyData(st, L.parseData(block()));
  eq(st.sessions.length, 1); eq(r.added, 0); eq(r.replaced, 1);
  eq(st.bench.sq5.length, 1);
  eq(st.days['2027-01-04'].note, 'easy run, felt fine');
});

test('same date + template replaces, other exercises, cardio and own values stay', () => {
  const st = empty();
  st.sessions.push({ id: 's1', date: '2027-01-05', type: 'ZT', sets: { aa: [{ kg: 1, reps: 1 }], keep: [{ kg: 5, reps: 5 }] }, note: 'old' });
  st.sessions.push({ id: 's2', date: '2027-01-05', type: 'cardio', kind: 'Run', min: 30 });
  st.weights['2027-01-03'] = 71; st.days['2027-01-04'] = { note: 'mine' };
  const lines = L.diffLines(st, L.parseData(block()));
  ok(lines.some(l => /1 replaced/.test(l)), lines.join('|'));
  L.applyData(st, L.parseData(block()));
  eq(st.sessions.length, 2);
  const z = st.sessions.find(q => q.type === 'ZT');
  eq(z.id, 's1'); eq(z.sets.aa[0].reps, 8); ok(z.sets.keep, 'exercise not in the file is kept'); eq(z.note, 'n');
  ok(st.sessions.some(q => q.type === 'cardio'));
  eq(st.weights['2027-01-03'], 71, 'an entered weight is not overwritten');
  eq(st.days['2027-01-04'].note, 'mine · easy run, felt fine');
});

test('migration and replace keep templates', () => {
  const st = empty();
  L.applyData(st, L.parseData(block()));
  const m = P.migrateState({ plan: st.plan, sessions: [], days: {}, bench: {} });
  ok(m.plan.templates.ZT);
  const old = P.migrateState({ sessions: [], days: {}, bench: {} });
  eq(old.plan.templates, {});
  const merged = P.mergePlan(st.plan, { replace: true, sessions: {} });
  ok(merged.templates && merged.templates.ZT, 'plan replace keeps strength templates');
});

/* ---------- gym log helpers ---------- */
const exA = { id: 'aa', n: 'Alpha', s: 3, r: [8, 10], rest: '2 min', kg: 22.5, sg: 'push' };
const sess = [
  { date: '2027-01-01', type: 'ZT', sets: { aa: [{ kg: 20, reps: 10 }, { kg: 20, reps: 9 }] } },
  { date: '2027-01-02', type: 'OTHER', sets: { aa: [{ kg: 30, reps: 5 }], bb: [{ kg: 5, reps: 12 }] } },
  { date: '2027-01-03', type: 'cardio', kind: 'Run' }
];

test('lastSetsOf prefers the same template, else any template, ignores later dates', () => {
  eq(L.lastSetsOf(sess, 'aa', 'ZT', '2027-01-10').length, 2);
  eq(L.lastSetsOf(sess, 'bb', 'ZT', '2027-01-10')[0].kg, 5);
  eq(L.lastSetsOf(sess, 'aa', 'ZT', '2027-01-01'), []);
});

test('suggest: last time per set, the template weight when it is higher', () => {
  const last = L.lastSetsOf(sess, 'aa', 'ZT', '2027-01-10');
  eq(L.suggest(exA, last, 0), { kg: 22.5, reps: 10 });
  eq(L.suggest(exA, last, 1), { kg: 22.5, reps: 9 });
  eq(L.suggest(exA, last, 5), { kg: 22.5, reps: 9 }, 'beyond the last sets: the last one');
  eq(L.suggest(Object.assign({}, exA, { kg: 10 }), last, 0), { kg: 20, reps: 10 });
  eq(L.suggest({ id: 'x', r: [6, 8], bw: 1 }, [], 0), { kg: null, reps: 6 });
});

test('stepVal: 2.5 kg / 1 rep, never below 0, no float noise', () => {
  eq(L.stepVal(20, 2.5), 22.5); eq(L.stepVal(null, 2.5), 2.5); eq(L.stepVal(1, -2.5), 0); eq(L.stepVal(6.8, 2.5), 9.3);
  eq(L.stepOf({}, 'kg'), 2.5); eq(L.stepOf({}, 'reps'), 1); eq(L.stepOf({ sec: 1 }, 'reps'), 5);
});

test('superset: the timer starts only after the last exercise of the group', () => {
  const list = [{ id: 'a', g: 'x' }, { id: 'b', g: 'x' }, { id: 'c' }, { id: 'd', g: 'y' }];
  eq([0, 1, 2, 3].map(i => L.isGroupLast(list, i)), [false, true, true, true]);
});

test('swap: effectiveList replaces by id and keeps group and optional; candidates share the swap group', () => {
  const all = { aa: exA, bb: { id: 'bb', n: 'Beta', sg: 'push', s: 4, r: [5, 5] }, cc: { id: 'cc', n: 'Gamma', sg: 'push' }, dd: { id: 'dd', sg: 'pull' } };
  const list = [Object.assign({}, exA, { g: 'x', opt: 1, alt: [{ id: 'ee', n: 'Own alt' }] }), { id: 'cc', n: 'Gamma', sg: 'push' }];
  const eff = L.effectiveList(list, { aa: 'bb' }, all);
  eq(eff[0].id, 'bb'); eq(eff[0].g, 'x'); eq(eff[0].opt, 1); eq(eff[0].swapOf, 'aa'); eq(eff[1].id, 'cc');
  eq(L.candidates(list[0], list, all).map(c => c.id), ['ee', 'bb'], 'not itself, not already in the session');
  eq(L.candidates({ id: 'zz' }, list, all), []);
});

test('volume and time budget', () => {
  const z = { start: 1, sets: { aa: [{ kg: 20, reps: 10 }, { kg: 20, reps: 8 }, { kg: null, reps: 6 }], bb: [{ kg: null, reps: null }] } };
  eq(L.volume(z), { sets: 3, volume: 360 });
  const list = [{ id: 'aa', s: 3, rest: '90 s' }, { id: 'bb', s: 2, rest: '60 s', opt: 1 }];
  const b = L.budget(z, list, 45, 1 + 12 * 60000);
  eq(b.used, 12); eq(b.left, 33); eq(b.main, 0); eq(b.opt, 4); ok(b.started);
  eq(L.budget(null, list, 45, 5).left, 45); eq(L.budget(null, list, 0, 5).left, null);
});

test('T1: a replacement already chosen for another exercise is not offered again (template + live list)', () => {
  const all = { lp: { id: 'lp', sg: 'leg' }, rdl: { id: 'rdl', sg: 'leg' }, hk: { id: 'hk', sg: 'leg' }, bs: { id: 'bs', sg: 'leg' } };
  const tpl = [all.lp, all.rdl], live = L.effectiveList(tpl, { lp: 'hk' }, all);
  eq(L.candidates(all.rdl, tpl.concat(live), all).map(c => c.id), ['bs']);
});
test('Spec 4.1: «Short» keeps the first 3 exercises with 2 sets; a superset at place 3 stays whole (4)', () => {
  const six = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id, s: 3 }));
  const r = L.modeList(six, 'short', null);
  eq(r.list.map(e => e.id + e.s), ['a2', 'b2', 'c2']); eq(r.rest.map(e => e.id), ['d', 'e', 'f']);
  const ss = six.map((e, i) => i === 2 || i === 3 ? Object.assign({}, e, { g: 'X' }) : e);
  eq(L.modeList(ss, 'short', null).list.map(e => e.id), ['a', 'b', 'c', 'd']);
  eq(L.modeList(six, 'easy', null).list.length, 6); eq(L.modeList(six, null, null).rest, []);
});
test('Spec 4.3: sets logged before «Short» stay', () => {
  const six = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id, s: 4 }));
  const z = { sets: { a: [{ reps: 5 }, { reps: 5 }, { reps: 5 }], e: [{ reps: 8 }] } };
  const r = L.modeList(six, 'short', z);
  eq(r.list.map(e => e.id + e.s), ['a3', 'b2', 'c2', 'e4']); ok(!r.rest.some(e => e.id === 'e'));
});
test('Spec 4.6: last note of the exercise, the swapped one shows its own', () => {
  const ss = [{ date: '2027-01-01', xn: { a: 'elbow ok', b: 'seat 4' } }, { date: '2027-01-03', xn: { a: '  ' } }, { date: '2027-01-05', xn: { a: 'later' } }];
  eq(L.lastNote(ss, 'a', '2027-01-04'), { date: '2027-01-01', text: 'elbow ok' });
  eq(L.lastNote(ss, 'b', '2027-01-04').text, 'seat 4'); eq(L.lastNote(ss, 'c', '2027-01-04'), null);
});

test('budget: in a superset only the last exercise of the group rests (report 11)', () => {
  const list = [{ id: 'a1', s: 3, rest: '60 s', g: 'A' }, { id: 'a2', s: 3, rest: '60 s', g: 'A' }];
  // a1: 3 × 45 s work, a2: 3 × (60 s rest + 45 s) → 135 + 315 = 450 s = 7.5 min
  eq(L.budget(null, list, 45, 5).main, Math.round(7.5));
});

test('budget in words: the second figure is the total with the optional sets (QA 2 N11)', () => {
  const t = L.budgetText({ started: false, main: 23, opt: 32, left: 46 }, 46);
  eq(t.head + t.rest, '46 min budget · main sets ≈ 23 min · all incl. optional ≈ 55 min');
  const s = L.budgetText({ started: true, main: 30, opt: 10, left: 20 }, 46);
  ok(s.bad, 'tight'); ok(/20 min left/.test(s.head) && /skip the optional ones/.test(s.rest), s.head + s.rest);
  eq(L.budgetText({ started: true, main: 5, opt: 0, left: -3 }, 46).head, '3 min over');
});

test('finish asks once when fewer than half of the main sets are logged (QA 2 N14)', () => {
  const list = [{ id: 'a', s: 4 }, { id: 'b', s: 4 }, { id: 'c', s: 3, opt: 1 }];
  const z = n => ({ sets: { a: Array.from({ length: n }, () => ({ kg: 20, reps: 8 })) } });
  eq(L.finishCheck(z(3), list), { logged: 3, total: 8, ask: true });
  eq(L.finishCheck(z(4), list).ask, false, 'half is enough');
  eq(L.finishCheck(z(1), []).ask, false, 'no plan: never asks');
});

test('short name for the rest bar drops the part in brackets', () => {
  eq(L.shortName('Lateral raise (Seitheben)'), 'Lateral raise');
  eq(L.shortName('Pull-ups'), 'Pull-ups'); eq(L.shortName('(only)'), '(only)');
});

test('rest times with decimals from an imported plan: 1.5 min is 90 s, not 5 min', () => {
  eq(L.restSec({ rest: '1.5 min' }), 90); eq(L.restSec({ rest: '1,5 min' }), 90);
  eq(L.restSec({ rest: '2–3 min' }), 150); eq(L.restSec({ rest: '90 s' }), 90); eq(L.restSec({ rest: '' }), 90);
});
test('body-weight lifts: best reps and most added weight per session, by date', () => {
  const S = [
    { date: '2026-12-10', type: 'B', sets: { pu: [{ kg: null, reps: 6 }, { kg: null, reps: 5 }] } },
    { date: '2026-12-03', type: 'B', sets: { pu: [{ kg: 5, reps: 4 }, { kg: 0, reps: 7 }, { kg: 5, reps: null }] } },
    { date: '2026-12-17', type: 'B', sets: { pu: [{ kg: 2.5, reps: 6 }, { kg: 2.5, reps: 7 }] } },
    { date: '2026-12-17', type: 'cardio', kind: 'Run' }
  ];
  eq(L.bwSeries(S, 'pu').map(q => [q.d, q.reps, q.kg, q.top.kg + '×' + q.top.reps]),
    [['2026-12-03', 7, 5, '5×4'], ['2026-12-10', 6, 0, '0×6'], ['2026-12-17', 7, 2.5, '2.5×7']]);
  eq(L.bwSeries(S, 'dip'), []);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
