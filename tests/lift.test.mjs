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

test('stepOf: the own step for kg and seconds, reps stay 1; nonsense falls back', () => {
  eq(L.stepOf({}, 'kg', 2), 2); eq(L.stepOf({}, 'kg', 1.25), 1.25); eq(L.stepOf({}, 'reps', 2), 1);
  eq(L.stepOf({ sec: 1 }, 'reps', 10), 10); eq(L.stepOf({}, 'kg', 0), 2.5); eq(L.stepOf({}, 'kg', -1), 2.5);
  eq(L.stepOf({}, 'kg', '5'), 2.5); eq(L.stepOf({}, 'kg', NaN), 2.5);
});

/* advise: the next weight from the last session */
const BX = { id: 'bp', n: 'Bench', s: 3, r: [8, 10] };
const at = (sets, date) => ({ date: date || '2027-02-01', sets: sets.map(a => { const o = { kg: a[0], reps: a[1] }; if (a[2] != null) o.rir = a[2]; return o; }) });
const D = '2027-02-05';
test('advise: no data → no suggestion', () => {
  eq(L.advise(BX, null, { date: D }), null);
  eq(L.advise(BX, { date: '2027-02-01', sets: [] }, { date: D }), null);
  eq(L.advise(BX, at([[null, 10], [null, 10]]), { date: D }), null, 'weights never logged');
  eq(L.advise(null, at([[40, 10]]), { date: D }), null);
});
test('advise: top of the range in every set → up one step, reps from the bottom', () => {
  eq(L.advise(BX, at([[40, 10, 2], [40, 10, 2], [40, 10, 2]]), { date: D }),
    { dir: 'up', field: 'kg', v: 42.5, reps: 8, why: '3×10 at RIR 2 last time', step: 2.5 });
  const r = L.advise(BX, at([[40, 10], [40, 11], [40, 10]]), { date: D });
  eq([r.dir, r.v, r.why], ['up', 42.5, '10, 11, 10 reps last time'], 'without RIR');
});
test('advise: leg lifts 5 kg by default, the own step wins, always on the step grid', () => {
  const LX = Object.assign({}, BX, { low: 1 });
  eq(L.advise(LX, at([[100, 10], [100, 10], [100, 10]]), { date: D }).v, 105);
  eq(L.advise(BX, at([[40, 10], [40, 10], [40, 10]]), { date: D, step: 2 }).v, 42);
  eq(L.advise(BX, at([[41, 10], [41, 10], [41, 10]]), { date: D }).v, 42.5, '41 kg is off the grid: next loadable weight');
  eq(L.advise(BX, at([[11.25, 10], [11.25, 10], [11.25, 10]]), { date: D, step: 1.25 }).v, 12.5);
});
test('advise: in the range → same weight, aim for the top', () => {
  const r = L.advise(BX, at([[40, 9], [40, 8], [40, 8]]), { date: D });
  eq([r.dir, r.v, r.reps, r.why], ['same', 40, null, '9, 8, 8 reps last time, aim for 10']);
});
test('advise: RIR: big reserve in the range → up; RIR 0 at the top → hold', () => {
  const r = L.advise(BX, at([[40, 8, 3], [40, 8, 4], [40, 8, 3]]), { date: D });
  eq([r.dir, r.v, r.why], ['up', 42.5, '3×8 at RIR 3+ last time']);
  const h = L.advise(BX, at([[40, 10, 1], [40, 10, 0], [40, 10, 1]]), { date: D });
  eq([h.dir, h.v, h.why], ['same', 40, '3×10 at RIR 0 last time: hold it once more']);
  const p = L.advise(BX, at([[40, 8, 3], [40, 8], [40, 8, 3]]), { date: D });
  eq(p.dir, 'same', 'RIR not logged for every set: no reserve rule');
});
test('advise: most sets under the range → down one step; one bad set → same', () => {
  const r = L.advise(BX, at([[40, 7], [40, 6], [40, 8]]), { date: D });
  eq([r.dir, r.v, r.why], ['down', 37.5, '7, 6, 8 reps last time, under 8']);
  eq(L.advise(BX, at([[40, 9], [40, 8], [40, 6]]), { date: D }).dir, 'same');
});
test('advise: missed sets → same, even at the top', () => {
  const r = L.advise(BX, at([[40, 10], [40, 10]]), { date: D });
  eq([r.dir, r.v, r.why], ['same', 40, '2 of 3 sets last time']);
});
test('advise: break of more than 2 weeks → down one step; exactly 2 weeks still counts as normal', () => {
  const top = [[40, 10], [40, 10], [40, 10]];
  const r = L.advise(BX, at(top, '2027-01-01'), { date: '2027-01-22' });
  eq([r.dir, r.v, r.why], ['down', 37.5, 'Last time 3 weeks ago']);
  eq(L.advise(BX, at(top, '2027-01-01'), { date: '2027-01-15' }).dir, 'up');
});
test('advise: deload week → about −10 %, on the grid, at least one step', () => {
  const top = [[100, 10], [100, 10], [100, 10]];
  eq(L.advise(BX, at(top), { date: D, deload: true }), { dir: 'down', field: 'kg', v: 90, reps: null, why: 'Deload week', step: 2.5 });
  eq(L.advise(BX, at([[20, 9], [20, 9], [20, 9]]), { date: D, deload: true }).v, 17.5);
  eq(L.advise(BX, at([[40, 9], [40, 9], [40, 9]]), { date: D, deload: true }).v, 35, '36 → nearest loadable 35');
});
test('advise: Easy day → lighter; Short day → no increase but no cut', () => {
  const top = [[40, 10], [40, 10], [40, 10]];
  const e = L.advise(BX, at(top), { date: D, mode: 'easy' });
  eq([e.dir, e.v, e.why], ['down', 37.5, 'Easy day']);
  const s = L.advise(BX, at(top), { date: D, mode: 'short' });
  eq([s.dir, s.v, s.why], ['same', 40, 'Short day: no increase']);
  eq(L.advise(BX, at([[40, 7], [40, 6], [40, 6]]), { date: D, mode: 'short' }).dir, 'down', 'Short does not hide a needed cut');
});
test('advise: pain or red light never gives an increase', () => {
  const top = [[40, 10], [40, 10], [40, 10]];
  const p = L.advise(BX, at(top), { date: D, pain: true });
  eq([p.dir, p.v, p.why], ['same', 40, 'Pain noted: no increase']);
  const r = L.advise(BX, at(top), { date: D, red: true });
  eq([r.dir, r.v, r.why], ['down', 37.5, 'Red light today']);
  /* every combination: never up */
  const ctxs = [{ pain: true }, { red: true }, { pain: true, mode: 'short' }, { red: true, deload: true }, { pain: true, step: 1 }];
  const hist = [at(top), at([[40, 8, 4], [40, 8, 3], [40, 8, 3]]), at([[0, 12], [0, 12], [0, 12]])];
  ctxs.forEach(c => hist.forEach(h => { const a = L.advise(BX, h, Object.assign({ date: D }, c)); ok(a.dir !== 'up' && a.v <= 40, JSON.stringify([c, a])); }));
});
test('advise: timed sets suggest seconds, not weight', () => {
  const PX = { id: 'pl', n: 'Plank', s: 3, r: [30, 45], sec: 1 };
  eq(L.advise(PX, at([[null, 45], [null, 45], [null, 50]]), { date: D }), { dir: 'up', field: 'reps', v: 55, reps: null, why: '45, 45, 50 s last time', step: 5 });
  eq(L.advise(PX, at([[null, 45], [null, 45], [null, 45]]), { date: D, step: 10 }).v, 50, 'on the 10 s grid');
  const d = L.advise(PX, at([[null, 20], [null, 25], [null, 30]]), { date: D });
  eq([d.dir, d.field, d.v], ['down', 'reps', 25]);
  eq(L.advise(PX, at([[null, 5], [null, 5], [null, 5]]), { date: D, red: true }).dir, 'same', 'never below one step');
});
test('advise: body weight lifts add kg, never below body weight', () => {
  const PU = { id: 'pu', n: 'Pull-up', s: 3, r: [6, 8], bw: 1 };
  const u = L.advise(PU, at([[null, 8], [null, 8], [null, 8]]), { date: D });
  eq([u.dir, u.v, u.reps], ['up', 2.5, 6]);
  const d = L.advise(PU, at([[0, 8], [0, 8], [0, 8]]), { date: D, red: true });
  eq([d.dir, d.v], ['same', 0]);
});
test('advise: different weights per set (heavy first set, pyramid) → no single value for all sets', () => {
  eq(L.advise(BX, at([[50, 10], [45, 10], [45, 10]]), { date: D }), null, 'heavy first set');
  eq(L.advise(BX, at([[70, 10], [75, 10], [80, 10]]), { date: D }), null, 'pyramid');
  eq(L.advise(BX, at([[40, 10], [40, 10], [null, 10]]), { date: D }).v, 42.5, 'a set without weight does not count as different');
  eq(L.advise({ id: 'pu', s: 3, r: [5, 8], bw: 1 }, at([[null, 8], [10, 8], [10, 8]]), { date: D }), null, 'pull-ups: only some sets with added weight');
  eq(L.advise({ id: 'pl', s: 3, r: [30, 45], sec: 1 }, at([[null, 45], [5, 45], [null, 45]]), { date: D }).dir, 'up', 'timed sets: kg plays no part');
});

