/* Data safety (Audit 3 + Audit 2, 23 Dec 2026): the failure cases of the simulations, rebuilt with the REAL app scripts
   (js/app.js, js/sync.js, js/os.js ...) in separate windows. Windows of one device share localStorage, devices share a
   mocked Supabase table. Fake DOM, fake clock, no network, synthetic data only. Run: node tests/datasafety.test.mjs */
import { readFileSync } from 'fs';
import vm from 'vm';

// DS_JS=<folder> runs the same tests against other versions of the scripts (to check that they catch the old bugs)
const JS = f => readFileSync(process.env.DS_JS ? process.env.DS_JS + '/' + f + '.js' : new URL('../js/' + f + '.js', import.meta.url), 'utf8');
const SCRIPTS = ['plan', 'ampel', 'watch', 'endure', 'review', 'lift', 'app', 'sync', 'os', 'belt', 'push'].map(f => [f, JS(f)]);
const clone = o => JSON.parse(JSON.stringify(o));
const KEY = 'silas.life.v1';

/* ---------- clock: Tue 22 Dec 2026, 10:00 local, moves only when a test says so ---------- */
const RD = Date;
const clock = { now: new RD(2026, 11, 22, 10, 0).getTime() };
const step = (s = 60) => { clock.now += s * 1000; };
class FakeDate extends RD { constructor(...a) { if (a.length) super(...a); else super(clock.now); } static now() { return clock.now; } }

/* ---------- mocked Supabase (same behaviour as in sync.test.mjs) ---------- */
let server;
function resetServer() { server = { row: null, tick: Date.parse('2026-12-22T07:00:00Z'), writes: 0, rows: {} }; }
function write(state) {
  server.tick += 1000; server.writes++;
  server.row = { state: clone(state), updated_at: new RD(server.tick).toISOString().replace('Z', '123+00:00') };
  return server.row.updated_at;
}
const cloud = () => server.row && server.row.state;
function mockClient(dev) {
  const cbs = [];
  dev.auth = { fire: (ev, uid) => cbs.forEach(cb => cb(ev, uid ? { user: { id: uid, email: 'x@y.z' } } : null)) };
  const rowOf = () => server.row; // one user table is enough; another account uses server.rows
  return {
    auth: { onAuthStateChange(cb) { cbs.push(cb); }, signOut: async () => cbs.forEach(cb => cb('SIGNED_OUT', null)) },
    from(tbl) {
      if (tbl === 'push_prefs') return { upsert(v) { server.prefs = clone(v); return Promise.resolve({ error: null }); } };
      return {
        select() { const q = { eq() { return q; }, async maybeSingle() { const r = rowOf(); return { data: r ? clone(r) : null, error: null }; } }; return q; },
        insert(v) { return { select() { return { async single() {
          if (server.row) return { data: null, error: { code: '23505', message: 'duplicate key' } };
          return { data: { updated_at: write(v.state) }, error: null };
        } }; } }; },
        update(v) {
          const f = {};
          const b = { eq(c, val) { f[c] = val; return b; }, async select() {
            if (server.duringWrite) { const h = server.duringWrite; server.duringWrite = null; await h(); } // something happens while the upload runs
            if (!server.row || f.updated_at !== server.row.updated_at) return { data: [], error: null };
            return { data: [{ updated_at: write(v.state) }], error: null };
          } };
          return b;
        },
        upsert(v) { return { select() { return { async single() { return { data: { updated_at: write(v.state) }, error: null }; } }; } }; }
      };
    }
  };
}

/* ---------- fake DOM ---------- */
function mk() {
  return { innerHTML: '', textContent: '', value: '', checked: false, className: '', style: {}, dataset: {}, children: [], files: null,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, getAttribute() { return null; }, removeAttribute() {}, appendChild() {}, remove() {},
    querySelector: () => null, querySelectorAll: () => [], closest: () => null, focus() {}, blur() {}, click() {}, scrollIntoView() {} };
}

