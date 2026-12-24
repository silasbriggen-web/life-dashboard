/* Sync tests: js/sync.js on several simulated devices against a mocked Supabase table (no network).
   Based on the QA4 simulation. Run: node tests/sync.test.mjs */
import { readFileSync } from 'fs';
import vm from 'vm';

// SYNC_SRC=<file> runs the same tests against another version (used to check that the tests catch the old bugs)
const SRC = readFileSync(process.env.SYNC_SRC || new URL('../js/sync.js', import.meta.url), 'utf8');
const clone = o => JSON.parse(JSON.stringify(o));

/* ---------- a controllable clock (device edit times) ---------- */
const clock = { now: Date.parse('2026-12-22T08:00:00Z') };
const step = (s = 60) => { clock.now += s * 1000; };
class FakeDate extends Date {
  constructor(...a) { if (a.length) super(...a); else super(clock.now); }
  static now() { return clock.now; }
}

/* ---------- mocked Supabase: one table app_state with a server-side updated_at ---------- */
let server;
function resetServer() { server = { row: null, tick: Date.parse('2026-12-22T07:00:00Z'), beforeWrite: null, writes: 0, casBroken: false }; }
async function hook() { if (server.beforeWrite) { const f = server.beforeWrite; server.beforeWrite = null; await f(); } }
function write(state) {
  server.tick += 1000; server.writes++;
  server.row = { state: clone(state), updated_at: new Date(server.tick).toISOString().replace('Z', '123+00:00') };
  return server.row.updated_at;
}
function mockClient() {
  const cbs = [];
  return {
    _signIn() { cbs.forEach(cb => cb('SIGNED_IN', { user: { id: 'u1', email: 'x@y.z' } })); },
    auth: { onAuthStateChange(cb) { cbs.push(cb); }, signOut: async () => cbs.forEach(cb => cb('SIGNED_OUT', null)) },
    from() {
      return {
        select() { const q = { eq() { return q; }, async maybeSingle() { if (server.err) return { data: null, error: { message: server.err } }; return { data: server.row ? clone(server.row) : null, error: null }; } }; return q; },
        insert(v) {
          return { select() { return { async single() {
            await hook();
            if (server.row) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint' } };
            return { data: { updated_at: write(v.state) }, error: null };
          } }; } };
        },
        update(v) {
          const f = {};
          const b = {
            eq(c, val) { f[c] = val; return b; },
            async select() {
              await hook();
              if (!server.row || server.casBroken || f.updated_at !== server.row.updated_at) return { data: [], error: null };
              return { data: [{ updated_at: write(v.state) }], error: null };
            }
          };
          return b;
        },
        upsert(v) {
          return { select() { return { async single() { await hook(); return { data: { updated_at: write(v.state) }, error: null }; } }; } };
        }
      };
    }
  };
}

/* ---------- a device: localStorage + a small LD stand-in + js/sync.js ---------- */
function device(name, initial, stored) {
  const store = new Map(Object.entries(stored || {}));
  const LD = {
    KEY: 'k', _s: clone(initial), hooks: { save: [] }, ACT: {}, toasts: [],
    get state() { return this._s; },
    setState(o) { this._s = clone(o); this.saveLocal(); },
    saveLocal() { store.set('k', JSON.stringify(this._s)); },
    save() { this.saveLocal(); this.hooks.save.forEach(f => f()); },
    toast(t) { this.toasts.push(t); }, render() {}, esc: s => String(s), fmtS: s => s,
    edit(fn) { fn(this._s); this.save(); }
  };
  let client;
  const ctx = {
    console, Date: FakeDate, setTimeout: () => 0, clearTimeout() {},
    localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    navigator: { onLine: true },
    document: { getElementById: () => null, addEventListener() {}, visibilityState: 'visible' },
    addEventListener() {},
    LD, LD_CONFIG: { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'anon' },
    supabase: { createClient: () => (client = mockClient()) }
  };
  ctx.window = ctx;
  vm.createContext(ctx); vm.runInContext(SRC, ctx);
  const S = ctx.LDSync;
  return {
    name, LD, store, S,
    get s() { return LD.state; },
    signIn: () => client._signIn(),
    sync: () => S.syncOnce(),
    edit(fn) { step(); LD.edit(fn); },
    /* what app.js importState() does: replace the state, mark it as an import, save */
    importBackup(o) { step(); LD._s = clone(o); S.markImport(LD._s); LD.save(); },
    spares: () => S.spares()
  };
}
async function pair(init) {
  resetServer();
  const A = device('A', init || base()); A.signIn(); await A.sync();
  const B = device('B', { v: 1, settings: {}, days: {}, sessions: [], tomb: {} }); B.signIn(); await B.sync();
  return [A, B];
}
const base = () => ({ v: 1, settings: { theme: 'auto' }, days: { '2026-12-20': { note: 'alt' } }, sessions: [{ id: 's1', reps: 5 }, { id: 's2', reps: 3 }], tomb: {} });
const sess = (d, id) => d.s.sessions.find(x => x.id === id);
const cloud = () => server.row.state;

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('ok   ' + name); }
  catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
}
function ok(c, msg) { if (!c) throw new Error(msg || 'expected true'); }
function eq(a, b, msg) { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((msg ? msg + ': ' : '') + 'expected ' + y + ', got ' + x); }