/* liveSets: what every set shows today (Smart Sets, Say It Once) */
const S3 = (a) => a.map(x => x == null ? null : { kg: x[0], reps: x[1], rir: x[2] });
const LS = (sets) => sets.map(a => ({ kg: a[0], reps: a[1] }));
test('liveSets: nothing logged → each set from its own last set', () => {
  const r = L.liveSets(BX, [], [], LS([[40, 10], [40, 9], [40, 8]]), {});
  eq(r.map(o => [o.kg, o.reps, o.src]), [[40, 10, 'base'], [40, 9, 'base'], [40, 8, 'base']]);
});
test('Say It Once: a changed weight carries to every open set after it; typed wins; logged sets stay', () => {
  const last = LS([[80, 8], [80, 8], [80, 8], [80, 8]]), SQ = { id: 'sq', s: 4, r: [6, 8] };
  let r = L.liveSets(SQ, [], [{ kg: 85 }], last, {});
  eq(r.map(o => o.kg), [85, 85, 85, 85]);
  eq([r[1].src, r[1].from, r[1].d], ['carry', 0, 5]);
  r = L.liveSets(SQ, [], [{ kg: 85 }, null, { kg: 82.5 }], last, {});
  eq(r.map(o => o.kg), [85, 85, 82.5, 82.5], 'a change at set 3 counts from there');
  r = L.liveSets(SQ, S3([[85, 8, 1]]), [], last, {});
  eq(r.map(o => o.kg), [85, 85, 85, 85], 'also after the set is logged');
  r = L.liveSets(SQ, S3([[80, 8, 1], [85, 8, 1]]), [], last, {});
  eq(r.map(o => o.kg), [80, 85, 85, 85], 'logged set 1 stays as it was');
});
test('Say It Once: a pyramid moves by the difference, each set from its own weight', () => {
  const r = L.liveSets(BX, [], [{ kg: 75 }], LS([[70, 10], [75, 9], [80, 8]]), {});
  eq(r.map(o => o.kg), [75, 80, 85]);
});
test('Say It Once: new exercise without history takes the typed weight; taken-back values are own', () => {
  const NX = { id: 'nx', s: 3, r: [8, 10] };
  eq(L.liveSets(NX, [], [{ kg: 30 }], [], {}).map(o => o.kg), [30, 30, 30]);
  eq(L.liveSets(NX, [{ kg: 32.5, reps: null }], [], [], {}).map(o => [o.kg, o.src]), [[32.5, 'own'], [32.5, 'carry'], [32.5, 'carry']]);
});
test('Smart Sets: top of the range with 2+ left → next set one step up, with reason and Keep value', () => {
  const r = L.liveSets(BX, S3([[60, 10, 3]]), [], LS([[60, 10], [60, 10], [60, 10]]), {});
  eq([r[1].kg, r[1].src, r[1].dir, r[1].keep, r[1].why], [62.5, 'live', 'up', 60, 'set 1 had room (10 reps, 3+ left)']);
  eq(r[2].kg, 60, 'only the next open set gets the step');
});
test('Smart Sets: short of the range → one step down; without RIR the reps decide; at most one step', () => {
  const last = LS([[60, 8], [60, 8], [60, 8]]);
  let r = L.liveSets(BX, S3([[60, 5, 0]]), [], last, {});
  eq([r[1].kg, r[1].dir, r[1].why], [57.5, 'down', 'set 1 fell short of 8 reps']);
  r = L.liveSets(BX, S3([[60, 2]]), [], last, {});
  eq(r[1].kg, 57.5, 'no RIR, far short: still one step');
  r = L.liveSets(BX, S3([[60, 9, 0]]), [], last, {});
  eq(r[1].src, 'base', 'in the range at RIR 0: the weight stays');
  r = L.liveSets(BX, S3([[60, 10]]), [], last, {});
  eq(r[1].src, 'base', 'top of the range without RIR: no increase');
  r = L.liveSets(BX, S3([[60, 6, 3]]), [], last, {});
  eq(r[1].src, 'base', 'short but stopped with reps left: no cut');
});
test('Smart Sets: typed or kept value always wins over the step', () => {
  const last = LS([[60, 10], [60, 10], [60, 10]]);
  const r = L.liveSets(BX, S3([[60, 10, 3]]), [null, { kg: 60 }], last, {});
  eq([r[1].kg, r[1].src], [60, 'own']);
});
test('Smart Sets: pain, red light, Short, Easy, deload → never up inside the session (down stays)', () => {
  const last = LS([[60, 10], [60, 10], [60, 10]]);
  [{ pain: true }, { red: true }, { mode: 'short' }, { mode: 'easy' }, { mode: 'travel' }, { deload: true }].forEach(c => {
    const r = L.liveSets(BX, S3([[60, 10, 3]]), [], last, c);
    ok(r.every(o => o.kg <= 60 && o.dir !== 'up'), JSON.stringify([c, r]));
    eq(L.liveSets(BX, S3([[60, 5, 0]]), [], last, c)[1].kg, 57.5, 'a cut still comes: ' + JSON.stringify(c));
  });
});
test('Smart Sets: a pyramid steps each set from its own weight; leg step and own step on the grid', () => {
  const r = L.liveSets(BX, S3([[70, 10, 2]]), [], LS([[70, 10], [75, 10], [80, 10]]), {});
  eq(r.map(o => o.kg), [70, 77.5, 80], 'set 2 from its own 75, not from 70');
  eq(L.liveSets(Object.assign({}, BX, { low: 1 }), S3([[100, 10, 2]]), [], LS([[100, 10], [100, 10]]), {})[1].kg, 105);
  eq(L.liveSets(BX, S3([[41, 10, 2]]), [], LS([[41, 10], [41, 10]]), { step: 2 })[1].kg, 42, 'own 2 kg step, onto the grid');
});
test('Smart Sets: timed sets and body weight', () => {
  const PX = { id: 'pl', s: 3, r: [30, 45], sec: 1 };
  ok(L.liveSets(PX, S3([[null, 50, 3]]), [], [], {}).every(o => o.src !== 'live' && o.src !== 'carry'), 'timed: unchanged');
  const PU = { id: 'pu', s: 3, r: [6, 8], bw: 1 };
  eq(L.liveSets(PU, S3([[null, 8, 2]]), [], [], {})[1].kg, 2.5, 'body weight: +2.5 kg added');
  eq(L.liveSets(PU, S3([[null, 4, 0]]), [], [], {})[1].src, 'base', 'never below body weight');
});
test('resumeAt: the next open set after the exercise logged last; supersets alternate', () => {
  const list = [{ id: 'a', s: 3 }, { id: 'b', s: 2, g: 1 }, { id: 'c', s: 2, g: 1 }, { id: 'd', s: 2 }];
  const z = sets => ({ sets: sets });
  const st = n => Array.from({ length: n }, () => ({ kg: 1, reps: 5 }));
  eq(L.resumeAt(list, null), { id: 'a', i: 0 });
  eq(L.resumeAt(list, z({ a: st(1) })), { id: 'a', i: 1 });
  eq(L.resumeAt(list, z({ a: st(3) })), { id: 'b', i: 0 });
  eq(L.resumeAt(list, z({ a: st(3), b: st(1) })), { id: 'c', i: 0 }, 'superset partner next');
  eq(L.resumeAt(list, z({ a: st(3), b: st(1), c: st(1) })), { id: 'b', i: 1 });
  eq(L.resumeAt(list, z({ a: st(1), d: st(2) })), { id: 'a', i: 1 }, 'last exercise done: back to the first open one');
  eq(L.resumeAt(list, z({ a: st(3), b: st(2), c: st(2), d: st(2) })), null);
});
test('lastOf: date and sets of the last session (same template first)', () => {
  const S = [{ date: '2027-01-03', type: 'B', sets: { x: [{ kg: 50, reps: 5 }] } }, { date: '2027-01-01', type: 'A', sets: { x: [{ kg: 40, reps: 5 }, { kg: 40, reps: null }] } }, { date: '2027-01-02', type: 'cardio', sets: {} }];
  eq(L.lastOf(S, 'x', 'A', '2027-01-10'), { date: '2027-01-01', sets: [{ kg: 40, reps: 5 }] });
  eq(L.lastOf(S, 'x', 'C', '2027-01-10').date, '2027-01-03');
  eq(L.lastOf(S, 'x', 'A', '2027-01-01'), null);
});

test('superset: the timer starts only after the last exercise of the group', () => {
  const list = [{ id: 'a', g: 'x' }, { id: 'b', g: 'x' }, { id: 'c' }, { id: 'd', g: 'y' }];
  eq([0, 1, 2, 3].map(i => L.isGroupLast(list, i)), [false, true, true, true]);
});
test('50 agents #11: rest after a superset set when the later partner has no open sets', () => {
  const list = [{ id: 'a', g: 1, s: 4 }, { id: 'b', g: 1, s: 3 }];
  eq(L.restAfter(list, 0, e => e.id === 'b'), false, 'partner still open: no rest');
  eq(L.restAfter(list, 0, () => false), true, 'partner done: rest');
  eq(L.restAfter(list, 1, () => true), true, 'last of the group: rest');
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

test('advise: different weights per set → no single value for all sets', () => {
  eq(L.advise(BX, { date: '2027-02-01', sets: [{ kg: 100, reps: 10, rir: 3 }, { kg: 80, reps: 10, rir: 3 }, { kg: 80, reps: 10, rir: 3 }] }, { date: '2027-02-03' }), null);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
