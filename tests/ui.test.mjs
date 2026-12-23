/* Operation of the pages (Dec 2026 UI audit): keys and swipes, sheets, gym log, charts, wake lock.
   Run: node tests/ui.test.mjs. Loads the real app scripts with a tiny fake DOM; document listeners are kept,
   so key and touch events can be sent like in a browser. Synthetic data only. */
import fs from 'fs';
import vm from 'vm';
import path from 'path';
import { fileURLToPath } from 'url';
const dir = path.dirname(fileURLToPath(import.meta.url));

/* a fixed clock: Tuesday 22 Dec 2026, 10:00 local time (keeps ticking, so ids from Date.now() stay unique) */
{ const RD = Date, t0 = new RD(2026, 11, 22, 10, 0).getTime(), r0 = RD.now(), now = () => t0 + (RD.now() - r0);
  globalThis.Date = class extends RD { constructor(...a) { if (a.length) super(...a); else super(now()); } static now() { return now(); } }; }
const els = {};
const mk = () => ({ innerHTML: '', textContent: '', value: '', className: '', style: {}, dataset: {}, children: [],
  classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
  addEventListener() {}, removeEventListener() {}, setAttribute() {}, getAttribute() { return null; }, removeAttribute() {}, hasAttribute() { return false; },
  appendChild() {}, remove() {}, insertAdjacentHTML() {}, querySelector: () => null, querySelectorAll: () => [], closest: () => null,
  focus() {}, blur() {}, click() {}, scrollTo() {}, scrollIntoView() {}, getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 }) });
const el = s => els[s] || (els[s] = mk());
const store = {};
const H = {};
const g = globalThis;
g.window = g;
g.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
g.document = { querySelector: s => (s[0] === '#' ? el(s) : null), querySelectorAll: () => [], getElementById: id => el('#' + id),
  addEventListener(t, f) { (H[t] = H[t] || []).push(f); }, removeEventListener() {}, createElement: () => mk(), body: mk(), head: mk(), documentElement: mk(),
  visibilityState: 'visible', activeElement: null, title: '' };
const wl = { req: 0, rel: 0, live: 0 };
Object.defineProperty(g, 'navigator', { value: { onLine: false, userAgent: 'node', clipboard: null,
  wakeLock: { request: () => { wl.req++; wl.live++; const s = { released: false, release() { if (!s.released) { s.released = true; wl.rel++; wl.live--; } return Promise.resolve(); }, addEventListener() {} }; return Promise.resolve(s); } } },
  configurable: true });
g.location = { hostname: 'x', protocol: 'file:', search: '', hash: '', href: 'file:///x' };
g.innerWidth = 390; g.scrollY = 0; g.scrollTo = () => {}; g.addEventListener = () => {};
g.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
g.fetch = () => Promise.reject(new Error('offline'));
g.setInterval = () => 1; g.clearInterval = () => {}; g.requestAnimationFrame = f => setTimeout(f, 0);
for (const f of ['config', 'plan', 'ampel', 'watch', 'review', 'lift', 'app', 'sync', 'garmin', 'brief', 'os']) {
  vm.runInThisContext(fs.readFileSync(path.join(dir, '..', 'js', f + '.js'), 'utf8'), { filename: f + '.js' });
}

let pass = 0, fail = 0;
const queue = [];
const test = (name, fn) => queue.push([name, fn]);
const ok = (v, m) => { if (!v) throw new Error(m || 'expected true'); };
const LD = g.LD, T = LD.T();
const view = () => el('#view').innerHTML;
const send = (type, ev) => (H[type] || []).forEach(f => f(Object.assign({ preventDefault() {}, target: null }, ev)));
const key = k => send('keydown', { key: k });
const btn = ds => ({ dataset: ds, closest: () => null });

