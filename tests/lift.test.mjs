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

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
