/* Checks the PRIVATE import files (outside the repo) against the agreed rules. Skipped when the files are not there.
   Prints no values. Run: node tests/import-files.test.mjs */
import { createRequire } from 'module';
import fs from 'fs';
const require = createRequire(import.meta.url);
const P = require('../js/plan.js'), L = require('../js/lift.js');
const DIR = 'C:/Users/silab/Documents/05 - Sport/Daten/import/';
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); } }
function ok(v, msg) { if (!v) throw new Error(msg || 'expected true'); }
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((msg || '') + ' expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); }
const block = f => { const t = fs.readFileSync(DIR + f, 'utf8'); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); };

if (!fs.existsSync(DIR + 'lifedash-import.txt') || !fs.existsSync(DIR + 'plan-import.txt')) {
  console.log('skipped: private import files not found');
} else {
  const x = L.parseData(block('lifedash-import.txt')), T = x.templates;
  test('import: no warnings, templates and sessions parse', () => { eq(x.warn, []); ok(T.OA && T.OB && T.UK && T.FX); ok(x.sessions.length > 0); });
  test('import: time limits 45 / 46 / 48 / 47 min', () => { eq([T.UK.max, T.OA.max, T.OB.max, T.FX.max], [45, 46, 48, 47]); });
  test('import: supersets OA fp+lrc, tri+bay and OB cfl+rfl', () => {
    const g = []; Object.keys(T).forEach(k => T[k].ex.forEach(e => { if (e.g) g.push(k + ':' + e.id); }));
    eq(g.sort(), ['OA:bay', 'OA:fp', 'OA:lrc', 'OA:tri', 'OB:cfl', 'OB:rfl']);
  });
  test('import: Dead Hang (sec) at the end of OB; UK main = leg press, perfect squat is its alternative', () => {
    const ob = T.OB.ex, last = ob[ob.length - 1]; ok(last.id === 'dh' && last.sec, 'OB ends with Dead Hang in seconds');
    eq(T.UK.ex[0].id, 'lp'); eq((T.UK.ex[0].alt || []).map(e => e.id), ['psq']);
  });
  test('import: leg extension / leg curl are no superset', () => {
    ['le', 'lcl'].forEach(id => ok(!T.UK.ex.find(e => e.id === id).g));
  });
  test('import: isolation at the end of every current template is optional, basics are not', () => {
    ['OA', 'OB', 'UK', 'FX'].forEach(k => {
      const ex = T[k].ex, last = ex[ex.length - 1]; ok(last.opt, k + ' last exercise optional');
      const firstOpt = ex.findIndex(e => e.opt); ok(ex.slice(firstOpt).every(e => e.opt), k + ': optional block is contiguous at the end');
      ok(!ex[0].opt, k + ' first exercise is not optional');
    });
  });
  const pb = P.parsePlan(block('plan-import.txt').plan, id => !!(T[id] || P.DEFAULT.sessions[id]));
  const plan = P.mergePlan(P.defaultPlan(), pb.plan), S = P.sessionsOf(plan);
  const id = d => P.planFor(plan, d, null, S).id, pm = d => (P.pmFor(plan, d, S) || {}).id || '';
  test('plan: no warnings', () => eq(pb.warn, []));
  test('plan: lead-in until Mon 4 Jan', () => {
    eq(id('2026-12-22'), 'UK'); eq(id('2026-12-23'), 'OB'); eq(id('2026-12-24'), 'REST'); eq(id('2026-12-25'), 'REST');
    eq(id('2026-12-26') + id('2026-12-30'), 'DL_RUNDL_RUN'); eq(id('2026-12-29'), 'REST'); eq(id('2026-12-28'), 'REST');
    ok(P.isOpt('WE', S) && id('2027-01-02') === 'WE' && id('2027-01-03') === 'WE', 'Sat/Sun 2./3.1. optional');
  });
  test('plan: normal week Mon–Sun, morning', () => {
    eq(id('2027-01-04'), 'UK'); eq(id('2027-01-05'), 'OA'); eq(id('2027-01-07'), 'OB'); eq(id('2027-01-08'), 'FX'); eq(id('2027-01-09'), 'WE');
  });
  test('plan: Tue and Thu evenings, Wed A/B', () => {
    eq(pm('2027-01-05'), 'ZW2'); eq(pm('2027-01-07'), 'RUN_E2');
    eq(id('2027-01-20'), 'RUN_I'); eq(pm('2027-01-20'), ''); eq(id('2027-01-13'), 'RUN_L'); eq(pm('2027-01-13'), 'ZW_VI');
  });
  test('plan: tests replace Wednesday on 6 Jan and 27 Jan', () => {
    ok(/^T/.test(id('2027-01-06')) && /^T/.test(id('2027-01-27'))); eq(pm('2027-01-06'), ''); eq(pm('2027-01-27'), '');
  });
  test('plan: Flex and weekend optional, strength days are not', () => { ok(P.isOpt('FX', S) && P.isOpt('WE', S)); ok(!P.isOpt('UK', S) && !P.isOpt('OA', S) && !P.isOpt('OB', S)); });
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
