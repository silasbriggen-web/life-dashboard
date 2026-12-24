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

/* Smart Sets, Say It Once, Back to the Bar (Dec 2026 gym log) */
const past = () => LD.state.sessions.push({ id: 'ss-past', date: LD.add(T, -7), type: 'A', sets: { bp: [60, 60, 60, 60].map(kg => ({ kg, reps: 8 })) } });
const clean = () => { LD.ACT.restStop(); LD.ui.draft = {}; LD.state.sessions = LD.state.sessions.filter(q => q.date !== T && q.id !== 'ss-past'); LD.render(); };
const bpNow = () => LD.setsNow('A', LD.EXALL.bp, T);
const bpSet = i => LD.state.sessions.find(q => q.date === T && q.type === 'A').sets.bp[i];
test('«3+ left» logs the set with its RIR, starts the rest and steps the next set up once, with reason and Keep', () => {
  past(); gym();
  ok(/data-a="rir"[^>]*>3\+ left</.test(view()), 'effort keys on open sets');
  LD.ACT.rir(btn({ ex: 'bp', i: '0', v: '3' }));
  ok(JSON.stringify(bpSet(0)) === JSON.stringify({ kg: 60, reps: 8, rir: 3 }), 'logged with RIR: ' + JSON.stringify(bpSet(0)));
  ok(LD.restLeft() > 0, 'rest runs');
  ok(/62\.5 kg × 8/.test(JSON.parse(store[LD.KEY + '.live']).rest.next), 'rest bar names the next value');
  const n = bpNow();
  ok(n[1].kg === 62.5 && n[1].src === 'live' && n[2].kg === 60, 'only the next set one step up: ' + n.map(o => o.kg));
  ok(view().includes('↑ 62.5 kg · set 1 had room') && view().includes('>Keep 60 kg<'), 'reason and Keep shown');
  LD.ACT.liveKeep(btn({ ex: 'bp', i: '1', v: '60' }));
  ok(bpNow()[1].kg === 60 && bpNow()[1].src === 'own', 'Keep: own value, no step');
  LD.ACT.setOk(btn({ ex: 'bp', i: '1' }));
  ok(bpSet(1).kg === 60 && bpSet(1).rir === undefined, '✓ still logs without RIR');
  LD.ACT.rir(btn({ ex: 'bp', i: '1', v: '2' }));
  ok(bpSet(1).rir === 2 && LD.state.sessions.find(q => q.date === T).sets.bp.filter(x => x && x.reps != null).length === 2, 'on a logged set the key only corrects the RIR');
  clean();
});
test('pain today or a red light: no step up inside the session; a cut still comes', () => {
  past(); gym();
  const fb0 = LD.state.fb; LD.state.fb = Object.assign({}, fb0, { [T + '|main']: { pain: 'knee' } });
  LD.ACT.rir(btn({ ex: 'bp', i: '0', v: '3' }));
  ok(bpNow().every(o => o.kg <= 60), 'pain: never up ' + bpNow().map(o => o.kg));
  LD.ACT.setOk(btn({ ex: 'bp', i: '0' })); /* take back, log 4 reps at RIR 0 */
  LD.ACT.stp(btn({ ex: 'bp', i: '0', f: 'reps', d: '-4' })); LD.ACT.rir(btn({ ex: 'bp', i: '0', v: '0' }));
  ok(bpNow()[1].kg === 57.5 && bpNow()[1].dir === 'down', 'fell short: one step down even with pain');
  LD.state.fb = fb0; clean();
});
test('Say It Once: + on set 1 goes to every open set after it; a logged set stays', () => {
  past(); gym();
  LD.ACT.stp(btn({ ex: 'bp', i: '1', f: 'kg', d: '2.5' }));
  ok(JSON.stringify(bpNow().map(o => o.kg)) === '[60,62.5,62.5,62.5]', 'from set 2 on: ' + bpNow().map(o => o.kg));
  ok(view().includes('62.5 kg carried from set 2'), 'said under the set');
  LD.ACT.setOk(btn({ ex: 'bp', i: '0' }));
  ok(bpSet(0).kg === 60, 'set 1 logged at its own 60');
  LD.ACT.stp(btn({ ex: 'bp', i: '3', f: 'kg', d: '-5' }));
  ok(JSON.stringify(bpNow().map(o => o.kg)) === '[60,62.5,62.5,57.5]', 'own value wins: ' + bpNow().map(o => o.kg));
  clean();
});
test('Say It Once while typing: the open sets after it change in place, the page is not redrawn (the next ✓ tap stays)', () => {
  past(); gym();
  const field = (i, v) => ({ value: v, dataset: { ex: 'bp', i: String(i), f: 'kg' }, classList: { contains: c => c === 'sin', remove() {} } });
  const rows = [1, 2, 3].map(i => field(i, '60')), qa = document.querySelectorAll;
  document.querySelectorAll = s => (/input\.sin/.test(s) ? rows : []);
  const before = view(); el('#view').innerHTML = 'MARK';
  send('input', { target: field(0, '65') });
  document.querySelectorAll = qa;
  ok(el('#view').innerHTML === 'MARK', 'no redraw while typing');
  ok(rows.every(r => r.value === '65'), 'sets 2–4 show 65: ' + rows.map(r => r.value));
  ok(bpNow().every(o => o.kg === 65), 'and log 65');
  el('#view').innerHTML = before; clean();
});
test('Back to the Bar: a reload goes back to the log only within 90 min of the last set', () => {
  const now = Date.now();
  ok(LD.resumeWanted({ last: now - 30 * 60e3 }, now), '30 min: back to the log');
  ok(!LD.resumeWanted({ last: now - 91 * 60e3 }, now), '91 min: Today as usual');
  ok(LD.resumeWanted({ start: now - 10 * 60e3 }, now) && LD.resumeWanted({}, now), 'start only or no time: back');
  ok(!LD.resumeWanted(null, now), 'no workout');
});