test('arrow keys change the day in Training, but not behind an open sheet or a detail page', () => {
  LD.ui.tab = 'train'; LD.ui.date = T; LD.ui.osSheet = null; LD.ui.osD = null; LD.render();
  key('ArrowRight'); ok(LD.ui.date === LD.add(T, 1), 'no sheet: next day');
  LD.ui.date = T;
  LD.ACT.osSheet(btn({ t: 'after', d: T, k: 'main' }));
  key('ArrowRight'); key('ArrowLeft');
  ok(LD.ui.date === T, 'sheet open: the day stays'); ok(LD.ui.osSheet, 'sheet stays open');
  key('Escape'); ok(!LD.ui.osSheet, 'Esc closes the sheet');
  LD.ui.osD = { t: 'week', d: LD.monday(T) };
  key('ArrowLeft'); ok(LD.ui.date === T, 'detail page: the day stays');
  key('Escape'); ok(!LD.ui.osD, 'Esc goes back from a detail page');
});
test('arrow keys change the week in Plan, not behind a sheet', () => {
  LD.ui.tab = 'cal'; LD.ui.osw = LD.monday(T); LD.render();
  LD.ACT.osSheet(btn({ t: 'adjust', d: T }));
  key('ArrowRight'); ok(LD.ui.osw === LD.monday(T), 'week stays behind the sheet');
  LD.ui.osSheet = null; key('ArrowRight'); ok(LD.ui.osw === LD.add(LD.monday(T), 7), 'without a sheet: next week');
  LD.ui.osw = null;
});
test('a sideways swipe in Training does nothing while a sheet is open', () => {
  LD.ui.tab = 'train'; LD.ui.date = T; LD.ui.tmode = 'cardio'; LD.render(); /* no sets on the page: swiping is allowed */
  LD.ACT.osSheet(btn({ t: 'adjust', d: T }));
  send('touchstart', { touches: [{ clientX: 300, clientY: 100 }] });
  send('touchend', { changedTouches: [{ clientX: 100, clientY: 105 }], target: { closest: () => null } });
  ok(LD.ui.date === T, 'day unchanged behind the sheet');
  LD.ui.osSheet = null;
  send('touchstart', { touches: [{ clientX: 300, clientY: 100 }] });
  send('touchend', { changedTouches: [{ clientX: 100, clientY: 105 }], target: { closest: () => null } });
  ok(LD.ui.date === LD.add(T, 1), 'without a sheet the swipe pages');
  LD.ui.date = T; LD.ui.tmode = 'day';
});
test('the rest timer has its own class; rest-day marks keep theirs', () => {
  const css = fs.readFileSync(path.join(dir, '..', 'css', 'app.css'), 'utf8') + fs.readFileSync(path.join(dir, '..', 'css', 'os.css'), 'utf8');
  ok(!/(^|[\s,}])\.rest[\s{.:,]/m.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'no bare .rest rule (it hid rest chips and dots)');
  ok(/\.rtimer\{position:fixed/.test(css), 'timer rule');
});

test('Strength in Progress: 8 lifts first, «Show all» for the rest; pull-ups and dips have their own curves', () => {
  const ids = ['sq', 'bp', 'cr', 'bss', 'lr', 'idb', 'cab', 'sp', 'fp', 'rdl', 'lp', 'lat'];
  const st = LD.state;
  ids.forEach((id, i) => st.sessions.push({ id: 'x' + i, date: LD.add(T, -20 + i), type: 'A', sets: { [id]: [{ kg: 40 + i, reps: 8 }] } }));
  [[-14, 0, 6], [-7, 2.5, 6], [-2, 5, 7]].forEach((q, i) => st.sessions.push({ id: 'p' + i, date: LD.add(T, q[0]), type: 'B', sets: { pu: [{ kg: q[1], reps: q[2] }], dip: [{ kg: null, reps: 8 + i }] } }));
  LD.ui.tab = 'prog'; LD.ui.osD = null; LD.ui.liftAll = false; LD.render();
  let h = view();
  const n = (h.match(/data-t="lift"/g) || []).length;
  ok(n === 8, '8 lifts at first, got ' + n);
  ok(/data-a="osLiftAll"[^>]*>Show all 14 lifts/.test(h), 'Show all button with the count');
  LD.ACT.osLiftAll(); h = view();
  ok((h.match(/data-t="lift"/g) || []).length === 14, 'all 14 after Show all');
  ok(h.includes('data-id="pu"') && h.includes('data-id="dip"'), 'pull-ups and dips listed');
  LD.ACT.osD(btn({ t: 'lift', id: 'pu' })); h = view();
  ok(h.includes('Best reps per session') && h.includes('Added weight per session'), 'pull-ups: reps and added weight curves');
  ok(h.includes('BW+5×7'), 'best set with added weight'); ok(!/No sets yet|NaN|undefined/.test(h), 'no empty state, no NaN');
  LD.ACT.osBack();
  LD.ACT.osD(btn({ t: 'lift', id: 'dip' })); h = view();
  ok(h.includes('Best reps per session') && !h.includes('Added weight per session'), 'dips without added weight: reps curve only');
  LD.ACT.osBack(); LD.ui.liftAll = false;
  st.sessions = st.sessions.filter(z => !/^[xp]\d/.test(z.id));
});

const tick = () => new Promise(r => setTimeout(r, 5));
const gym = () => { LD.ui.tab = 'train'; LD.ui.date = T; LD.ui.tmode = 'A'; LD.ui.osSheet = null; LD.ui.osD = null; LD.render(); };
test('the screen stays on while a workout runs and is let go at Finish', async () => {
  gym();
  ok(wl.live === 0, 'no lock before the first set');
  LD.ACT.setOk(btn({ ex: 'sq', i: '0' })); await tick();
  ok(wl.live === 1, 'lock after the first ✓ (' + wl.req + ' requests)');
  LD.ACT.setOk(btn({ ex: 'sq', i: '1' })); await tick();
  ok(wl.req === 1, 'asked once, not per set');
  LD.ui.armed = 'finish'; LD.ACT.finish(); await tick();
  ok(wl.live === 0 && wl.rel === 1, 'let go at Finish');
  LD.ACT.sumDone();
  LD.state.sessions = LD.state.sessions.filter(z => z.date !== T);
});
test('rest timer and values not ticked yet survive a reload of the app', async () => {
  gym();
  LD.ACT.stp(btn({ ex: 'bp', i: '0', f: 'kg', d: '2.5' }));
  LD.ACT.setOk(btn({ ex: 'sq', i: '0' }));
  const live = JSON.parse(store[LD.KEY + '.live'] || 'null');
  ok(live && live.day === T, 'saved on this device'); ok(live.rest && live.rest.end > Date.now(), 'rest end saved');
  ok(Object.keys(live.draft || {}).some(k => /\|bp\|0$/.test(k)), 'draft of bench press set 1 saved');
  /* a reload: the memory is gone, the saved state brings both back */
  LD.ACT.restStop(); store[LD.KEY + '.live'] = JSON.stringify(live); LD.ui.draft = {};
  LD.liveLoad();
  ok(LD.restLeft() > 0, 'timer runs again with the time left'); ok(Object.keys(LD.ui.draft).length === 1, 'draft back');
  LD.ACT.restStop(); LD.ui.draft = {}; LD.ACT.stp(btn({ ex: 'bp', i: '0', f: 'kg', d: '0' })); LD.ui.draft = {};
  LD.state.sessions = LD.state.sessions.filter(z => z.date !== T);
  await tick(); ok(wl.live === 0, 'no lock left');
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
