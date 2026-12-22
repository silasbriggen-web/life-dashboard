/* Progress page: records, form, curves appear only with data. Run: node tests/progress.test.mjs
   Loads the real app scripts with a tiny fake DOM (no framework, no dependencies). */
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
for (const f of ['config', 'plan', 'ampel', 'watch', 'review', 'lift', 'app', 'sync', 'garmin', 'brief', 'os']) {
  vm.runInThisContext(fs.readFileSync(path.join(dir, '..', 'js', f + '.js'), 'utf8'), { filename: f + '.js' });
}

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); }
}
const ok = (v, m) => { if (!v) throw new Error(m || 'expected true'); };
const LD = g.LD, G = g.LDGarmin, T = LD.T();
const view = () => el('#view').innerHTML;
const progHtml = () => { LD.ui.tab = 'prog'; LD.render(); return view(); };
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('no import data: no records, form or curves sections', () => {
  const h = progHtml();
  ok(h.length > 100, 'page renders');
  for (const w of ['>Records<', 'Fitness, fatigue, form', 'Power curve', 'Pace curve']) ok(!h.includes(w), w + ' must be hidden');
});

const rows = G.rows();
for (let i = 89; i >= 0; i--) rows[LD.add(T, -i)] = { ctl: 40 + (90 - i) / 10, atl: 45 + ((i * 7) % 13) };
const pace = (t5, t10) => ({ x: [1000, 5000, 10000], v: [t5 / 5, t5, t10] });
rows[T].curves = { at: T, pace: { all: Object.assign(pace(1200, 2500), { d: ['2026-05-01', '2026-06-02', '2026-07-03'] }), year: pace(1260, 2600), d42: pace(1290, 2650) } };
rows[T].records = { ftp: { w: 230, since: '2026-09-01' }, long_ride: { km: 61.2, min: 131, date: '2026-10-05' }, long_run: { km: 14.1, min: 80, date: '2026-11-02' } };

test('records show 5 km, FTP, longest ride and run with dates', () => {
  const t = text(progHtml());
  ok(t.includes('Records'), 'Records');
  ok(t.includes('20:00'), '5 km time 20:00'); ok(t.includes('230 W'), 'FTP'); ok(t.includes('61.2 km'), 'longest ride'); ok(t.includes('14.1 km'), 'longest run');
  ok(!t.includes('Best 20 min'), 'no power record without power data');
});
test('form chart and one-sentence explanation', () => {
  const h = progHtml();
  ok(h.includes('Fitness, fatigue, form'), 'section'); ok(text(h).includes('Form is fitness minus fatigue'), 'explanation');
});
test('pace curve with 12 months vs 42 days; power curve stays hidden without data', () => {
  const h = progHtml();
  ok(h.includes('Pace curve') && h.includes('Last 42 days'), 'pace curve');
  ok(!h.includes('Power curve'), 'no power curve');
  ok(!/NaN|undefined|Infinity/.test(h), 'no NaN/undefined in the page');
});
test('power data adds the curve and best-20-min record', () => {
  const pw = { x: [5, 60, 300, 1200, 3600], v: [800, 420, 300, 250, 220], d: [null, null, null, '2026-08-08', null] };
  rows[T].curves.power = { all: pw, year: { x: pw.x, v: pw.v }, d42: { x: pw.x, v: pw.v.map(v => v - 10) } };
  const h = progHtml(), t = text(h);
  ok(h.includes('Power curve'), 'power curve'); ok(t.includes('Best 20 min') && t.includes('250 W'), 'best 20 min');
  ok(!/NaN|undefined|Infinity/.test(h), 'no NaN/undefined');
});
test('garbage in curves does not break the page', () => {
  rows[T].curves = { power: { year: { x: [60], v: [null] } }, pace: 'x' };
  rows[T].records = { ftp: null, long_ride: {} };
  const h = progHtml(); ok(h.length > 100); const m = /NaN|undefined/.exec(h); ok(!m, m && h.slice(m.index - 150, m.index + 40));
});
test('activity extras: intervals and running dynamics', () => {
  rows[T].activities = [{ id: 'x1', type: 'running', min: 50, km: 10, hr: 150, intv: ['4x 3m'], laps: 5, stride: 1.1, gct: 240, vert: 8.4 }];
  const t = text(g.LDOS.cardioDay(T)); ok(t.includes('Intervals: 4x 3m'), 'intervals ' + t.slice(0, 300)); ok(t.includes('Ground contact'), 'dynamics');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