/* ===== the 13 checks of the QA4 simulation ===== */
await test('S0 B adopts the cloud on first sign-in', async () => {
  const [, B] = await pair();
  eq(B.s.sessions, base().sessions);
});
await test('S1 import on A, B without changes takes the import', async () => {
  const [A, B] = await pair();
  A.importBackup({ v: 1, settings: {}, days: { '2026-12-21': { note: 'import' } }, sessions: [{ id: 's9', reps: 9 }], tomb: {} });
  await A.sync(); await B.sync();
  ok(B.s.sessions.length === 1 && B.s.sessions[0].id === 's9' && !B.s.days['2026-12-20'], JSON.stringify(B.s));
});
let S2;
await test('S2a import on A, B stale + dirty: the corrected s1.reps=8 stays', async () => {
  const [A, B] = await pair();
  B.edit(s => { s.settings.theme = 'dark'; });
  A.importBackup({ v: 1, settings: { theme: 'auto' }, days: { '2026-12-21': { note: 'import' } }, sessions: [{ id: 's1', reps: 8 }], tomb: {} });
  await A.sync(); await B.sync();
  S2 = { A, B };
  eq(cloud().sessions.find(x => x.id === 's1').reps, 8);
});
await test('S2b the session removed by the import stays removed', async () => {
  ok(!cloud().sessions.find(x => x.id === 's2'));
  ok(!S2.B.s.sessions.find(x => x.id === 's2'));
});
await test('S2c the day removed by the import stays removed', async () => {
  ok(!cloud().days['2026-12-20'] && !S2.B.s.days['2026-12-20']);
});
await test('S2d A keeps its import after syncing again; B’s own change is in a spare copy', async () => {
  await S2.A.sync();
  eq(sess(S2.A, 's1').reps, 8);
  const sp = S2.B.spares();
  ok(sp.length >= 1 && sp[0].state.settings.theme === 'dark', 'spare of B: ' + JSON.stringify(sp.map(x => x.why)));
});
let S3;
await test('S3a A’s change to an existing session stays', async () => {
  const [A, B] = await pair();
  B.edit(s => { s.days['2026-12-22'] = { note: 'B new' }; });
  A.edit(s => { s.sessions[0].reps = 6; s.days['2026-12-20'].note = 'A changed'; });
  await A.sync(); await B.sync();
  S3 = { A, B };
  eq(cloud().sessions[0].reps, 6);
});
await test('S3b A’s change to an existing day stays', async () => { eq(cloud().days['2026-12-20'].note, 'A changed'); });
await test('S3c B’s change stays, and A gets it too', async () => {
  ok(!!cloud().days['2026-12-22']);
  await S3.A.sync();
  eq(S3.A.s.days['2026-12-22'], { note: 'B new' });
  eq(S3.B.s.days['2026-12-20'].note, 'A changed');
});
await test('S4 import before the first sign-in: asks, and “keep this device” sends the import to the cloud', async () => {
  resetServer();
  const A = device('A', base()); A.signIn(); await A.sync();
  const C = device('C', {});
  C.importBackup({ v: 1, settings: {}, days: { '2026-12-01': { note: 'import' } }, sessions: [{ id: 'imp' }], tomb: {} });
  C.signIn(); await C.sync();
  ok(!!sess(C, 'imp'), 'the import is still on screen while asking');
  ok(server.writes === 1, 'nothing written before the answer');
  await C.S.choose('local');
  ok(cloud().sessions.length === 1 && cloud().sessions[0].id === 'imp', 'cloud=' + JSON.stringify(cloud().sessions));
  ok(C.spares()[0].state.sessions.length === 2, 'the old cloud copy is a spare');
  await A.sync();
  ok(sess(A, 'imp') && !sess(A, 's1'), 'A takes the import over as a whole');
});
await test('S4b import before the first sign-in, “use the cloud data”: the import becomes a spare copy', async () => {
  resetServer();
  const A = device('A', base()); A.signIn(); await A.sync();
  const C = device('C', {});
  C.importBackup({ v: 1, settings: {}, days: {}, sessions: [{ id: 'imp' }], tomb: {} });
  C.signIn(); await C.sync();
  await C.S.choose('cloud');
  eq(C.s.sessions, base().sessions);
  ok(C.spares()[0].state.sessions[0].id === 'imp');
  eq(cloud().sessions, base().sessions);
});
await test('S4c data typed (not imported) before the first sign-in: the cloud wins, the data is a spare copy', async () => {
  resetServer();
  const A = device('A', base()); A.signIn(); await A.sync();
  const C = device('C', { v: 1, settings: {}, days: {}, sessions: [], tomb: {} });
  C.edit(s => { s.days['2026-12-02'] = { note: 'typed' }; });
  C.signIn(); await C.sync();
  eq(C.s.sessions, base().sessions);
  ok(C.spares()[0].state.days['2026-12-02']);
});
await test('S5 race: B saves between A’s fetch and A’s write, B’s change survives', async () => {
  const [A, B] = await pair();
  A.edit(s => { s.days['2026-12-23'] = { note: 'A' }; });
  B.edit(s => { s.days['2026-12-24'] = { note: 'B' }; });
  server.beforeWrite = async () => { await B.sync(); };
  await A.sync();
  await B.sync(); await A.sync();
  ok(!!cloud().days['2026-12-24'] && !!cloud().days['2026-12-23'], 'cloud days=' + Object.keys(cloud().days));
  eq(Object.keys(A.s.days).sort(), Object.keys(B.s.days).sort());
});
await test('S6 a second conflict does not overwrite the previous spare copy (2 kept, newest first)', async () => {
  const [A, B] = await pair();
  // since Audit 3 a spare copy is only kept when something of this device is not in the result (a real conflict)
  B.edit(s => { s.days['2026-12-20'].note = 'B1'; s.days['2026-12-25'] = { note: 'B1' }; }); A.edit(s => { s.days['2026-12-20'].note = 'A1'; });
  await A.sync(); await B.sync();
  B.edit(s => { s.days['2026-12-20'].note = 'B2'; s.days['2026-12-27'] = { note: 'B2' }; }); A.edit(s => { s.days['2026-12-20'].note = 'A2'; });
  await A.sync(); await B.sync();
  const sp = B.spares().filter(x => /other device won/.test(x.why));
  eq(sp.length, 2);
  ok(sp[0].state.days['2026-12-27'] && !sp[1].state.days['2026-12-27'], 'newest first');
});
await test('S6c safety copies (restore, reset) never push out the copies of a real conflict', async () => {
  const [A, B] = await pair();
  B.edit(s => { s.days['2026-12-20'].note = 'B1'; s.days['2026-12-25'] = { note: 'B1' }; }); A.edit(s => { s.days['2026-12-20'].note = 'A1'; });
  await A.sync(); await B.sync();
  ok(B.spares().some(x => x.kind === 'conflict'), 'conflict copy kept');
  for (let i = 0; i < 3; i++) { step(); B.S.keepSpare(clone(B.s), 'Your data before “Reset all data”'); }
  const sp = B.spares();
  eq(sp.filter(x => x.kind === 'conflict').length, 1, 'the conflict copy is still there');
  eq(sp.filter(x => x.kind !== 'conflict').length, 2, 'two newest safety copies');
  ok(sp.find(x => x.kind === 'conflict').state.days['2026-12-25'], 'with the lost data');
});
await test('Today shows a sync problem with Retry, and nothing once it works again', async () => {
  const [A] = await pair();
  eq(A.S.signedOutHint(), '');
  server.err = 'boom'; A.edit(s => { s.days['2026-12-21'] = { note: 'x' }; }); await A.sync();
  ok(/Sync problem/.test(A.S.signedOutHint()) && /data-a="syncNow"/.test(A.S.signedOutHint()), A.S.signedOutHint());
  server.err = null; await A.sync();
  eq(A.S.signedOutHint(), '');
  ok(cloud().days['2026-12-21'], 'the change went up after the retry');
});
await test('50 agents #44: a new device with nothing logged points to the sign-in', async () => {
  resetServer();
  const C = device('C', { v: 1, settings: {}, days: {}, sessions: [], tomb: {} });
  await C.S.client().auth.signOut(); /* the auth state is known: nobody signed in */
  ok(/New device\? Sign in/.test(C.S.signedOutHint()), C.S.signedOutHint());
  const D = device('D', base()); await D.S.client().auth.signOut();
  eq(D.S.signedOutHint(), '', 'data on the device, never signed in: no hint');
});
await test('Today says «Not signed in» after the session ended', async () => {
  const [A] = await pair();
  await A.S.client().auth.signOut();
  ok(/Not signed in/.test(A.S.signedOutHint()));
});
await test('S6b a merge without conflict keeps no spare copy (the two slots stay for real losses)', async () => {
  const [A, B] = await pair();
  B.edit(s => { s.days['2026-12-25'] = { note: 'B1' }; }); A.edit(s => { s.days['2026-12-26'] = { note: 'A1' }; });
  await A.sync(); await B.sync();
  eq(B.spares().length, 0);
  ok(cloud().days['2026-12-25'] && cloud().days['2026-12-26']);
});
await test('S7 size of a state with 3000 days stays well below the storage limit with base + 2 spare copies', async () => {
  const big = base(); for (let i = 0; i < 3000; i++) big.days['d' + i] = { note: 'x'.repeat(300) };
  const mb = JSON.stringify(big).length / 1e6;
  console.log('     info: ' + mb.toFixed(2) + ' MB per copy');
  ok(mb < 1.25);
});