/* ---------- a device = shared localStorage (with an optional size limit); a window = the app scripts in their own context ---------- */
function device(name, stored) {
  const store = new Map(Object.entries(stored || {}));
  const dev = { name, store, windows: [], limit: Infinity, queue: [] };
  dev.used = () => { let n = 0; store.forEach((v, k) => { n += k.length + v.length; }); return n; };
  dev.get = k => (store.has(k) ? store.get(k) : null);
  dev.state = () => JSON.parse(store.get(KEY));
  return dev;
}
function openWindow(dev, opt = {}) {
  const els = {}, docL = {}, winL = {};
  const el = id => els[id] || (els[id] = mk());
  const on = (L, t, f) => { (L[t] = L[t] || []).push(f); };
  const w = { dev, els, el, toasts: [] };
  { const t = el('toast'); let txt = ''; Object.defineProperty(t, 'textContent', { get: () => txt, set: v => { txt = v; w.toasts.push(v); } }); }
  const ls = {
    getItem: k => dev.get(k),
    setItem: (k, v) => {
      v = String(v);
      const before = dev.store.has(k) ? dev.store.get(k).length + k.length : 0;
      if (dev.used() - before + k.length + v.length > dev.limit) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; }
      const old = dev.get(k); dev.store.set(k, v);
      dev.windows.forEach(o => { if (o !== w && o.open) dev.queue.push([o, { key: k, oldValue: old, newValue: v }]); }); // like a browser: to the OTHER windows, later
    },
    removeItem: k => { dev.store.delete(k); dev.windows.forEach(o => { if (o !== w && o.open) dev.queue.push([o, { key: k, newValue: null }]); }); }
  };
  const document = {
    visibilityState: 'visible', activeElement: null, title: '',
    getElementById: id => el(id), querySelector: s => (/^#[\w-]+$/.test(s) ? el(s.slice(1)) : null), querySelectorAll: () => [],
    addEventListener: (t, f) => on(docL, t, f), removeEventListener() {}, createElement: () => mk(), body: mk(), head: mk(), documentElement: mk()
  };
  const ctx = {
    console, Date: FakeDate, Math, JSON, Promise, Map, Set, Error, String, Number, Object, Array, RegExp, isNaN, parseFloat, parseInt,
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {}, requestAnimationFrame: () => 1,
    localStorage: ls, document, navigator: { onLine: true, userAgent: 'node' }, location: { hostname: 'x', protocol: 'file:', search: '', hash: '', href: 'file:///x' },
    innerWidth: 400, scrollY: 0, scrollTo() {}, matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    addEventListener: (t, f) => on(winL, t, f), removeEventListener() {}, fetch: () => Promise.reject(new Error('offline')),
    LD_CONFIG: opt.cloud === false ? {} : { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon' },
    supabase: { createClient: () => mockClient(w) }
  };
  ctx.window = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const [f, src] of SCRIPTS) vm.runInContext(src, ctx, { filename: f + '.js' });
  w.ctx = ctx; w.LD = ctx.LD; w.S = ctx.LDSync; w.open = true;
  w.fireDoc = (t, e) => (docL[t] || []).forEach(f => f(Object.assign({ preventDefault() {} }, e || {})));
  w.fireWin = (t, e) => (winL[t] || []).forEach(f => f(e || {}));
  w.hide = () => { document.visibilityState = 'hidden'; w.fireDoc('visibilitychange'); };
  w.show = () => { document.visibilityState = 'visible'; w.fireDoc('visibilitychange'); };
  w.close = () => { w.hide(); w.fireWin('pagehide'); w.open = false; };
  w.signIn = (uid = 'u1') => w.auth.fire('SIGNED_IN', uid);
  w.sync = () => w.S.syncOnce();
  w.act = (a, ds) => w.LD.ACT[a]({ dataset: ds || {} });
  w.view = () => el('view').innerHTML;
  w.text = () => w.view().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  w.input = (target) => w.fireDoc('input', { target });
  w.change = (target) => w.fireDoc('change', { target });
  w.click = (target) => w.fireDoc('click', { target });
  dev.windows.push(w);
  return w;
}
/* deliver the storage events the browser queued for the other windows */
function deliver(dev) { const q = dev.queue; dev.queue = []; q.forEach(([o, e]) => { if (o.open) o.fireWin('storage', e); }); }

/* ---------- synthetic data ---------- */
const T0 = '2026-12-22';
function seed() {
  const days = {}, sessions = [], weights = {};
  for (let i = 1; i <= 8; i++) {
    const d = '2026-12-' + String(i + 10).padStart(2, '0');
    days[d] = { note: 'day ' + i };
    weights[d] = 80 + i / 10;
    sessions.push({ id: 'x' + i, date: d, type: 'A', sets: { sq: [{ kg: 60, reps: 8 }] }, note: '' });
  }
  return { v: 1, settings: { theme: 'auto', fresh: '2026-11-09' }, days, weights, measures: [], bench: {}, sessions, targets: {}, weeks: {}, wreviews: {}, gsrc: {}, gdel: {}, tomb: {} };
}
const ids = s => s.sessions.map(x => x.id).sort().join(',');
const hasSess = (s, id) => s.sessions.some(x => x.id === id);
/* a signed-in device whose state matches the cloud */
async function ready(name, init) {
  const dev = device(name, init ? { [KEY]: JSON.stringify(init) } : {});
  const w = openWindow(dev); w.signIn(); await w.sync();
  return [dev, w];
}
function cardio(w, id, note) { w.LD.state.sessions.push({ id, date: T0, type: 'cardio', kind: 'Run', min: 30, note: note || '' }); w.LD.save(); }

