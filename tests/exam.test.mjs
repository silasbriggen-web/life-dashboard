/* Aptitude test Bern (js/exam.js): public facts, times, the watch 2000 m, countdowns. Synthetic data only.
   Run: node tests/exam.test.mjs */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const X = require('../js/exam.js');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); } }
function eq(a, b) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error('expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'not true'); }

test('public facts as in the rules: deadline, main date, retest, four motor tests', () => {
  eq([X.BERN.reg, X.BERN.test, X.BERN.retest], ['2027-02-15', ['2027-05-07', '2027-05-08'], '2027-06-12']);
  eq(X.PARTS.map(p => p.k), ['run2000', 'swim100', 'wkp', 'bbp']);
  eq(X.PARTS.map(p => p.t), ['s', 's', 'ds', 'ds']);
  ok(/^https:\/\/www\.ispw\.unibe\.ch\//.test(X.BERN.src) && /Ausfuehrungsbestimmungen/.test(X.BERN.rules), 'sources linked');
});
test('times: m:ss and seconds; whole seconds for run and swim, tenths for the courses', () => {
  eq(X.parseTime('7:45', 'run2000'), 465);
  eq(X.parseTime('465', 'run2000'), 465);
  eq(X.parseTime('7:45.6', 'run2000'), 466);
  eq(X.parseTime('1:12', 'swim100'), 72);
  eq(X.parseTime('38,44', 'wkp'), 38.4);
  eq(X.parseTime('0:38.4', 'wkp'), 38.4);
  eq(X.parseTime('1:05.2', 'bbp'), 65.2);
});
test('times: a typo or a value out of range is refused, never guessed', () => {
  eq(X.parseTime('7.45', 'run2000'), null); /* 7 s: no 2000 m */
  eq(X.parseTime('', 'run2000'), null);
  eq(X.parseTime('abc', 'wkp'), null);
  eq(X.parseTime('7:75', 'run2000'), null);
  eq(X.parseTime('25:00', 'run2000'), null);
  eq(X.parseTime('3', 'bbp'), null);
  eq(X.parseTime('1:12', 'nope'), null);
});
test('format: m:ss, tenths with s, a minute and more as m:ss.t', () => {
  eq([X.fmt(465, 'run2000'), X.fmt(72, 'swim100'), X.fmt(38.4, 'wkp'), X.fmt(65.2, 'bbp'), X.fmt(60, 'bbp'), X.fmt(null, 'wkp')], ['7:45', '1:12', '38.4 s', '1:05.2', '1:00.0', '–']);
});
const S = res => ({ exam: { on: true, res } });
test('results: oldest first, a broken entry is skipped', () => {
  const s = S({ a: { k: 'wkp', d: '2027-01-10', v: 40.1 }, b: { k: 'wkp', d: '2027-01-03', v: 41.5 }, c: { k: 'wkp', d: 'x', v: 1 }, d: { k: 'wkp', d: '2027-01-04', v: '39' }, e: null, f: { k: 'bbp', d: '2027-01-05', v: 50 } });
  eq(X.list(s, 'wkp').map(x => x.id), ['b', 'a']);
  eq(X.list({ exam: 'broken' }, 'wkp'), []);
  eq(X.list({}, 'wkp'), []);
});
test('line: newest and best of your own results', () => {
  const l = X.lineOf(S({ a: { k: 'wkp', d: '2027-01-03', v: 39.0 }, b: { k: 'wkp', d: '2027-01-10', v: 40.1 } }), 'wkp');
  eq([l.src, l.last.v, l.best.v, l.best.d, l.n], ['own', 40.1, 39.0, '2027-01-03', 2]);
});
test('2000 m: the watch best only without a result of your own, and marked as from the watch', () => {
  const w = { v: 431.6, d: '2026-12-01' };
  eq(X.lineOf(S({}), 'run2000', w), { src: 'watch', last: { v: 432, d: '2026-12-01' }, best: null, n: 0 });
  const l = X.lineOf(S({ a: { k: 'run2000', d: '2027-01-12', v: 470 } }), 'run2000', w);
  eq([l.src, l.last.v], ['own', 470]); /* a real test comes first, even when the watch says faster */
  eq(X.lineOf(S({}), 'swim100', w), null); /* the watch value is only for the 2000 m */
  eq(X.lineOf(S({}), 'run2000', { v: 0 }), null);
  eq(X.lineOf(S({}), 'run2000', null), null);
});
test('countdown: deadline day still open, the day after closed; test days; after', () => {
  const off = { exam: { on: true } };
  let c = X.countdown('2026-12-24', off); eq([c.toReg, c.regOpen, c.toTest, c.testNow, c.past], [53, true, 134, false, false]);
  c = X.countdown('2027-02-15', off); eq([c.toReg, c.regOpen, c.regMissed], [0, true, false]);
  c = X.countdown('2027-02-16', off); eq([c.regOpen, c.regMissed], [false, true]);
  c = X.countdown('2027-02-16', { exam: { on: true, reg: '2027-01-20' } }); eq([c.reg, c.regOpen, c.regMissed], ['2027-01-20', false, false]);
  c = X.countdown('2027-05-08', off); eq([c.testNow, c.past], [true, false]);
  c = X.countdown('2027-05-09', off); eq([c.testNow, c.past, c.toRetest], [false, true, 34]);
});
test('state: off unless on is exactly true; a bad reg date counts as not registered', () => {
  eq(X.get({}).on, false); eq(X.get({ exam: { on: 'yes' } }).on, false); eq(X.get({ exam: { on: true } }).on, true);
  eq(X.get({ exam: { on: true, reg: 'soon' } }).reg, null);
});
test('public code: no personal values, only the test facts', () => {
  const src = require('fs').readFileSync(new URL('../js/exam.js', import.meta.url), 'utf8');
  ok(!/Silas/i.test(src), 'no name in the code');
  ok(!/\bpoints?\s*[:=]\s*\d/.test(src), 'no point values');
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