/* ===== further scenarios from QA4 ===== */
await test('Import A→B: B (dirty) takes the import as a whole, also the values B changed', async () => {
  const [A, B] = await pair();
  B.edit(s => { s.sessions[0].reps = 99; s.days['2026-12-29'] = { note: 'B only' }; });
  A.importBackup(Object.assign(base(), { sessions: [{ id: 's1', reps: 7 }] }));
  await A.sync(); await B.sync(); await A.sync();
  eq(B.s.sessions, [{ id: 's1', reps: 7 }]);
  eq(A.s.sessions, [{ id: 's1', reps: 7 }]);
  ok(!B.s.days['2026-12-29'] && B.spares()[0].state.days['2026-12-29'], 'B’s change lives on in the spare copy');
});
await test('Import on both devices: the newer import wins as a whole', async () => {
  const [A, B] = await pair();
  B.importBackup(Object.assign(base(), { sessions: [{ id: 'b' }] }));
  A.importBackup(Object.assign(base(), { sessions: [{ id: 'a' }] })); // later
  await B.sync(); await A.sync(); await B.sync();
  eq(A.s.sessions, [{ id: 'a' }]); eq(B.s.sessions, [{ id: 'a' }]);
});
await test('Delete A→B: a day and a session deleted on A do not come back from B (dirty elsewhere)', async () => {
  const [A, B] = await pair();
  A.edit(s => { delete s.days['2026-12-20']; s.sessions = s.sessions.filter(x => x.id !== 's2'); s.tomb.s2 = '2026-12-22'; });
  B.edit(s => { s.settings.theme = 'dark'; });
  await A.sync(); await B.sync(); await A.sync();
  for (const d of [A, B]) {
    ok(!d.s.days['2026-12-20'], d.name + ' day back');
    ok(!sess(d, 's2'), d.name + ' session back');
    eq(d.s.settings.theme, 'dark');
  }
});
await test('Delete without tombstone (e.g. a measurement) also stays deleted', async () => {
  const [A, B] = await pair(Object.assign(base(), { measures: [{ id: 'm1', w: 80 }, { id: 'm2', w: 81 }] }));
  A.edit(s => { s.measures = s.measures.filter(x => x.id !== 'm1'); });
  B.edit(s => { s.days['2026-12-30'] = { note: 'B' }; });
  await A.sync(); await B.sync();
  eq(cloud().measures.map(x => x.id), ['m2']);
});
await test('Offline on both: different entries are all kept, same value → the newer edit wins, the other is a spare', async () => {
  const [A, B] = await pair();
  // offline: nothing syncs while both edit
  A.edit(s => { s.days['2026-12-20'].note = 'A early'; s.days['2026-12-23'] = { note: 'A' }; });
  B.edit(s => { s.sessions[1].reps = 4; s.days['2026-12-24'] = { note: 'B' }; });
  B.edit(s => { s.days['2026-12-20'].note = 'B late'; });
  await A.sync(); await B.sync(); await A.sync();
  for (const d of [A, B]) {
    eq(d.s.days['2026-12-20'].note, 'B late', d.name);
    ok(d.s.days['2026-12-23'] && d.s.days['2026-12-24'], d.name + ' both new days');
    eq(sess(d, 's2').reps, 4, d.name);
  }
  // A's edit lost the conflict on B's merge: the cloud copy with "A early" is kept on B
  ok(B.spares().some(x => x.state.days['2026-12-20'].note === 'A early'), 'A’s version is kept as a spare');
});
await test('Offline on both, the earlier device syncs last: its older edit of the same value does not win', async () => {
  const [A, B] = await pair();
  B.edit(s => { s.days['2026-12-20'].note = 'B early'; });
  A.edit(s => { s.days['2026-12-20'].note = 'A late'; });
  await A.sync(); await B.sync();
  eq(cloud().days['2026-12-20'].note, 'A late');
  eq(B.s.days['2026-12-20'].note, 'A late');
  ok(B.spares()[0].state.days['2026-12-20'].note === 'B early');
});
await test('Weight steps per exercise (liftStep): different exercises on two devices are both kept, the same one → the newer edit', async () => {
  const [A, B] = await pair(Object.assign(base(), { liftStep: { sq: 5 } }));
  A.edit(s => { s.liftStep.bp = 2; });
  B.edit(s => { s.liftStep.row = 1.25; });
  B.edit(s => { s.liftStep.sq = 2.5; });
  await A.sync(); await B.sync(); await A.sync();
  const sorted = o => Object.keys(o).sort().map(k => [k, o[k]]);
  for (const d of [A, B]) eq(sorted(d.s.liftStep), [['bp', 2], ['row', 1.25], ['sq', 2.5]], d.name);
  // a device that never had the field (older version) does not remove it
  const [C, E] = await pair(Object.assign(base(), { liftStep: { sq: 5 } }));
  E.edit(s => { s.days['2026-12-26'] = { note: 'E' }; });
  await C.sync(); await E.sync(); await C.sync();
  eq(C.s.liftStep, { sq: 5 }); eq(E.s.liftStep, { sq: 5 });
});
await test('Sets of one session edited on two devices are merged set by set', async () => {
  const init = Object.assign(base(), { sessions: [{ id: 'g', sets: { sq: [{ kg: 100, r: 5 }, { kg: 100, r: 5 }, { kg: 100, r: 5 }] } }] });
  const [A, B] = await pair(init);
  A.edit(s => { s.sessions[0].sets.sq[0].r = 6; });
  B.edit(s => { s.sessions[0].sets.sq[2].kg = 105; });
  await A.sync(); await B.sync(); await A.sync();
  eq(A.s.sessions[0].sets.sq, [{ kg: 100, r: 6 }, { kg: 100, r: 5 }, { kg: 105, r: 5 }]);
  eq(B.s.sessions[0].sets.sq, A.s.sessions[0].sets.sq);
});
await test('Delete vs. later edit of the same day: the later edit wins', async () => {
  const [A, B] = await pair();
  A.edit(s => { delete s.days['2026-12-20']; });
  B.edit(s => { s.days['2026-12-20'].note = 'kept'; });
  await A.sync(); await B.sync();
  eq(cloud().days['2026-12-20'], { note: 'kept' });
});
await test('Race on the very first upload: the slower device does not overwrite, its data is a spare copy', async () => {
  resetServer();
  const A = device('A', base()), B = device('B', { v: 1, settings: {}, days: { x: { note: 'B' } }, sessions: [], tomb: {} });
  A.edit(s => { s.days['2026-12-21'] = { note: 'A before sign-in' }; });
  B.edit(s => { s.days.x.note = 'B'; });
  A.signIn(); B.signIn();
  server.beforeWrite = async () => { await B.sync(); };
  await A.sync();
  eq(cloud().days, { x: { note: 'B' } }, 'B was first, A adopted it');
  ok(A.spares()[0].state.sessions.length === 2, 'A’s own data is kept as a spare');
});
await test('An edit made while the upload runs is not marked as sent', async () => {
  const [A] = await pair();
  A.edit(s => { s.days['2026-12-23'] = { note: 'first' }; });
  server.beforeWrite = async () => { A.edit(s => { s.days['2026-12-23'].note = 'second'; }); };
  await A.sync();
  await A.sync();
  eq(cloud().days['2026-12-23'].note, 'second');
});
await test('Conditional update that never matches (format problem) falls back to a plain save once', async () => {
  const [A] = await pair();
  server.casBroken = true;
  A.edit(s => { s.days['2026-12-23'] = { note: 'A' }; });
  await A.sync();
  eq(cloud().days['2026-12-23'], { note: 'A' });
});