let pass = 0, fail = 0;
async function test(name, fn) {
  resetServer(); clock.now = new RD(2026, 11, 22, 10, 0).getTime();
  try { await fn(); pass++; console.log('ok   ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
}
function ok(c, msg) { if (!c) throw new Error(msg || 'expected true'); }
function eq(a, b, msg) { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((msg ? msg + ': ' : '') + 'expected ' + y + ', got ' + x); }

/* ================= Audit 3, high 1: two windows on one device ================= */
await test('A3-H1 Sim 3: an old window closing does not write its old state back (storage event delivered)', async () => {
  const [dev, W1] = await ready('laptop', seed());
  const W2 = openWindow(dev); W2.signIn(); await W2.sync();
  step(); cardio(W2, 'new1'); await W2.sync();
  ok(hasSess(cloud(), 'new1'), 'cloud has the new session');
  deliver(dev);
  ok(hasSess(W1.LD.state, 'new1'), 'the old window took the new state over');
  const w0 = server.writes;
  W1.close(); deliver(dev); await W1.sync();
  const W3 = openWindow(dev); W3.signIn(); await W3.sync();
  ok(hasSess(cloud(), 'new1') && hasSess(W3.LD.state, 'new1'), 'cloud and reopened app keep it: ' + ids(cloud()));
  eq(server.writes, w0, 'closing an unchanged window sends nothing');
});
await test('A3-H1 Sim 3: the storage event never arrives, the old window closes offline: nothing is lost', async () => {
  const [dev, W1] = await ready('laptop', seed());
  const W2 = openWindow(dev); W2.signIn(); await W2.sync();
  step(); cardio(W2, 'new1'); await W2.sync();
  dev.queue = []; // the old window never hears about it
  W1.ctx.navigator.onLine = false; W1.close();
  ok(hasSess(dev.state(), 'new1'), 'storage still has the new session');
  const W3 = openWindow(dev); W3.signIn(); await W3.sync();
  ok(hasSess(cloud(), 'new1') && cloud().sessions.length === 9, 'cloud: ' + ids(cloud()));
});
await test('A3-H1 Sim 3b: both windows change something, the old one without the event: both changes stay', async () => {
  const [dev, W1] = await ready('laptop', seed());
  const W2 = openWindow(dev); W2.signIn(); await W2.sync();
  W1.ctx.navigator.onLine = false; W2.ctx.navigator.onLine = false;
  step(); cardio(W2, 'fromW2');
  dev.queue = [];
  step(); W1.LD.state.days[T0] = { note: 'from W1' }; W1.LD.save();
  const st = dev.state();
  ok(hasSess(st, 'fromW2') && st.days[T0] && st.days[T0].note === 'from W1', 'storage has both: ' + ids(st));
  W1.ctx.navigator.onLine = true; await W1.sync();
  ok(hasSess(cloud(), 'fromW2') && cloud().days[T0].note === 'from W1', 'cloud has both');
});

await test('A3-H1 the other window has unsent changes, its event is lost, the OLD window syncs: it sends the new state, not its old one', async () => {
  const [dev, W1] = await ready('laptop', seed());
  const W2 = openWindow(dev); W2.signIn(); await W2.sync();
  W2.ctx.navigator.onLine = false;
  step(); cardio(W2, 'unsentW2');
  dev.queue = [];
  await W1.sync();
  ok(hasSess(cloud(), 'unsentW2'), 'cloud: ' + ids(cloud()));
  ok(hasSess(W1.LD.state, 'unsentW2'), 'the old window shows it now');
});

await test('Review R1: window B saves while window A uploads: B’s change is still sent afterwards', async () => {
  const [dev, A] = await ready('laptop', seed());
  const B = openWindow(dev); B.signIn(); await B.sync();
  step(); cardio(A, 'fromA');
  server.duringWrite = async () => { step(); cardio(B, 'fromB'); deliver(dev); };
  await A.sync();
  ok(JSON.parse(dev.get(KEY + '.sync')).dirty === true, 'still dirty after A’s upload');
  deliver(dev); await A.sync();
  ok(hasSess(cloud(), 'fromA') && hasSess(cloud(), 'fromB'), 'cloud: ' + ids(cloud()));
});
await test('Review R2b: a workout deleted on the phone and logged again on the PC (same fixed id) is not removed later', async () => {
  const [, P] = await ready('phone', seed());
  const [, C] = await ready('pc');
  P.ctx.navigator.onLine = false;
  step(); logSet(P, 'A', 'sq', 0, 60, 8);
  const pid = P.LD.state.sessions.find(x => x.date === T0 && x.type === 'A').id;
  P.LD.ui.armed = null; P.act('delSess', { id: pid }); P.act('delSess', { id: pid });
  ok(!P.LD.state.sessions.some(x => x.id === pid) && P.LD.state.tomb[pid], 'deleted on the phone');
  step(); logSet(C, 'A', 'sq', 0, 100, 5); await C.sync();
  eq(C.LD.state.sessions.find(x => x.date === T0 && x.type === 'A').id, pid, 'same id on the PC');
  P.ctx.navigator.onLine = true; await P.sync();
  // both change sessions again: the list is merged item by item, the tombstone is checked
  step(); cardio(P, 'run1'); step(); logSet(C, 'A', 'sq', 1, 100, 5);
  await P.sync(); await C.sync(); await P.sync();
  for (const w of [P, C]) { const z = w.LD.state.sessions.find(x => x.id === pid); ok(z && z.sets.sq[0].kg === 100, w.dev.name + ' keeps the PC workout'); }
  ok(cloud().sessions.find(x => x.id === pid), 'cloud keeps it');
});
await test('a deletion still wins over an older edit of the same session on the other device', async () => {
  const init = seed();
  const [, A] = await ready('A', init);
  const [, B] = await ready('B');
  A.ctx.navigator.onLine = false; B.ctx.navigator.onLine = false;
  step(); B.LD.state.sessions.find(x => x.id === 'x1').note = 'older edit'; B.LD.save();
  step(); A.act('delSess', { id: 'x1' }); A.act('delSess', { id: 'x1' });
  step(); cardio(B, 'other'); // B changes the list too, so the tombstone decides
  A.ctx.navigator.onLine = true; B.ctx.navigator.onLine = true;
  await A.sync(); await B.sync(); await A.sync();
  ok(!hasSess(cloud(), 'x1') && !hasSess(B.LD.state, 'x1'), 'stays deleted: ' + ids(cloud()));
});

/* ================= Audit 3, high 2: unreadable or missing local state ================= */
for (const [label, spoil] of [['truncated', d => d.store.set(KEY, d.get(KEY).slice(0, 40))], ['deleted', d => d.store.delete(KEY)]]) {
  await test('A3-H2 Sim 4: local state ' + label + ', app starts and goes to the background: the cloud is not emptied', async () => {
    const [dev, W1] = await ready('phone', seed());
    W1.close();
    const raw = dev.get(KEY);
    spoil(dev);
    const W = openWindow(dev);
    W.hide(); W.signIn(); await W.sync(); W.show(); await W.sync();
    eq(cloud().sessions.length, 8, 'cloud keeps its 8 sessions');
    eq(W.LD.state.sessions.length, 8, 'the device gets them back');
    const B = openWindow(device('other')); B.signIn(); await B.sync();
    eq(B.LD.state.sessions.length, 8, 'the second device keeps them too');
    eq(W.LD.loaded, label === 'deleted' ? 'missing' : 'broken');
    if (label === 'truncated') eq(dev.get(KEY + '.broken'), raw.slice(0, 40), 'the unreadable text is kept');
  });
}

/* ================= Audit 3, high 3: session expired ================= */
await test('A3-H3 Sim 8: signed out (expired), a session logged, signed in again: it is kept and sent', async () => {
  const [, W] = await ready('phone', seed());
  W.auth.fire('SIGNED_OUT', null);
  W.LD.ui.tab = 'today'; W.LD.render();
  ok(/Not signed in · changes stay on this device/.test(W.text()), 'Today says so');
  step(); cardio(W, 'offline1');
  W.signIn(); await W.sync();
  ok(hasSess(W.LD.state, 'offline1'), 'still on the device');
  ok(hasSess(cloud(), 'offline1'), 'and in the cloud');
  ok(!/Not signed in/.test((W.LD.render(), W.text())), 'hint gone after signing in');
});
await test('A3-H3 another account signs in: no merge with the old base, this device’s data becomes a spare copy', async () => {
  const [, W] = await ready('phone', seed());
  W.auth.fire('SIGNED_OUT', null);
  const old = server.row; resetServer(); write({ v: 1, settings: {}, days: {}, weights: {}, sessions: [{ id: 'other', date: T0, type: 'cardio' }], tomb: {} });
  W.signIn('u2'); await W.sync();
  eq(ids(W.LD.state), 'other');
  ok(W.S.spares().some(s => s.state.sessions.length === 8), 'old data kept as a spare copy');
  ok(old, 'setup');
});

/* ================= Audit 3, high 5 + medium 2: storage nearly full, empty saves ================= */
await test('A3-H5 Sim 7: the base does not fit; B goes to the background unchanged and restarts: A’s entry stays', async () => {
  const [devA, A] = await ready('A', seed());
  const devB = device('B'); const B = openWindow(devB); B.signIn(); await B.sync();
  devB.limit = devB.used() + 200; // full: a new base does not fit any more
  step(); cardio(A, 'fromA'); await A.sync();
  await B.sync();
  ok(hasSess(B.LD.state, 'fromA'), 'B got it');
  B.ctx.navigator.onLine = false; B.close();
  const B2 = openWindow(devB); B2.signIn(); await B2.sync();
  B2.ctx.navigator.onLine = true; await B2.sync();
  ok(hasSess(cloud(), 'fromA'), 'cloud keeps A’s entry: ' + ids(cloud()));
  ok(devA && hasSess(B2.LD.state, 'fromA'), 'B keeps it');
});
await test('A3-H5 no base and changes on both sides: merged, nothing deleted (no replacement as a whole)', async () => {
  const [, A] = await ready('A', seed());
  const devB = device('B'); const B = openWindow(devB); B.signIn(); await B.sync();
  devB.store.delete(KEY + '.base'); devB.store.set(KEY + '.sync', JSON.stringify(Object.assign(JSON.parse(devB.get(KEY + '.sync')), { baseAt: null })));
  B.close();
  const B2 = openWindow(devB);
  step(); cardio(A, 'fromA'); await A.sync();
  step(); cardio(B2, 'fromB'); B2.signIn(); await B2.sync();
  ok(hasSess(cloud(), 'fromA') && hasSess(cloud(), 'fromB'), 'cloud: ' + ids(cloud()));
  eq(cloud().sessions.length, 10);
});
await test('A3-H5 a spare copy that does not fit stops the sync: nothing is replaced', async () => {
  const [, A] = await ready('A', seed());
  const devB = device('B'); const B = openWindow(devB); B.signIn(); await B.sync();
  step(); A.LD.state.days['2026-12-11'].note = 'A'; A.LD.save(); await A.sync();
  step(); B.LD.state.days['2026-12-11'].note = 'B older?'; B.LD.state.days['2026-12-11'].x = 1; B.LD.save();
  devB.limit = devB.used() + 50;
  await B.sync();
  eq(B.LD.state.days['2026-12-11'].note, 'B older?', 'B’s data stays on screen');
  ok(/full/.test(B.S.html()), 'Settings says the storage is full: ' + B.S.html().slice(0, 200));
});
await test('A3-M2 Sim 2: five switches to the background without typing send nothing and keep the spare copies', async () => {
  const [, W] = await ready('phone', seed());
  W.S.keepSpare({ v: 1, important: true }, 'important');
  const w0 = server.writes, m0 = W.dev.get(KEY + '.sync');
  for (let i = 0; i < 5; i++) { step(); W.hide(); await W.sync(); W.show(); await W.sync(); }
  eq(server.writes, w0, 'uploads');
  eq(JSON.parse(W.dev.get(KEY + '.sync')).dirty, false);
  ok(W.S.spares()[0].why === 'important', 'spare copy still there');
  ok(m0);
  /* 50 agents #43: one tap on «Delete spare copy» only arms it, the second deletes */
  const n0 = W.S.spares().length, t = { dataset: { i: '0' } };
  W.LD.ACT.spareDrop(t); eq(W.S.spares().length, n0, 'first tap keeps the copy');
  W.LD.ACT.spareDrop(t); eq(W.S.spares().length, n0 - 1, 'second tap deletes it');
});

/* ================= Audit 3, medium 1: typing in the first moment ================= */
await test('A3-M1 Sim 1b: a set corrected while a newer cloud copy arrives (before the 250 ms save) is kept', async () => {
  const init = seed(); init.sessions.push({ id: 'today', date: T0, type: 'B', sets: { pu: [{ kg: 100, reps: 5 }] }, note: '' });
  const [, A] = await ready('A', init);
  const [, B] = await ready('B');
  step(); A.LD.state.days['2026-12-12'].note = 'from A'; A.LD.save(); await A.sync();
  // B: the set field is edited, the 250 ms save is still pending when the sync starts
  step(); B.LD.state.sessions.find(x => x.id === 'today').sets.pu[0].kg = 102.5; B.LD.queueSave();
  await B.sync();
  eq(B.LD.state.sessions.find(x => x.id === 'today').sets.pu[0].kg, 102.5, 'B keeps the correction');
  eq(cloud().sessions.find(x => x.id === 'today').sets.pu[0].kg, 102.5, 'and sends it');
  eq(cloud().days['2026-12-12'].note, 'from A');
});

/* ================= shrink guard ================= */
await test('A3-H2 a save that would empty the cloud copy waits for an answer; “load the cloud data” keeps a spare', async () => {
  const [, W] = await ready('phone', seed());
  step(); W.LD.state.sessions = []; W.LD.state.days = {}; W.LD.state.weights = {}; W.LD.save();
  const w0 = server.writes; await W.sync();
  eq(server.writes, w0, 'nothing sent');
  eq(cloud().sessions.length, 8);
  ok(/much less data than the cloud/.test(W.S.html()), 'asks in Settings');
  await W.S.choose('cloud');
  eq(W.LD.state.sessions.length, 8, 'cloud data loaded');
  ok(W.S.spares()[0].state.sessions.length === 0, 'the emptied state is a spare copy');
});
await test('A3-H2 “send anyway” sends the smaller state', async () => {
  const [, W] = await ready('phone', seed());
  step(); W.LD.state.sessions = W.LD.state.sessions.slice(0, 1); W.LD.state.days = {}; W.LD.state.weights = {}; W.LD.save();
  await W.sync(); await W.S.choose('local');
  eq(cloud().sessions.length, 1);
});

/* ================= Audit 3, high 4 + medium 3; Audit 2 no. 4: reset, restore ================= */
const pages = w => ['today', 'cal', 'train', 'prog', 'more'].forEach(tab => { w.LD.ui.tab = tab; w.LD.render(); });
await test('A2-4 restore: a valid but empty backup changes nothing before the preview is confirmed; Undo brings everything back', async () => {
  const [, W] = await ready('phone', seed());
  W.LD.ui.tab = 'more'; W.LD.render();
  W.el('imp').value = '{"v":1,"settings":{"fresh":"2026-11-09"},"days":{}}';
  W.act('importText');
  eq(W.LD.state.sessions.length, 8, 'nothing replaced yet');
  ok(/Backup: 0 sessions, 0 days, 0 weights/.test(W.text()) && /Now: 8 sessions, 8 days, 8 weights/.test(W.text()), 'preview: ' + (W.text().match(/Restore this backup.{0,200}/) || [''])[0]);
  ok(/much less in it/.test(W.text()) && /all your devices/.test(W.text()), 'warns, says all devices');
  W.act('impCancel'); eq(W.LD.state.sessions.length, 8, 'cancel keeps everything');
  W.LD.render(); W.el('imp').value = '{"v":1,"settings":{"fresh":"2026-11-09"},"days":{}}'; W.act('importText');
  step(); W.act('impApply');
  eq(W.LD.state.sessions.length, 0, 'restored');
  ok(W.S.spares()[0].state.sessions.length === 8 && /before restoring/.test(W.S.spares()[0].why), 'spare copy of the old data');
  ok(W.toasts.some(t => /Backup restored/.test(t)), 'toast');
  step(); W.act('undoReplace');
  eq(W.LD.state.sessions.length, 8, 'undo');
  await W.sync(); eq(cloud().sessions.length, 8, 'the undo reaches the cloud');
});
await test('A3-M3 Sim 5: a backup with the wrong structure never becomes active; a repaired one does not crash any page', async () => {
  const [, W] = await ready('phone', seed());
  W.LD.ui.tab = 'more'; W.LD.render();
  W.el('imp').value = '[1,2]'; W.act('importText');
  ok(!W.LD.ui.impPrev && W.toasts.some(t => /not a valid backup/.test(t)), 'rejected');
  W.el('imp').value = '{"days":{},"settings":{},"sessions":{},"bench":[],"weights":"x"}'; W.act('importText');
  eq(W.LD.state.sessions.length, 8, 'nothing replaced by the check');
  step(); W.act('impApply');
  ok(Array.isArray(W.LD.state.sessions) && !Array.isArray(W.LD.state.bench) && typeof W.LD.state.weights === 'object', 'types repaired');
  pages(W);
  await W.sync();
  const B = openWindow(device('other')); B.signIn(); await B.sync();
  pages(B); ok(Array.isArray(B.LD.state.sessions), 'the other device opens fine');
});
await test('A3-H4 Sim 6: reset on A, sync on B: both keep a spare copy, the reset can be undone', async () => {
  const [, A] = await ready('A', seed());
  const [, B] = await ready('B');
  A.LD.ui.tab = 'more';
  step(); A.act('reset'); A.act('reset');
  eq(A.LD.state.sessions.length, 0);
  ok(A.S.spares()[0].state.sessions.length === 8, 'A has a spare copy');
  await A.sync(); await B.sync();
  eq(B.LD.state.sessions.length, 0, 'B takes the reset over');
  ok(B.S.spares()[0] && B.S.spares()[0].state.sessions.length === 8, 'B has a spare copy too');
  step(); A.act('undoReplace'); await A.sync(); await B.sync();
  eq(B.LD.state.sessions.length, 8, 'undo reaches B');
});
await test('A3-H4 Sim 6b: restoring over an entry not sent yet: the entry is in the spare copy', async () => {
  const [, W] = await ready('phone', seed());
  W.ctx.navigator.onLine = false;
  step(); cardio(W, 'unsent');
  W.LD.ui.tab = 'more'; W.LD.render();
  W.el('imp').value = JSON.stringify(seed()); W.act('importText'); W.act('impApply');
  ok(!hasSess(W.LD.state, 'unsent'));
  ok(W.S.spares().some(s => hasSess(s.state, 'unsent')), 'spare copy has it');
  W.LD.ui.tab = 'more'; W.LD.render(); ok(/Spare copies/.test(W.text()) && /Restore spare copy/.test(W.view()), 'shown in Settings → Backup');
});
await test('A3-H4 restore without sign-in (sync not set up): spare copy and Undo work too', async () => {
  const dev = device('local', { [KEY]: JSON.stringify(seed()) });
  const W = openWindow(dev, { cloud: false });
  W.LD.ui.tab = 'more'; W.LD.render(); ok(/this device/.test(W.text()), 'text says this device');
  W.el('imp').value = '{"v":1,"settings":{},"days":{}}'; W.act('importText'); W.act('impApply');
  eq(W.LD.state.sessions.length, 0); eq(W.S.spares().length, 1);
  W.act('undoReplace'); eq(W.LD.state.sessions.length, 8);
});

/* ================= Audit 3 medium: scale mark, same workout on two devices ================= */
await test('A3-M4 Sim 9b: B takes 75.9 from the scale, A types 74.2 offline later: 74.2 stays, without the scale mark', async () => {
  const [, A] = await ready('A', seed());
  const [, B] = await ready('B');
  A.ctx.navigator.onLine = false;
  step(); B.LD.state.weights[T0] = 75.9; B.LD.state.gsrc['weights|' + T0] = true; B.LD.save(); await B.sync(); // what garmin.js does
  step(); A.el('os-wq-i').value = '74.2'; A.act('osWSave');
  A.ctx.navigator.onLine = true; await A.sync(); await B.sync();
  for (const w of [A, B]) {
    eq(w.LD.state.weights[T0], 74.2, w.dev.name);
    eq(w.LD.state.gsrc['weights|' + T0], false, w.dev.name + ' mark: typed by hand');
  }
});
function logSet(w, tm, ex, i, kg, reps) {
  w.LD.ui.tab = 'train'; w.LD.ui.date = T0; w.LD.ui.tmode = tm; w.LD.render();
  w.LD.ui.draft = { [T0 + '|' + tm + '|' + ex + '|' + i]: { kg, reps } };
  w.act('setOk', { ex, i: String(i) });
}
await test('A3-M6 Sim 10: the same workout opened offline on two devices is one session after the sync, with all sets', async () => {
  const [, A] = await ready('A', seed());
  const [, B] = await ready('B');
  A.ctx.navigator.onLine = false; B.ctx.navigator.onLine = false;
  step(); logSet(A, 'B', 'pu', 0, 10, 6);
  step(); logSet(B, 'B', 'pu', 1, 10, 5);
  A.ctx.navigator.onLine = true; B.ctx.navigator.onLine = true;
  await A.sync(); await B.sync(); await A.sync();
  const z = cloud().sessions.filter(x => x.date === T0 && x.type === 'B');
  eq(z.length, 1, 'one session');
  eq(z[0].sets.pu.map(x => x && x.reps), [6, 5]);
});
await test('Belt Mode: speeds typed on one device and a run saved on the other are merged field by field, nothing lost', async () => {
  const [, A] = await ready('A', seed());
  const [, B] = await ready('B');
  A.ctx.navigator.onLine = false; B.ctx.navigator.onLine = false;
  step(); A.LD.state.belt = { speeds: { easy: 9.5, hard: 14, jog: 8.5 } }; A.LD.save();
  step(); B.LD.state.belt = { log: { [T0 + '|main']: { id: 'RUN_I', reps: [14, 14], of: 5, feel: 'right' } } }; B.LD.save();
  A.ctx.navigator.onLine = true; B.ctx.navigator.onLine = true;
  await A.sync(); await B.sync(); await A.sync();
  for (const w of [A, B]) {
    eq(w.LD.state.belt.speeds, { easy: 9.5, hard: 14, jog: 8.5 }, w.dev.name + ' speeds');
    eq(w.LD.state.belt.log[T0 + '|main'].reps, [14, 14], w.dev.name + ' run');
  }
  /* the same day: «Treadmill instead» on one device, a tick on the other: both stay */
  step(); A.LD.state.days[T0] = Object.assign({}, A.LD.state.days[T0], { where: 'in' }); A.LD.save();
  step(); B.LD.state.days[T0] = Object.assign({}, B.LD.state.days[T0], { done: { main: true } }); B.LD.save();
  await A.sync(); await B.sync(); await A.sync();
  for (const w of [A, B]) eq([w.LD.state.days[T0].where, w.LD.state.days[T0].done.main], ['in', true], w.dev.name + ' day');
});
await test('A3-M6 doubles from before the fixed ids are joined on load, the other id stays deleted', async () => {
  const st = seed();
  st.sessions.push({ id: 's100', date: T0, type: 'B', sets: { pu: [{ kg: 10, reps: 6 }] }, note: 'iPhone' });
  st.sessions.push({ id: 's200', date: T0, type: 'B', sets: { pu: [{ kg: 10, reps: 7 }, { kg: 10, reps: 5 }] }, note: 'Laptop' });
  const W = openWindow(device('x', { [KEY]: JSON.stringify(st) }), { cloud: false });
  const z = W.LD.state.sessions.filter(x => x.date === T0 && x.type === 'B');
  eq(z.length, 1); eq(z[0].id, 's100'); eq(z[0].sets.pu.map(x => x.reps), [6, 5, 7], 'set 1 logged differently on both: both kept');
  ok(W.LD.state.tomb.s200, 'tombstoned');
});

/* ================= Audit 2 (UI), high 1, 2, 3, 5 ================= */
const setField = (ex, i, f, value) => ({ value, dataset: { ex, i: String(i), f }, classList: { contains: c => c === 'sin', remove() {} } });
await test('A2-1 correcting a logged set with the keyboard: Backspace, then 8 → the set has 8 reps and stays logged', async () => {
  const W = openWindow(device('x', { [KEY]: JSON.stringify(seed()) }), { cloud: false });
  logSet(W, 'B', 'pu', 0, 10, 6);
  const z = () => W.LD.state.sessions.find(x => x.date === T0 && x.type === 'B');
  W.input(setField('pu', 0, 'reps', ''));
  eq(z().sets.pu[0].reps, 6, 'an empty field while typing changes nothing');
  W.input(setField('pu', 0, 'reps', '8'));
  W.LD.flush();
  eq(z().sets.pu[0].reps, 8, 'the correction is saved');
  W.LD.ui.tab = 'today'; W.LD.render(); W.act('nav', { id: 'train' });
  eq(W.dev.state().sessions.find(x => x.date === T0 && x.type === 'B').sets.pu[0].reps, 8, 'and stored');
});
await test('A2-1 leaving the reps field empty unlogs the set visibly (✓ off, toast)', async () => {
  const W = openWindow(device('x', { [KEY]: JSON.stringify(seed()) }), { cloud: false });
  logSet(W, 'B', 'pu', 0, 10, 6);
  const f = setField('pu', 0, 'reps', '');
  W.input(f); W.change(f);
  const v = W.LD.state.sessions.find(x => x.date === T0 && x.type === 'B').sets.pu[0];
  eq(v.reps, null);
  ok(!/id="set-pu-0"[^>]*>/.test(W.view()) || /class="setb" id="set-pu-0"/.test(W.view()), 'row is not "done" any more');
  ok(W.toasts.some(t => /not logged any more/.test(t)), 'says so');
});
await test('A2-2 a sideways swipe in the gym log does not change the day; a set on a future day needs a second tap', async () => {
  const W = openWindow(device('x', { [KEY]: JSON.stringify(seed()) }), { cloud: false });
  W.LD.ui.tab = 'train'; W.LD.ui.date = T0; W.LD.ui.tmode = 'B'; W.LD.render();
  W.fireDoc('touchstart', { touches: [{ clientX: 300, clientY: 200 }] });
  W.fireDoc('touchend', { changedTouches: [{ clientX: 150, clientY: 205 }], target: { closest: () => null } });
  eq(W.LD.ui.date, T0, 'still today');
  W.LD.ui.tmode = 'hist'; W.LD.render();
  W.fireDoc('touchstart', { touches: [{ clientX: 300, clientY: 200 }] });
  W.fireDoc('touchend', { changedTouches: [{ clientX: 150, clientY: 205 }], target: { closest: () => null } });
  eq(W.LD.ui.date, '2026-12-23', 'outside the log the swipe still pages');
  W.LD.ui.tmode = 'B'; W.LD.render();
  W.act('setOk', { ex: 'pu', i: '0' });
  ok(!W.LD.state.sessions.some(x => x.date === '2026-12-23' && x.type === 'B'), 'first tap logs nothing (and creates no session)');
  ok(W.toasts.some(t => /still ahead/.test(t)), 'asks');
  W.act('setOk', { ex: 'pu', i: '0' });
  ok(W.LD.state.sessions.find(x => x.date === '2026-12-23' && x.type === 'B').sets.pu[0].reps != null, 'second tap logs it');
});
await test('A2-3 weight on Progress: 754 is refused, 75.4 saved with a message, an old weigh-in can be corrected and deleted', async () => {
  const W = openWindow(device('x', { [KEY]: JSON.stringify(seed()) }), { cloud: false });
  W.LD.ui.tab = 'prog'; W.LD.render();
  const fld = (d, value) => ({ value, dataset: { chg: 'wSet', date: d } });
  W.change(fld(T0, '754'));
  ok(W.LD.state.weights[T0] == null && W.toasts.some(t => /30–250/.test(t)), 'refused');
  W.change(fld(T0, '75,4'));
  eq(W.LD.state.weights[T0], 75.4); ok(W.toasts.some(t => /Weight saved: 75.4 kg/.test(t)), 'saved with a message');
  eq(typeof W.dev.state().weights[T0], 'number', 'stored as a number');
  W.act('wList'); ok(/data-date="2026-12-11"/.test(W.view()), 'list of earlier weigh-ins');
  W.change(fld('2026-12-11', '80.6')); eq(W.LD.state.weights['2026-12-11'], 80.6, 'corrected');
  W.act('wDel', { date: '2026-12-11' }); W.act('wDel', { date: '2026-12-11' });
  ok(W.LD.state.weights['2026-12-11'] == null && W.LD.state.gsrc['weights|2026-12-11'] === 'del', 'deleted and not refilled');
});
await test('A2-5 / quiet morning: one tap saves the check-in at once; ill and pain are kept apart; Undo; an old note stays', async () => {
  const s = seed(); s.checkins = { [T0]: { feel: 6, note: 'legs heavy', at: 'x' } };
  const W = openWindow(device('x', { [KEY]: JSON.stringify(s) }), { cloud: false });
  clock.now = new RD(2026, 11, 22, 7, 30).getTime();
  W.LD.ui.tab = 'today'; W.act('osCiOpen');
  ok(/data-a="osCi" data-v="sick"/.test(W.view()), 'the check-in is open: ' + (W.view().match(/os-ci2[\s\S]{0,200}/) || [''])[0]);
  W.act('osCi', { v: 'pain' }); ok(/data-p="knee"/.test(W.view()), '«Something hurts» asks where');
  eq(W.LD.state.checkins[T0].feel, 6, 'nothing saved before the place is chosen');
  W.act('osCi', { v: 'pain', p: 'knee' });
  const c1 = W.LD.state.checkins[T0];
  eq([c1.pain, !!c1.sick, c1.feel, c1.note], ['knee', false, 6, 'legs heavy'], 'pain is not ill; only the tapped field changes (feeling and note stay)');
  W.act('osCi', { v: 'sick' });
  eq([W.LD.state.checkins[T0].pain, W.LD.state.checkins[T0].sick], ['knee', true], 'ill added, pain kept');
  W.hide(); W.show(); W.LD.render();
  eq(W.LD.state.checkins[T0].sick, true, 'saved, also after going to another app and back');
  W.act('osCiUndo'); eq([W.LD.state.checkins[T0].pain, !!W.LD.state.checkins[T0].sick], ['knee', false], 'Undo takes the last tap back');
  W.act('osCi', { v: 'fine' }); eq(W.LD.state.checkins[T0].tag, 'fine'); ok(!W.LD.state.checkins[T0].pain, 'Fine clears the rest');
  /* review: an old «ill or pain» entry from a device on the old version keeps sick and feel when «Tired» is tapped */
  W.LD.state.checkins[T0] = { feel: 4, sick: true, at: 'x' }; W.act('osCi', { v: 'tired' });
  eq([W.LD.state.checkins[T0].sick, W.LD.state.checkins[T0].feel, W.LD.state.checkins[T0].tag], [true, 4, 'tired']);
});

await test('report 13: «How did it go?» saves where it hurt with the sport; an old pain tick stays when the place is not touched', async () => {
  const s = seed(); s.fb = { [T0 + '|main']: { feel: 4, pain: true, note: 'old', at: 'x' } };
  const W = openWindow(device('x', { [KEY]: JSON.stringify(s) }), { cloud: false });
  clock.now = new RD(2026, 11, 22, 19, 0).getTime();
  W.LD.ui.tab = 'today'; W.act('osSheet', { t: 'after', d: T0, k: 'main' });
  ok(/data-a="osPickArea"/.test(W.view()), 'the places are in the sheet');
  W.act('osPick', { g: 'fb-feel', v: '6' }); W.act('osSaveFb');
  const f1 = W.LD.state.fb[T0 + '|main'];
  eq([f1.feel, f1.pain, f1.area], [6, true, undefined], 'old tick kept, no place invented');
  W.act('osSheet', { t: 'after', d: T0, k: 'main' }); W.act('osPickArea', { v: 'back' }); W.act('osPick', { g: 'fb-feel', v: '6' }); W.act('osSaveFb');
  const f2 = W.LD.state.fb[T0 + '|main'];
  ok(f2.area === 'back' && f2.pain === true && typeof f2.sport === 'string', 'place and sport saved: ' + JSON.stringify(f2));
});

/* ================= Audit 3 medium: unknown test ids ================= */
await test('A3-M9 Sim 21: an unknown test id from Claude is dropped with a warning; an old one in the plan does not crash Training', async () => {
  const W = openWindow(device('x', { [KEY]: JSON.stringify(seed()) }), { cloud: false });
  W.LD.ui.tab = 'more'; W.LD.render();
  W.el('cl-imp').value = '```lifedash\n{"lifedash":1,"summary":"t","plan":{"tests":{"' + T0 + '":{"t":"Test day","k":"s","tests":["foo","k5"]}}}}\n```';
  W.act('clCheck');
  ok(/unknown test foo skipped/.test(W.text()), 'warning: ' + (W.text().match(/.{0,60}foo.{0,40}/) || [''])[0]);
  W.LD.state.plan.tests[T0] = { t: 'Old test day', k: 's', tests: ['foo', 'k5'] };
  W.LD.ui.tab = 'train'; W.LD.ui.date = T0; W.LD.ui.tmode = 'day'; W.LD.render();
  ok(/5 km time/.test(W.text()) && !/foo/.test(W.text()), 'Training renders the known test only');
});

await test('A3-M7 Sim 20: the laptop without its own push subscription sends the plan and “ill” for the reminders', async () => {
  const [, W] = await ready('laptop', seed());
  W.LD.state.checkins = { [T0]: { feel: 3, sick: true } }; W.LD.save();
  await W.ctx.LDPush.upload(false);
  ok(server.prefs && server.prefs.days.some(d => d.d === T0 && d.sick), 'push_prefs: ' + JSON.stringify(server.prefs && server.prefs.days[0]));
});

await test('Agent 25/26: the plan for the reminders goes up only after this device has synced (an old plan never overwrites the server)', async () => {
  const dev = device('old-laptop', { [KEY]: JSON.stringify(seed()) });
  const W = openWindow(dev); W.signIn(); // signed in, the first sync has not run yet
  W.LD.state.checkins = { [T0]: { feel: 3, sick: true } }; W.LD.save();
  await W.ctx.LDPush.upload(true);
  ok(!server.prefs, 'nothing sent before the sync');
  await W.sync();
  await W.ctx.LDPush.upload(false);
  ok(server.prefs && server.prefs.days.length, 'sent after the sync');
});

await test('A3 low: the scale key is not in the backup; restoring a backup keeps this device’s key', async () => {
  const st = seed(); st.scale = { token: 'SECRET-TOKEN', at: '2026-12-01T00:00:00Z' };
  const W = openWindow(device('x', { [KEY]: JSON.stringify(st) }), { cloud: false });
  W.LD.ui.tab = 'more'; W.act('showBackup');
  ok(!/SECRET-TOKEN/.test(W.view()) && /2026-12-01/.test(W.view()), 'backup text without the key');
  W.el('imp').value = JSON.stringify(seed()); W.act('importText'); W.act('impApply');
  eq(W.LD.state.scale.token, 'SECRET-TOKEN');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
