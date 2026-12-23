/* Spec 7: the Claude export gives the whole picture (day plan with evenings and skips, week A/B, how it felt, RIR and
   exercise notes), and a plan block written after the project instructions passes the import without warnings.
   Real app scripts, tiny fake DOM, synthetic data. Run: node tests/export.test.mjs */
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';
const dir = path.dirname(fileURLToPath(import.meta.url));

const els = {};
const mk = () => ({ innerHTML: '', textContent: '', value: '', style: {}, dataset: {}, children: [],
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  addEventListener() {}, removeEventListener() {}, setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
  appendChild() {}, remove() {}, insertAdjacentHTML() {}, querySelector: () => mk(), querySelectorAll: () => [], closest: () => null,
  focus() {}, blur() {}, click() {}, scrollTo() {}, scrollIntoView() {}, getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 }) });
const el = s => els[s] || (els[s] = mk());
const store = {};
const g = globalThis;
g.window = g;
g.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
g.document = { querySelector: s => (s[0] === '#' ? el(s) : null), querySelectorAll: () => [], getElementById: id => el('#' + id),
  addEventListener() {}, removeEventListener() {}, createElement: () => mk(), body: mk(), head: mk(), documentElement: mk(), visibilityState: 'visible', activeElement: null, title: '' };
Object.defineProperty(g, 'navigator', { value: { onLine: false, userAgent: 'node', clipboard: null }, configurable: true });
g.location = { hostname: 'x', protocol: 'file:', search: '', hash: '', href: 'file:///x' };
g.innerWidth = 400; g.scrollY = 0; g.scrollTo = () => {}; g.addEventListener = () => {};
g.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
g.fetch = () => Promise.reject(new Error('offline'));
g.setInterval = () => 0; g.requestAnimationFrame = f => setTimeout(f, 0);
for (const f of ['config', 'plan', 'ampel', 'watch', 'review', 'lift', 'app', 'sync', 'os']) {
  vm.runInThisContext(fs.readFileSync(path.join(dir, '..', 'js', f + '.js'), 'utf8'), { filename: f + '.js' });
}

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); }
}
const ok = (v, m) => { if (!v) throw new Error(m || 'expected true'); };
const LD = g.LD, LP = g.LDPlan, T = LD.T(), st = LD.state, PT = LD.PT;

test('without check-ins and feedback there is no "How it felt" block and no "undefined"', () => {
  const x = LD.claudeExport();
  ok(!/How it felt/.test(x), 'no block');
  ok(!/undefined|NaN/.test(x), 'no undefined: ' + (x.match(/.{0,40}(undefined|NaN).{0,40}/) || [''])[0]);
});

/* a phase from this Monday on: week A and B, a Zwift session on Tuesday evening */
const keys = Object.keys(PT), cardio = keys.find(k => PT[k].k === 'c' && k !== 'PREP' && k !== 'TRIP'), lift = keys.find(k => PT[k].k === 's' && LD.EX[k] && LD.EX[k].length);
const week = LP.weekFor(st.plan, T), pm = ['', cardio, '', '', '', '', ''];
st.plan.phases = (st.plan.phases || []).concat([{ from: LD.monday(T), name: 'Export test', week: week.slice(), weekB: week.slice().reverse(), pm, pmB: pm }]);
const tue = [0, 1, 2, 3, 4, 5, 6, 7].map(i => LD.add(T, i)).find(d => new Date(d + 'T12:00:00').getDay() === 2);
const skipDay = LD.add(T, 3);
st.days[skipDay] = Object.assign({}, st.days[skipDay], { skip: true });
/* a logged strength session today with RIR and a note, the morning check-in and feedback after it */
const ex = LD.EX[lift][0];
st.sessions.push({ id: 'exp1', date: T, type: lift, sets: { [ex.id]: [{ kg: 20, reps: 10, rir: 2 }] }, xn: { [ex.id]: 'elbow fine' }, note: '' });
st.checkins = Object.assign({}, st.checkins, { [T]: { feel: 7, note: 'slept badly', sick: false } });
st.fb = Object.assign({}, st.fb, { [T + '|main']: { feel: 5, pain: true, note: 'knee' } });
LD.save();