/* ===== lists without an id (Audit 3 medium, Sim 11 / 17b) ===== */
await test('Sim 11: a new 5 km result on each device: both stay, sorted by date', async () => {
  const [A, B] = await pair(Object.assign(base(), { bench: { k5: [{ date: '2026-11-15', v: 1290 }] } }));
  A.edit(s => { s.bench.k5.push({ date: '2026-12-20', v: 1250 }); });
  B.edit(s => { s.bench.k5.push({ date: '2026-12-21', v: 1240 }); });
  await A.sync(); await B.sync(); await A.sync();
  eq(cloud().bench.k5.map(e => e.date), ['2026-11-15', '2026-12-20', '2026-12-21']);
  eq(A.s.bench.k5, B.s.bench.k5);
});
await test('Sim 11: one device replaces a result, the other corrects it: no mix of date and value', async () => {
  const [C, D] = await pair(Object.assign(base(), { bench: { k5: [{ date: '2026-12-01', v: 1300 }] } }));
  C.edit(s => { s.bench.k5 = [{ date: '2026-12-02', v: 1280 }]; });
  D.edit(s => { s.bench.k5[0].v = 1295; });
  await C.sync(); await D.sync();
  const k5 = cloud().bench.k5;
  ok(!k5.some(e => e.date === '2026-12-02' && e.v === 1295), 'mixed entry: ' + JSON.stringify(k5));
  ok(k5.some(e => e.date === '2026-12-02' && e.v === 1280), 'C’s entry stays: ' + JSON.stringify(k5));
});
await test('Sim 17b: a new plan phase on each device: both stay', async () => {
  const ph = (from, name) => ({ from, to: from, name, week: ['A', 'REST', 'B', 'REST', 'C', 'RIDE', 'REST'] });
  const [A, B] = await pair(Object.assign(base(), { plan: { v: 1, phases: [ph('2026-12-01', 'Base')] } }));
  A.edit(s => { s.plan.phases.push(ph('2027-01-04', 'Build A')); });
  B.edit(s => { s.plan.phases.push(ph('2027-02-01', 'Build B')); });
  await A.sync(); await B.sync(); await A.sync();
  eq(cloud().plan.phases.map(p => p.name), ['Base', 'Build A', 'Build B']);
});
await test('Sim 16: the plan undo snapshot stays per device', async () => {
  const [A, B] = await pair();
  A.edit(s => { s.planUndo = { w: 'A' }; s.days['2026-12-23'] = { note: 'A' }; });
  B.edit(s => { s.planUndo = { w: 'B' }; s.days['2026-12-24'] = { note: 'B' }; });
  await A.sync(); await B.sync();
  eq(B.s.planUndo, { w: 'B' });
});
await test('Edit times older than 120 days are dropped', async () => {
  const [A] = await pair();
  A.edit(s => { s.mt = { 'days|old': '2026-01-01T00:00:00.000Z' }; s.days['2026-12-23'] = { note: 'x' }; });
  ok(!A.s.mt['days|old'] && A.s.mt['days|2026-12-23']);
});

