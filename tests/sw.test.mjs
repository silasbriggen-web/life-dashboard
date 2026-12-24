/* sw.js install: the sync library from the old cache is taken over, the network is not needed for it (50 agents #32) */
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const src = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const run = async (oldLib, net) => {
  const stores = {}, handlers = {};
  const store = n => (stores[n] = stores[n] || new Map());
  const caches = {
    open: async n => ({ addAll: async () => {}, put: async (k, v) => store(n).set(String(k.url || k), v), add: async r => { if (!net) throw new Error('offline'); store(n).set(r.url, 'net'); } }),
    match: async k => (oldLib && String(k).includes('supabase') ? (oldLib === 'opaque' ? { type: 'opaque' } : 'old-copy') : undefined),
    keys: async () => Object.keys(stores), delete: async () => true
  };
  class Request { constructor(u) { this.url = u; } }
  const self = { addEventListener: (t, f) => { handlers[t] = f; }, clients: { claim: async () => {} }, skipWaiting: () => {} };
  vm.runInNewContext(src, { self, caches, Request, URL, fetch: async () => { throw new Error('x'); }, console });
  let p; handlers.install({ waitUntil: x => { p = x; } }); await p;
  const n = Object.keys(stores)[0];
  return [...store(n).entries()].find(([k]) => k.includes('supabase'));
};
let e = await run(true, false);
ok(e && e[1] === 'old-copy', 'offline update keeps the old copy of the sync lib: ' + JSON.stringify(e));
e = await run(false, true);
ok(e && e[1] === 'net', 'first install loads it from the network');
e = await run(false, false);
ok(!e, 'offline first install: no copy, no error');
e = await run('opaque', true);
ok(e && e[1] === 'net', 'an opaque old copy is not taken over (it would fail the integrity check)');
console.log(pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