test('pace chart: m:ss on the axis (not whole minutes), faster on top, date and value per point', () => {
  const O = g.LDOS, d = i => LD.add(T, -30 + i * 3);
  const pts = [5.2, 5.5, 5.9, 5.35].map((v, i) => ({ d: d(i), v }));
  const mss = v => { const t = Math.round(v * 60); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
  const s = O.lineSvg([{ pts }], { label: 'Trend', w: 640, h: 150, fy: mss, invert: 1, unit: ' /km' });
  const labs = [...s.matchAll(/text-anchor="end">([^<]+)</g)].map(m => m[1]);
  ok(labs.includes('5:12') && labs.includes('5:54'), 'axis in m:ss: ' + labs.join(', '));
  const yOf = v => +s.match(new RegExp('y="([\\d.]+)" text-anchor="end">' + v + '<'))[1];
  ok(yOf('5:12') < yOf('5:54'), 'faster pace higher up');
  ok((s.match(/class="os-hit"/g) || []).length === 4, 'one tap target per run');
  ok(s.includes('data-tip="' + LD.fmtD(d(0)) + ' · 5:12 /km"'), 'tip with date and pace');
  ok(/class="os-chart" tabindex="0"/.test(s) && s.includes('os-tipout'), 'focusable, with a read-out');
});
test('narrow ranges get a decimal on the axis; phone charts are as wide as the panel', () => {
  const pts = [7.2, 7.6, 7.9].map((v, i) => ({ d: LD.add(T, -i), v }));
  ok(g.LDOS.paceMS(299.6) === '5:00' && g.LDOS.paceMS(245) === '4:05', 'pace m:ss rounds first (50 agents #14): ' + g.LDOS.paceMS(299.6));
  const SM = g.LDOS.sessMin, y = LD.add(LD.T(), -1);
  ok(SM({ type: 'A', date: y, start: 1e12, last: 1e12 + 35 * 60000 }) === 35 && SM({ type: 'A', date: y }) === 50 && SM({ type: 'A', date: y, min: 61, start: 0, last: 1 }) === 61,
    'strength without Finish counts first to last set (50 agents #45)');
  const EC = g.LDOS.e1Clean([{ date: 'a', v: 40 }, { date: 'b', v: 50 }, { date: 'c', v: 70 }, { date: 'd', v: 165 }]);
  ok(!EC.odd.has('c') && EC.odd.has('d'), 'e1RM: progress to 1.75× stays, a kg/lb slip goes (50 agents #13)');
  const s = g.LDOS.lineSvg([{ pts }], { label: 'Sleep', w: 640, h: 150 });
  const labs = [...s.matchAll(/text-anchor="end">([^<]+)</g)].map(m => m[1]);
  labs.length = 3; /* the three axis numbers (the end date is the last right-aligned text) */
  ok(new Set(labs).size === 3 && labs.some(l => l.includes('.')), 'distinct decimal labels: ' + labs.join(', '));
  ok(/viewBox="0 0 314 150"/.test(s), 'viewBox width follows the 390 px phone: ' + s.match(/viewBox="[^"]+"/)[0]);
});
test('a chart point can be picked by tap and by arrow keys', () => {
  const mkHit = tip => { const h = { tip, on: false, classList: { toggle: (c, v) => { h.on = v; } }, getAttribute: () => tip }; return h; };
  const hits = ['a', 'b', 'c'].map(mkHit), out = { textContent: '' };
  const box = { dataset: {}, classList: { contains: c => c === 'os-chart' }, querySelectorAll: () => hits, querySelector: () => out };
  hits.forEach(h => { h.closest = s => (s === '.os-hit' ? h : s === '.os-chart' ? box : null); });
  send('click', { target: hits[1] });
  ok(out.textContent === 'b' && hits[1].on, 'tap shows that point');
  send('keydown', { key: 'ArrowRight', target: box }); ok(out.textContent === 'c', 'right arrow: next point');
  send('keydown', { key: 'Home', target: box }); ok(out.textContent === 'a' && hits[0].on && !hits[2].on, 'Home: first point');
  LD.ui.tab = 'train'; LD.ui.date = T; send('keydown', { key: 'ArrowLeft', target: { closest: s => (/os-chart/.test(s) ? box : null), classList: { contains: () => false } } });
  ok(LD.ui.date === T, 'arrows on a chart do not change the day');
});

test('a second ✓ takes a set back (values kept), Undo logs it again', () => {
  gym();
  LD.ACT.setOk(btn({ ex: 'sq', i: '0' }));
  const z = () => LD.state.sessions.find(q => q.date === T && q.type === 'A'), set = () => z().sets.sq[0];
  const was = JSON.stringify(set()); ok(set().reps != null, 'logged');
  LD.ACT.setOk(btn({ ex: 'sq', i: '0' }));
  ok(set().reps == null, 'taken back'); ok(/taken back/.test(el('#toast').textContent), 'toast says so');
  ok(view().includes('value="' + JSON.parse(was).reps + '"'), 'the reps stay in the field as a draft');
  LD.ACT.setRedo(); ok(JSON.stringify(set()) === was, 'Undo: the same set again');
  LD.ACT.setOk(btn({ ex: 'sq', i: '0' })); LD.ACT.setOk(btn({ ex: 'sq', i: '0' }));
  ok(set().reps != null, 'taken back and ticked again: logged with the same values');
  ok(/aria-pressed="true"[^>]*aria-label="Logged, tap to take it back: set 1/.test(view()), 'state said to screen readers');
  LD.ACT.restStop(); LD.ui.draft = {}; LD.state.sessions = LD.state.sessions.filter(q => q.date !== T);
});
test('manual cardio: minutes needed, feel 1–10, numbers only', () => {
  const c = LD.cardioCheck;
  ok(/minutes/.test(c({ m: '' })), 'empty form refused'); ok(/minutes/.test(c({ m: 'abc' })), 'text minutes refused');
  ok(/Feel/.test(c({ m: '40', f: '99' })), 'feel 99 refused'); ok(/numbers/.test(c({ m: '40', d: 'x' })), 'text distance refused');
  ok(c({ m: '40', d: '10,5', w: '', h: '140', f: '7' }) === '', 'a full entry passes');
  LD.ui.tab = 'train'; LD.ui.tmode = 'cardio'; LD.render();
  const n = LD.state.sessions.length; el('#cd-m').value = ''; LD.ACT.addCardio();
  ok(LD.state.sessions.length === n, 'nothing saved'); LD.ui.tmode = 'day';
});
test('«How did it go?» only after the session, not on a day ahead', () => {
  LD.ui.tab = 'train'; LD.ui.tmode = 'day'; LD.ui.date = LD.add(T, 2); LD.render();
  ok(!view().includes('How did it go?'), 'not on a coming day');
  LD.ui.date = T;
});

test('sheets, tabs and the Claude import say their state to screen readers; a failed check keeps the pasted text', () => {
  LD.ui.tab = 'train'; LD.ui.date = T; LD.ui.osD = null;
  LD.ACT.osSheet(btn({ t: 'after', d: T, k: 'main' }));
  const h = view();
  ok(/<h2 id="os-sheet-h" tabindex="-1">/.test(h) && /aria-labelledby="os-sheet-h"/.test(h), 'sheet named by its heading');
  ok(/class="os-scale"[^>]*role="group"/.test(h) && (h.match(/aria-pressed="(true|false)"[^>]*data-a="osPick"/g) || []).length >= 10, 'feel buttons with aria-pressed');
  LD.ACT.osClose && LD.ACT.osClose();
  LD.ui.osSheet = null; LD.render();
  ok(/class="tb on"[^>]*aria-current="page"/.test(el('#tabs').innerHTML), 'active tab marked as current page');
  ok((el('#tabs').innerHTML.match(/aria-current/g) || []).length === 1, 'only one current tab');
  LD.ui.tab = 'more'; el('#cl-imp').value = 'not a plan <b>';
  LD.ACT.clCheck();
  const s = view();
  ok(s.includes('not a plan &lt;b&gt;</textarea>'), 'pasted text stays (escaped) after a failed check');
  ok(/role="alert"/.test(s), 'error read out');
  ok(/<label class="lab" for="cl-imp">/.test(s), 'textarea has a label');
  LD.ui.clText = ''; LD.ui.clErr = ''; LD.ui.tab = 'train'; LD.render();
});

test('plan names: a title of its own from the plan wins over the short built-in one', () => {
  const st = LD.state, p0 = st.plan;
  st.plan = Object.assign({}, p0, { sessions: Object.assign({}, (p0 && p0.sessions) || {}, { ZW_SS: { t: 'Zwift sweet spot', k: 'c', min: 60 } }) });
  LD.applyCustom && LD.applyCustom();
  ok(LD.planName({ id: 'ZW_SS', t: 'x' }) === 'Zwift sweet spot', 'own title: ' + LD.planName({ id: 'ZW_SS', t: 'x' }));
  st.plan = p0; LD.applyCustom && LD.applyCustom();
  ok(LD.planName({ id: 'ZW_SS', t: 'Zwift: something long' }) === 'Zwift session', 'built-in short name without one');
});

test('week review: neutral on first start, one line on a weekday, full on request', () => {
  const st = LD.state, s0 = st.sessions;
  LD.ui.tab = 'cal'; LD.ui.osw = null; LD.ui.osD = null; LD.ui.osSheet = null;
  st.sessions = []; LD.render();
  ok(view().includes('The review starts with your first logged or synced session') && !/\d skipped/.test(view().split('Week review')[1] || ''), 'no «skipped» before any data');
  st.sessions = [{ id: 'rv1', date: LD.add(T, -1), type: 'A', sets: {} }]; LD.ui.revOpen = false; LD.render();
  ok(/class="os-panel os-pad os-revc"/.test(view()) && view().includes('Full review'), 'Tuesday: one line');
  LD.ACT.osRevOpen(); ok(view().includes('How was the week?'), 'full review on request');
  LD.ui.revOpen = false; st.sessions = s0;
});

test('Progress has jump marks to its parts', () => {
  LD.ui.tab = 'prog'; LD.ui.osD = null; LD.render();
  const h = view();
  ['pj-train', 'pj-rec', 'pj-str', 'pj-body'].forEach(id => ok(h.includes('data-id="' + id + '"') && h.includes('id="' + id + '"'), id));
  LD.ui.tab = 'train'; LD.render();
});

test('design tokens: readable grey, darker glass, one focus ring, 44 px controls, calm motion', () => {
  const css = fs.readFileSync(path.join(dir, '../css/os.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const a = +((css.match(/--muted:rgba\(236,241,248,(\.\d+)\)/g) || []).pop() || '').replace(/.*,(\.\d+)\)$/, '$1');
  ok(a >= .74, 'muted grey at least .74, got ' + a);
  ok(/--os-panel:rgba\(20,26,36,\.5\d\)/.test(css), 'dark glass token');
  ok(!/min-height:34px/.test(css), 'no 34 px controls');
  ok(/:focus-visible\{outline:2px solid var\(--focus\)/.test(css), 'gold focus ring on every width');
  ok(/prefers-reduced-motion:reduce\)\{\s*:root\[data-theme="os"\] \*/.test(css), 'reduce motion turns transitions off');
  ok((css.match(/^\.os-note\{/gm) || []).length === 1, '.os-note defined once');
  const low = css.match(/[;{]color:rgba\(2[0-9]{2},2[0-9]{2},2[0-9]{2},\.[0-4]\d?\)/g) || [];
  ok(low.length === 0, 'no text colour below .5: ' + low.join(' '));
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
  }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