/* ===== migration of existing devices (states without edit times or base) ===== */
function oldDevice(name, state, dirty) {
  return device(name, state, { 'k.sync': JSON.stringify({ remoteAt: server.row.updated_at, dirty: !!dirty, localAt: null, lastOk: null }) });
}
await test('Migration: an updated device without changes takes its state as base and merges per entry', async () => {
  resetServer(); write(base()); // cloud written by the old app version
  const A = oldDevice('A', base()), B = oldDevice('B', base());
  A.signIn(); B.signIn();
  ok(B.store.has('k.base'), 'base seeded');
  A.edit(s => { s.days['2026-12-20'].note = 'A'; });
  B.edit(s => { s.days['2026-12-24'] = { note: 'B' }; });
  await A.sync(); await B.sync();
  eq(cloud().days['2026-12-20'].note, 'A'); ok(!!cloud().days['2026-12-24']);
});
await test('Migration: an updated device with unsent changes and no base: the newer copy wins as a whole, the other is a spare', async () => {
  resetServer(); write(base());
  const B = oldDevice('B', Object.assign(base(), { days: { '2026-12-20': { note: 'B offline' } } }), true);
  const A = oldDevice('A', base());
  A.signIn(); B.signIn();
  ok(!B.store.has('k.base'));
  step(); A.edit(s => { s.days['2026-12-20'].note = 'A newer'; }); await A.sync();
  await B.sync();
  eq(B.s.days['2026-12-20'].note, 'A newer');
  ok(B.spares()[0].state.days['2026-12-20'].note === 'B offline');
});
await test('States without mt/imp: three-way merge works, a conflict falls back to the device / server times', async () => {
  const S = device('X', {}).S;
  const m = S.merge({ days: { a: 1, c: 1 }, tomb: {} }, { days: { a: 1, c: 3 }, tomb: {} }, { days: { a: 1, b: 2, c: 2 }, tomb: {} },
    { local: '2026-12-22T09:00:00Z', remote: '2026-12-22T08:00:00.000123+00:00' });
  eq(m.state.days, { a: 1, b: 2, c: 2 });
  ok(m.lost.r && !m.lost.l);
});
await test('Spec 3 merge: settings.wko per key, plan wk the newer plan entry, Send again per day', async () => {
  const S = device('X', {}).S;
  const SS = [{ min: 10, lo: 88, u: 'ftp' }], SS2 = [{ min: 20, lo: 90, u: 'ftp' }];
  const base = { settings: { theme: 'auto', wko: { ride: false, run: false } }, plan: { sessions: { ZW_SS: { t: 'Z', k: 'c', wk: SS } } }, days: {}, tomb: {} };
  const r = clone(base), l = clone(base);
  r.settings.wko.ride = true; /* other device: rides on */
  l.settings.wko.run = true;  /* this device: runs on */
  r.days['2027-01-06'] = { wkAgain: 5 };
  l.days['2027-01-07'] = { wkAgain: 6 };
  r.plan.sessions.ZW_SS.wk = SS2; r.mt = { 'plan|sessions': '2026-12-22T10:00:00Z' };
  l.plan.sessions.ZW_SS.wk = [{ min: 30, lo: 95, u: 'ftp' }]; l.mt = { 'plan|sessions': '2026-12-22T09:00:00Z' };
  const m = S.merge(base, r, l, {}).state;
  eq(m.settings.wko, { ride: true, run: true });
  eq(m.plan.sessions.ZW_SS.wk, SS2, 'the newer plan entry wins');
  eq(Object.keys(m.days).sort(), ['2027-01-06', '2027-01-07']);
  /* one device changes the minutes, the other the target: the newer workout as a whole, not a mix */
  const r2 = clone(base), l2 = clone(base);
  r2.plan.sessions.ZW_SS.wk = [{ min: 12, lo: 88, u: 'ftp' }]; r2.mt = { 'plan|sessions': '2026-12-22T08:00:00Z' };
  l2.plan.sessions.ZW_SS.wk = [{ min: 10, lo: 92, u: 'ftp' }]; l2.mt = { 'plan|sessions': '2026-12-22T09:00:00Z' };
  const m2 = S.merge(base, r2, l2, {});
  eq(m2.state.plan.sessions.ZW_SS.wk, [{ min: 10, lo: 92, u: 'ftp' }]);
  ok(m2.lost.r, 'the other version is kept as a spare copy');
  /* only one side changed wk: taken over */
  const r3 = clone(base); r3.plan.sessions.ZW_SS.wk = SS2;
  eq(S.merge(base, r3, clone(base), {}).state.plan.sessions.ZW_SS.wk, SS2);
  /* a device without the field (older version) never removes it */
  const old = clone(base); delete old.settings.wko;
  eq(S.merge(old, clone(base), old, {}).state.settings.wko, base.settings.wko);
});
await test('Aptitude test (state.exam): results per id from both devices, a deletion stays, on / reg the newer edit', async () => {
  const S = device('X', {}).S;
  const base = { exam: { on: true, reg: null, res: { a: { k: 'run2000', d: '2027-01-05', v: 470 }, b: { k: 'wkp', d: '2027-01-06', v: 40.1 } } }, days: {}, tomb: {} };
  const r = clone(base), l = clone(base);
  r.exam.res.c = { k: 'swim100', d: '2027-01-08', v: 75 };   /* other device: a swim */
  l.exam.res.d = { k: 'bbp', d: '2027-01-09', v: 52.3 };     /* this device: a ball course */
  delete l.exam.res.b;                                        /* this device deleted a result */
  r.exam.reg = '2027-01-10';                                  /* other device ticked «registered» */
  const m = S.merge(base, r, l, {}).state;
  eq(Object.keys(m.exam.res).sort(), ['a', 'c', 'd']);
  eq(m.exam.reg, '2027-01-10'); eq(m.exam.on, true);
  /* both changed the switch: the newer edit wins, the other is kept as a spare copy */
  const r2 = clone(base), l2 = clone(base);
  r2.exam.on = false; r2.mt = { 'exam|on': '2026-12-22T10:00:00Z' };
  l2.exam.reg = '2027-01-11'; l2.exam.on = 'x'; l2.mt = { 'exam|on': '2026-12-22T09:00:00Z' };
  const m2 = S.merge(base, r2, l2, {});
  eq([m2.state.exam.on, m2.state.exam.reg], [false, '2027-01-11']);
  /* a device without the field (older version) never removes it */
  const old = clone(base); delete old.exam;
  eq(S.merge(old, clone(base), old, {}).state.exam, base.exam);
});
await test('Edit times: a save stamps only the entries that changed', async () => {
  const [A] = await pair();
  A.edit(s => { s.days['2026-12-20'].note = 'x'; });
  const t1 = A.s.mt['days|2026-12-20'];
  ok(t1 && !A.s.mt['sessions|s1'], JSON.stringify(A.s.mt));
  A.edit(s => { s.sessions[0].reps = 1; });
  eq(A.s.mt['days|2026-12-20'], t1);
  ok(A.s.mt['sessions|s1'] > t1);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
