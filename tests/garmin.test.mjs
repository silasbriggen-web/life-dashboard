/* Watch data in the app (js/garmin.js + Today): scale values, freshness, honest load messages, curves that never
   disappear (Audit 4, 23 Dec 2026). Loads the real app scripts with a tiny fake DOM and a fake Supabase client.
   Synthetic values only. Run: node tests/garmin.test.mjs */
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
const nav = { onLine: true, userAgent: 'node', clipboard: null };
Object.defineProperty(g, 'navigator', { value: nav, configurable: true });
g.location = { hostname: 'x', protocol: 'file:', search: '', hash: '', href: 'file:///x' };
g.innerWidth = 400; g.scrollY = 0; g.scrollTo = () => {}; g.addEventListener = () => {};
g.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
g.fetch = () => Promise.reject(new Error('offline'));
g.setInterval = () => 0; g.requestAnimationFrame = f => setTimeout(f, 0);
const load = f => vm.runInThisContext(fs.readFileSync(path.join(dir, '..', 'js', f + '.js'), 'utf8'), { filename: f + '.js' });
for (const f of ['config', 'plan', 'ampel', 'watch', 'review', 'lift', 'app', 'sync']) load(f);

const LD = g.LD, T = LD.T(), old = LD.add(T, -150), mid = LD.add(T, -10);
/* the device saw a scale weight 150 days ago (outside the 120-day window) and one 10 days ago; Garmin has other weights */
store[LD.KEY + '.garmin'] = JSON.stringify({
  rows: { [old]: { weight_kg: 80 }, [LD.add(T, -3)]: { hrv: 50, curves: { at: T, pace: { all: { x: [5000], v: [1500] } } }, records: { ftp: { w: 230 } } } },
  scale: { [old]: 70, [mid]: 71 }, at: null
});
/* fake Supabase: every query answers what server[table] says (or an error) */
const server = { garmin_daily: () => ({ data: [], error: null }), scale_weights: () => ({ data: [], error: null }) };
const sb = { from(tbl) { const q = { select: () => q, eq: () => q, gte: () => q, order: () => q, then: (a, b) => Promise.resolve(server[tbl]()).then(a, b) }; return q; } };
let signedIn = true;
g.LDSync = Object.assign({}, g.LDSync, { client: () => sb, user: () => (signedIn ? { id: 'u1' } : null) });
/* weather for today: frost at 06:00, mild at 17:00 */
store[LD.KEY + '.weather8'] = JSON.stringify({ at: Date.now(), d: {
  daily: { time: [T], temperature_2m_max: [9], temperature_2m_min: [-3], precipitation_probability_max: [10], weather_code: [0] },
  hourly: { time: [T + 'T06:00', T + 'T17:00'], temperature_2m: [-2, 8], precipitation_probability: [0, 10], weather_code: [0, 0] } } });
/* a morning brief made 40 hours ago */
const briefMade = new Date(Date.now() - 40 * 3600e3);
store[LD.KEY + '.brief'] = JSON.stringify({ at: Date.now(), d: { generated: briefMade.toISOString(), news: [{ t: 'Headline one', l: 'https://example.org/1', d: briefMade.toISOString() }], sport: [], science: [] } });
for (const f of ['garmin', 'brief', 'os']) load(f);
const G = g.LDGarmin;

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.stack)); }
}
const ok = (v, m) => { if (!v) throw new Error(m || 'expected true'); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m ? m + ': ' : '') + 'expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); };
const todayText = () => { LD.ui.tab = 'today'; LD.ui.osD = null; LD.render(); return el('#view').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); };
const iso = h => new Date(Date.now() - h * 3600e3).toISOString();

await test('Audit 4 / 21: the scale beats Garmin also for days older than the 120-day window', async () => {
  server.garmin_daily = () => ({ data: [{ date: mid, data: { weight_kg: 81, hrv: 55 }, updated_at: iso(1) }], error: null });
  server.scale_weights = () => ({ data: [{ date: mid, kg: 71 }], error: null });
  const r = await G.refresh();
  ok(r.ok, 'refresh ok');
  eq(LD.state.weights[old], 70, 'old scale weight, not the Garmin 80');
  eq(LD.state.weights[mid], 71, 'scale weight in the window');
});

await test('Audit 4 / 21: when the scale table cannot be read, the weigh-ins seen before stay (Garmin does not take over)', async () => {
  delete LD.state.weights[mid]; delete LD.state.gsrc['weights|' + mid];
  server.scale_weights = () => ({ data: null, error: { message: 'boom' } });
  await G.refresh();
  eq(LD.state.weights[mid], 71, 'still the scale value');
});

await test('Audit 4 high: the newest day counts only with real watch values; a row with only curves does not', async () => {
  server.garmin_daily = () => ({ data: [
    { date: LD.add(T, -4), data: { hrv: 52, sleep_h: 7 }, updated_at: iso(30) },
    { date: T, data: { curves: { at: T, pace: { all: { x: [5000], v: [1490] } } } }, updated_at: iso(30) }], error: null });
  server.scale_weights = () => ({ data: [], error: null });
  await G.refresh();
  eq(G.latest(), LD.add(T, -4), 'the day with HRV, not today');
  const t = todayText();
  ok(/No new watch data since/.test(t), 'warning on Today: ' + (t.match(/Now.{0,200}/) || [''])[0]);
  ok(/last import 30 h ago/.test(t), 'import age in the warning');
});

