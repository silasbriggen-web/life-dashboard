/* Watch ↔ plan matching tests. Run: node tests/watch.test.mjs */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const W = require('../js/watch.js'), P = require('../js/plan.js');
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e && e.message)); } }
function eq(a, b) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error('expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a)); }
const D = '2027-01-05';
const act = (id, type, hm, min) => ({ id, type, start: D + ' ' + hm + ':00', min });
const keys = r => Object.keys(r.ticks).sort();

test('sport of an activity', () => {
  eq(['strength_training', 'virtual_ride', 'indoor_cycling', 'road_biking', 'running', 'treadmill_running', 'resort_skiing_snowboarding', 'cross_country_skiing', 'walking', 'yoga', 'tennis'].map(W.sportOfActivity),
    ['strength', 'ride', 'ride', 'ride', 'run', 'run', 'ski', 'ski', null, null, 'other']);
});
test('sport of a planned session', () => {
  const sf = P.sport;
  eq([{ k: 's', id: 'OA' }, { k: 'r', id: 'REST' }, { k: 'c', id: 'RUN_E', t: 'Easy run' }, { k: 'c', id: 'ZW2', t: 'Zwift endurance' }, { k: 'c', id: 'X', t: 'Long ride, run or ski' }, { k: 'c', id: 'SKI', t: 'Ski tour' }, { k: 'c', id: 'FB', t: 'Football' }].map(p => W.sportOfSlot(p, sf)),
    ['strength', null, 'run', 'ride', 'any', 'ski', 'any']);
});
test('period from the start time', () => { eq([W.periodOf(D + ' 07:15:00'), W.periodOf(D + 'T12:59'), W.periodOf(D + ' 13:00:00'), W.periodOf(null)], ['am', 'am', 'pm', null]); });
test('a run ticks the run session of the day', () => {
  const r = W.matchWatch({ slots: [{ key: 'main', sport: 'run', at: '07:00' }], acts: [act(1, 'running', '07:10', 40)] });
  eq(keys(r), ['main']); eq(r.ticks.main.id, '1'); eq(r.shown, []);
});
test('morning ride + evening run: each ticks its own slot, whatever the order', () => {
  const slots = [{ key: 'main', sport: 'ride', at: '06:00' }, { key: 'pm', sport: 'run', at: '18:00' }];
  const r = W.matchWatch({ slots, acts: [act(2, 'running', '18:20', 40), act(1, 'cycling', '06:30', 60)] });
  eq([r.ticks.main.id, r.ticks.pm.id], ['1', '2']);
});
test('two activities of the same sport on one day: start time decides morning vs evening', () => {
  const slots = [{ key: 'main', sport: 'run', at: '06:00' }, { key: 'pm', sport: 'run', at: '18:00' }];
  const r = W.matchWatch({ slots, acts: [act('b', 'running', '18:05', 30), act('a', 'running', '06:45', 30)] });
  eq([r.ticks.main.id, r.ticks.pm.id], ['a', 'b']);
  const evening = W.matchWatch({ slots, acts: [act('b', 'running', '18:05', 30)] });
  eq(keys(evening), ['pm']);
});
test('two activities, one session: the second is only shown, nothing else ticks', () => {
  const r = W.matchWatch({ slots: [{ key: 'main', sport: 'run', at: '07:00' }, { key: 'x0', sport: 'strength', at: '12:00' }], acts: [act(1, 'running', '07:00', 30), act(2, 'running', '17:00', 20)] });
  eq(keys(r), ['main']); eq(r.shown.map(a => a.id), [2]);
});
test('an activity without a plan session is only shown (no slot, nothing moved)', () => {
  const r = W.matchWatch({ slots: [], acts: [act(1, 'cycling', '10:00', 90)] });
  eq(r.ticks, {}); eq(r.shown.length, 1);
  const rest = W.matchWatch({ slots: [{ key: 'main', sport: null }], acts: [act(1, 'running', '10:00', 30)] });
  eq(rest.ticks, {}); eq(rest.shown.length, 1);
});
test('the wrong sport does not tick (a ride does not tick a run)', () => {
  const r = W.matchWatch({ slots: [{ key: 'main', sport: 'run', at: '07:00' }], acts: [act(1, 'cycling', '07:00', 60)] });
  eq(r.ticks, {}); eq(r.shown.length, 1);
});
test('a choice session ("ride, run or ski") accepts any endurance sport, but exact sport wins', () => {
  const any = W.matchWatch({ slots: [{ key: 'main', sport: 'any', at: '09:00' }], acts: [act(1, 'cross_country_skiing', '09:30', 90)] });
  eq(keys(any), ['main']);
  const both = W.matchWatch({ slots: [{ key: 'main', sport: 'any', at: '09:00' }, { key: 'pm', sport: 'run', at: '18:00' }], acts: [act(1, 'running', '09:10', 30)] });
  eq(keys(both), ['pm']);
});
test('watch strength ticks a gym session only without a gym log', () => {
  const slots = [{ key: 'main', sport: 'strength', at: '07:00' }];
  eq(keys(W.matchWatch({ slots, acts: [act(1, 'strength_training', '07:00', 50)], lifted: false })), ['main']);
  const lifted = W.matchWatch({ slots, acts: [act(1, 'strength_training', '07:00', 50)], lifted: true });
  eq(lifted.ticks, {}); eq(lifted.shown.length, 1);
  const own = W.matchWatch({ slots, acts: [act(1, 'strength_training', '07:00', 50), { id: 's9', type: 'strength', own: true }], lifted: true });
  eq(own.ticks.main.id, 's9'); eq(own.ticks.main.own, true);
});
test('an undone activity is skipped and ticks nothing', () => {
  const r = W.matchWatch({ slots: [{ key: 'main', sport: 'run', at: '07:00' }], acts: [act(1, 'running', '07:00', 30)], skip: { 1: true } });
  eq(r.ticks, {}); eq(r.shown, []);
});
test('one mapping for import and auto-tick: WeightTraining is strength, VirtualRide is Zwift', () => {
  for (const t of ['WeightTraining', 'strength_training', 'weight_training']) { eq(W.sportOfActivity(t), 'strength'); eq(W.kindOfActivity(t, 50, D), null); }
  for (const t of ['VirtualRide', 'virtual_ride', 'indoor_cycling']) { eq(W.sportOfActivity(t), 'ride'); eq(W.kindOfActivity(t, 60, D), 'Zwift ride'); }
  eq(W.kindOfActivity('Ride', 60, D), 'Road ride'); eq(W.kindOfActivity('road_biking', 60, D), 'Road ride');
  eq(W.kindOfActivity('running', 30, D), 'Run'); eq(W.kindOfActivity('yoga', 60, D), null);
  eq(W.kindOfActivity('walking', 30, D), null); eq(W.kindOfActivity('hiking', 60, D), 'Walk / hike');
  eq(W.kindOfActivity('rowing', 30, D), 'Other'); eq(W.kindOfActivity('rowing', 10, D), null);
});
/* Audit 1 H3 / report 20 */
test('H3 a 6 min warm-up does not tick the evening run; the real run later does', () => {
  const slots = [{ key: 'main', sport: 'strength', at: '06:00', mins: 50 }, { key: 'pm', sport: 'run', at: '18:00', mins: 45 }];
  eq(keys(W.matchWatch({ slots, acts: [act(1, 'running', '06:02', 6)] })), []);
  const r = W.matchWatch({ slots, acts: [act(1, 'running', '06:02', 6), act(2, 'running', '18:10', 44)] });
  eq(r.ticks.pm.id, '2');
});
test('H3 a 9 min ride to work does not tick the bike intervals', () => {
  eq(keys(W.matchWatch({ slots: [{ key: 'pm', sport: 'ride', at: '18:00', mins: 60 }], acts: [act(1, 'cycling', '07:30', 9)] })), []);
  eq(W.minFor({ mins: 60 }), 24); eq(W.minFor({ mins: 20 }), 15); eq(W.minFor({ easy: true, mins: 60 }), 20);
});
test('H3 two candidates for one slot: the longest wins', () => {
  const r = W.matchWatch({ slots: [{ key: 'main', sport: 'run', at: '07:00', mins: 45 }], acts: [act(1, 'running', '07:00', 18), act(2, 'running', '07:30', 42)] });
  eq(r.ticks.main.id, '2'); eq(r.shown.map(a => a.id), [1]);
});
test('Spec 4: a session on «Easy» is ticked by a ride, run or walk of 20 min or more', () => {
  const sl = [{ key: 'main', sport: 'strength', at: '06:00', mins: 40, easy: true }];
  eq(W.matchWatch({ slots: sl, acts: [act(1, 'cycling', '07:00', 30)] }).ticks.main.id, '1');
  eq(W.matchWatch({ slots: sl, acts: [act(1, 'walking', '12:00', 25)] }).ticks.main.id, '1');
  eq(keys(W.matchWatch({ slots: sl, acts: [act(1, 'walking', '12:00', 15)] })), []);
  eq(keys(W.matchWatch({ slots: [{ key: 'main', sport: 'run', at: '06:00', mins: 45 }], acts: [act(1, 'walking', '12:00', 50)] })), [], 'a walk never ticks a normal run');
});
/* ---- Spec 2: the same workout from two sources counts once ---- */
test('Spec 2.1: Garmin 18:02 60 min + Zwift 18:03 59 min → one ride with watts and heart rate', () => {
  const r = W.dedupe([{ id: 'g1', type: 'cycling', start: D + 'T18:02:00', min: 60, hr: 140 }, { id: 'z1', type: 'virtualride', start: D + 'T18:03:00', min: 59, watts: 210, km: 30 }]);
  eq(r.length, 1); eq([r[0].id, r[0].watts, r[0].hr, r[0].ids], ['z1', 210, 140, ['z1', 'g1']]);
});
test('Spec 2.2: two real rides at 09:00 and 18:00 stay two', () => {
  eq(W.dedupe([act('a', 'cycling', '09:00', 60), act('b', 'cycling', '18:00', 60)]).length, 2);
});
test('Spec 2.3: a run and a ride at the same time stay two', () => {
  eq(W.dedupe([act('a', 'running', '18:00', 40), act('b', 'cycling', '18:00', 40)]).length, 2);
});
test('Spec 2: start close but little overlap (10 min warm-up next to a 60 min ride) stays two', () => {
  eq(W.dedupe([act('a', 'cycling', '18:00', 10), act('b', 'cycling', '18:09', 60)]).length, 2);
});
test('Spec 2.6: the load of a week counts once (deduped list feeds the totals)', () => {
  const r = W.dedupe([{ id: 1, type: 'cycling', start: D + 'T07:00:00', min: 90, load: 80 }, { id: 2, type: 'virtualride', start: D + 'T07:01:00', min: 89, load: 82, watts: 200 }]);
  eq(r.reduce((s, a) => s + a.load, 0), 82);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