test('Spec 7.1: the Tuesday evening session is in the next 14 days', () => {
  const x = LD.claudeExport(), line = x.split('\n').find(l => l.indexOf(tue) >= 0) || '';
  ok(new RegExp('evening ' + cardio + ' – ').test(line), line);
});
test('Spec 7.2: a skipped day says "skipped"', () => {
  const line = LD.claudeExport().split('\n').find(l => l.indexOf(skipDay) >= 0 && /: /.test(l)) || '';
  ok(/\(skipped\)/.test(line), line);
});
test('Spec 7: week A and B with evenings in the rhythm', () => {
  const x = LD.claudeExport(), line = x.split('\n').find(l => /^Weekly rhythm now/.test(l)) || '';
  ok(/week A: /.test(line) && /week B: /.test(line) && /evenings A: /.test(line) && /evenings B: /.test(line) && /this week is [AB]/.test(line), line);
});
test('Spec 7.3: RIR, pain and the exercise note are in the export; energy from the check-in', () => {
  const x = LD.claudeExport();
  ok(/20×10 \(RIR 2\)/.test(x), 'RIR');
  ok(/\[note: elbow fine\]/.test(x), 'exercise note');
  ok(/## How it felt/.test(x) && /check-in 7\/10 \(slept badly\)/.test(x) && /: 5\/10, pain \(knee\)/.test(x), (x.match(/## How it felt[\s\S]{0,300}/) || [''])[0]);
  ok(/energy \(morning check-in\) avg 7\/10/.test(x), 'energy from the check-in');
  ok(!/undefined|NaN/.test(x), 'no undefined');
});
test('50 agents #50: season goal and this week\'s focus are in the export', () => {
  const c = LD.state.custom = LD.state.custom || {}, keep = [c.goal, c.focus];
  c.goal = { t: 'Sub-20 5 km', date: '2027-06-01', b: null }; c.focus = { [LD.monday(LD.T())]: 'Sleep by 22:30' };
  const x = LD.claudeExport();
  ok(/Season goal: Sub-20 5 km · 2027-06-01/.test(x) && /Week focus: Sleep by 22:30/.test(x), (x.match(/Season goal.*|Week focus.*/g) || []).join(' | '));
  c.goal = keep[0]; c.focus = keep[1];
});
test('Spec 7.4: a plan block after the new instructions (weekB, pm, pmB, ab, opt) passes the import without warnings', () => {
  const blk = { lifedash: 1, summary: 't', plan: { week: week, weekB: week.slice().reverse(), pm: pm, pmB: ['', '', cardio, '', '', '', ''], ab: { '2027-01-04': 'B' },
    sessions: { OPTX: { t: 'Optional mobility', d: '20 min', k: 'c', min: 20, opt: 1 } } } };
  el('#cl-imp').value = '```lifedash\n' + JSON.stringify(blk) + '\n```';
  LD.ACT.clCheck();
  ok(LD.ui.clPrev && !LD.ui.clErr, 'parsed: ' + LD.ui.clErr);
  ok(!(LD.ui.clPrev.warn || []).length, 'warnings: ' + JSON.stringify(LD.ui.clPrev.warn));
});
test('Spec 7: the project instructions explain weekB, pm, pmB, ab and opt; the button says what is included', () => {
  const src = fs.readFileSync(path.join(dir, '..', 'js', 'app.js'), 'utf8');
  for (const w of ['"weekB"', '"pm"', '"pmB"', '"plan.ab"', '"opt"']) ok(src.indexOf(w) >= 0, w);
  ok(/Includes how you felt and your notes\./.test(src));
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
