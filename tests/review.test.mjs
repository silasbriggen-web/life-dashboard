/* Week review and weight tests. Run: node tests/review.test.mjs */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const R = require('../js/review.js');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); } }
function eq(a, b) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error('expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); }
function ok(v, m) { if (!v) throw new Error(m || 'expected true'); }

const MON = '2026-12-14';
const add = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const D = i => add(MON, i);
const sl = (code, state, o) => Object.assign({ code, plannedCode: code, state }, o || {});
const days = [
  { d: D(0), slots: [sl('UK', 'done')] },
  { d: D(1), slots: [sl('OA', 'done'), sl('Z2', 'done', { opt: true })] },
  { d: D(2), slots: [sl('FX', 'done', { plannedCode: 'OB' })] },
  { d: D(3), slots: [sl('RUN', 'missed')] },
  { d: D(4), slots: [sl('FX', 'skipped', { opt: true })] },
  { d: D(5), slots: [sl('LR', 'done')] },
  { d: D(6), slots: [] }
];
const inp = {
  mon: MON, days, mins: { Strength: 120, Run: 0, Ride: 76, Other: 0 },
  rows: { [D(0)]: { sleep_h: 7, hrv: 60 }, [D(1)]: { sleep_h: 8, hrv: 70 }, [D(2)]: { sleep_h: null, hrv: 80 } },
  hrvBase: { mean: 65 }, ampel: { [D(0)]: 'green', [D(1)]: 'green', [D(2)]: 'yellow', [D(3)]: 'red' },
  weights: { [D(0)]: 80, [D(2)]: 80.4, [add(D(0), -7)]: 79.6, [add(D(4), -7)]: 79.8 },
  checkins: { [D(0)]: { feel: 8 }, [D(1)]: { feel: 7 } }
};

test('week key and range label', () => { eq(R.weekKey('2026-12-14'), '2026-W51'); eq(R.weekKey('2026-12-28'), '2026-W53'); eq(R.rangeLabel('2026-12-14'), '14.–20.12.'); eq(R.rangeLabel('2026-11-30'), '30.11.–6.12.'); });
test('planned vs done / swapped / skipped; optional sessions are counted apart', () => {
  const r = R.weekReview(inp);
  eq([r.planned, r.done, r.swapped, r.skipped, r.optDone], [6, 5, 1, 1, 1]);
});
test('optional sessions that were done count as planned and done, like the week stats; undone ones stay out', () => {
  const r = R.weekReview({ mon: MON, days: [{ d: D(5), slots: [sl('A', 'done', { opt: true }), sl('B', 'done', { opt: true })] }, { d: D(6), slots: [sl('C', 'done', { opt: true }), sl('D', 'open', { opt: true })] }] });
  eq([r.planned, r.done, r.optDone], [3, 3, 3]);
  ok(/3 von 3 geplanten gemacht, davon 3 optional/.test(R.reviewText(MON, r, null)));
});
test('minutes, sleep, HRV against the baseline', () => {
  const r = R.weekReview(inp);
  eq(r.mins.total, 196); eq(r.sleepAvg, 7.5); eq(r.hrvAvg, 70); eq(r.hrvPct, 8); eq(r.hrvBase, 65);
});
test('traffic light distribution, weight change, check-in average', () => {
  const r = R.weekReview(inp);
  eq(r.ampel, { green: 2, yellow: 1, red: 1, sick: 0 }); eq(r.weight, 80.2); eq(r.weightPrev, 79.7); eq(r.weightDelta, 0.5); eq(r.feelAvg, 7.5);
});
test('a week without data gives nulls, not NaN', () => {
  const r = R.weekReview({ mon: MON, days: days.map(x => ({ d: x.d, slots: [] })) });
  eq([r.planned, r.sleepAvg, r.hrvAvg, r.hrvPct, r.weight, r.weightDelta, r.feelAvg, r.ampelN], [0, null, null, null, null, null, null, 0]);
});
test('training line: ticks, swaps, misses; rest days and undone optional sessions stay out', () => {
  eq(R.weekReview(inp).line, 'Mo UK ✓ · Di OA ✓ · Di Z2 ✓ · Mi FX ✓ (statt OB) · Do RUN ✗ · Sa LR ✓');
});
test('Copy text: one table row in the log format, then the figures (German)', () => {
  const t = R.reviewText(MON, R.weekReview(inp), { note: 8, good: 'Long Ride | gut', change: 'Do\nfrüher schlafen' });
  const lines = t.split('\n');
  eq(lines[0], '| 14.–20.12. | 8 | Long Ride / gut | Do früher schlafen | Mo UK ✓ · Di OA ✓ · Di Z2 ✓ · Mi FX ✓ (statt OB) · Do RUN ✗ · Sa LR ✓ |  |');
  ok(lines[0].split('|').length === 8, 'six cells');
  const rest = lines.slice(2); ok(rest.length >= 3 && rest.length <= 5, rest.length + ' figure lines');
  ok(/5 von 6/.test(t) && /Schlaf Ø 7,5 h/.test(t) && /HRV Ø 70 ms \(\+8 %/.test(t) && /2 grün · 1 gelb · 1 rot/.test(t) && /\+0,5 kg zur Vorwoche/.test(t), t);
});
test('empty review fields stay empty cells', () => {
  const t = R.reviewText(MON, R.weekReview({ mon: MON, days: [] }), null);
  eq(t.split('\n')[0], '| 14.–20.12. |  |  |  |  |  |');
});
test('weight series: 7-day average, week averages', () => {
  const s = R.weightSeries({ '2026-12-14': 80, '2026-12-16': 81, '2026-12-22': 82 });
  eq(s.map(x => x.avg), [80, 80.5, 81.5]);
  eq(R.weekAverages({ '2026-12-14': 80, '2026-12-16': 81, '2026-12-22': 82 }).map(x => [x.m, x.avg]), [['2026-12-14', 80.5], ['2026-12-21', 82]]);
});
test('target band: none without a rate, otherwise lo/hi lines from the 7-day average', () => {
  const s = R.weightSeries({ '2026-12-01': 80, '2026-12-31': 80.5 });
  eq(R.targetBand(s, null, '2026-12-01', '2027-01-30'), null); eq(R.targetBand([], [0.5, 1], '2026-12-01', '2027-01-30'), null);
  const b = R.targetBand(s, [1, 0.5], '2026-12-01', '2027-01-30');
  eq([b.lo[0].v, +b.lo[1].v.toFixed(2), +b.hi[1].v.toFixed(2)], [80, 80.99, 81.97]); // 60 days ≈ 1.97 months
});
test('rate per month from the averages; needs two points', () => {
  eq(R.ratePerMonth(R.weightSeries({ '2026-12-01': 80 }), 28), null);
  const r = R.ratePerMonth(R.weightSeries({ '2026-12-01': 80, '2026-12-31': 81 }), 60);
  ok(r > 0.9 && r < 1.1, String(r));
  eq(R.ratePerMonth(R.weightSeries({ '2026-12-01': 80, '2026-12-04': 79 }), 28), null, '3 days apart: no monthly rate (50 agents #17)');
});
test('weight this week', () => { ok(R.hasWeightThisWeek({ '2026-12-16': 80 }, '2026-12-20')); ok(!R.hasWeightThisWeek({ '2026-12-16': 80 }, '2026-12-21')); ok(!R.hasWeightThisWeek({ '2026-12-16': null }, '2026-12-20')); });
console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