await test('Audit 4: "import X h ago" next to the watch data; no warning when fresh', async () => {
  server.garmin_daily = () => ({ data: [{ date: T, data: { hrv: 55, rhr: 48, sleep_h: 7.5 }, updated_at: iso(2) }], error: null });
  await G.refresh();
  const t = todayText();
  ok(/Watch data from today · import 2 h ago/.test(t), (t.match(/Now.{0,120}/) || [''])[0]);
  ok(!/No new watch data/.test(t), 'no warning');
});

await test('Audit 4: curves and records never disappear when the newer rows come without them', async () => {
  server.garmin_daily = () => ({ data: [{ date: T, data: { hrv: 55 }, updated_at: iso(1) }], error: null });
  await G.refresh();
  ok(G.curves() && G.curves().pace, 'curves still there');
  eq(G.records().ftp.w, 230);
});
await test('50 agents #31: curves and records are kept once, not in every stored row', async () => {
  server.garmin_daily = () => ({ data: [
    { date: LD.add(T, -1), data: { hrv: 50, curves: { at: T, pace: { all: { x: [5000], v: [1480] } } }, records: { ftp: { w: 240 } } }, updated_at: iso(1) },
    { date: T, data: { hrv: 55, curves: { at: T, pace: { all: { x: [5000], v: [1470] } } }, records: { ftp: { w: 241 } } }, updated_at: iso(1) }], error: null });
  await G.refresh();
  const R = G.rawRows();
  ok(!Object.keys(R).some(d => R[d].curves || R[d].records), 'no row keeps its own copy');
  eq(G.curves().pace.all.v[0], 1470, 'the newest curves'); eq(G.records().ftp.w, 241, 'the newest records');
  eq(R[T].hrv, 55, 'the watch values stay');
});

await test('Spec 5 A: two shells in 7 days give "Watch details are missing since …"', async () => {
  server.garmin_daily = () => ({ data: [{ date: LD.add(T, -2), data: { hrv: 50, stub_n: 1 }, updated_at: iso(1) },
    { date: T, data: { hrv: 55, stub_n: 1 }, updated_at: iso(1) }], error: null });
  await G.refresh();
  ok(/Watch details are missing since/.test(todayText()));
});

await test('Task: "loaded" only on real success; an error or no sign-in says so', async () => {
  server.garmin_daily = () => ({ data: null, error: { message: 'JWT expired' } });
  let r = await G.refresh();
  ok(!r.ok && /Could not load watch data: JWT expired/.test(G.resultText(r)), G.resultText(r));
  ok(/Last load failed: JWT expired/.test(todayText()), 'error on Today');
  LD.ACT.garminRefresh(); await new Promise(res => setTimeout(res, 0)); await new Promise(res => setTimeout(res, 0));
  ok(!/loaded/i.test(el('#toast').textContent), 'toast: ' + el('#toast').textContent);
  nav.onLine = false; r = await G.refresh(); ok(/Offline/.test(G.resultText(r))); nav.onLine = true;
  signedIn = false; r = await G.refresh(); ok(/Sign in/.test(G.resultText(r))); signedIn = true;
  server.garmin_daily = () => ({ data: [{ date: T, data: { hrv: 55 }, updated_at: iso(0) }], error: null });
  r = await G.refresh(); ok(/Watch data loaded · newest: today/.test(G.resultText(r)), G.resultText(r));
});

await test('Agent 24: the run hint uses the weather at the run’s own time (06:00 frost, not 17:00), and an evening run counts', async () => {
  const B = g.LDBrief, run = { id: 'RUN', t: 'Easy run' }, lift = { id: 'UA', t: 'Upper A', k: 's' };
  const am = B.weatherInfo(T, [{ p: run, at: '06:00' }]);
  ok(/Run at 06:00: -2°/.test(am.run) && /Treadmill/.test(am.run), am.run);
  const pm = B.weatherInfo(T, [{ p: lift, at: '06:00' }, { p: run, at: '17:00' }]);
  ok(/Run at 17:00: 8°/.test(pm.run) && !/Treadmill/.test(pm.run), pm.run);
  eq(B.weatherInfo(T, [{ p: run, at: '06:00', done: true }]).run, '', 'done: no hint');
  eq(B.weatherInfo(T, [{ p: lift, at: '06:00' }]).run, '', 'no run: no hint');
});

await test('Audit 4: sleep quality 1 (best on intervals.icu) shows as "Great", not "1 / 4"', async () => {
  server.garmin_daily = () => ({ data: [{ date: T, data: { hrv: 55, sleep_h: 7.5, sleep_q: 1 }, updated_at: iso(0) }], error: null });
  await G.refresh();
  LD.ui.tab = 'today'; LD.ACT.osD({ dataset: { t: 'sleep' } });
  const h = el('#view').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  ok(/Quality Great/.test(h) && !/\/ 4/.test(h), (h.match(/Last night.{0,160}/) || [''])[0]);
  LD.ui.osD = null;
});

await test('Audit 4: the brief shows its local time and "outdated" after 30 h', async () => {
  const t = todayText(), hm = String(briefMade.getHours()).padStart(2, '0') + ':' + String(briefMade.getMinutes()).padStart(2, '0');
  ok(t.indexOf('· ' + hm + ' · outdated') >= 0, (t.match(/Morning brief.{0,80}/) || [''])[0]);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
