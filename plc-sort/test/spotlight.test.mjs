import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SPOTS} from '../spotlight.js';
import {PROGRAM} from '../program.js';
import {createSim, stepScan, apply} from '../sim.js';

const run = (sim, ms, seen) => {
  for (let i = 0; i < ms / 10; i++) {
    stepScan(sim);
    if (seen && sim.spot && seen.at(-1) !== sim.spot.id) seen.push(sim.spot.id);
  }
};
const start = (sim) => {
  apply(sim, {type: 'press', button: 'start'});
  run(sim, 30);
  apply(sim, {type: 'release', button: 'start'});
};

test('every spotlight rung exists in the program', () => {
  for (const id of Object.keys(SPOTS)) assert.ok(PROGRAM.some((r) => r.id === id), id);
});

test('one metal part tells its story: run, feed, identify, divert, count', () => {
  const sim = createSim({sequence: ['metal']});
  assert.equal(sim.spot, null);
  start(sim);
  assert.equal(sim.spot.id, 'run');
  const seen = [];
  run(sim, 6000, seen);
  assert.deepEqual(seen.filter((id) => id !== 'run'), ['feed_set', 'ident_write', 'd1_set', 'count_c1']);
  assert.equal(sim.spot.trace['count_c1.net'], true, 'keeps the trace of the scan in which it fired');
});

test('a latched fault stays on show until it is cleared', () => {
  const sim = createSim({sequence: ['metal', 'red', 'black']});
  apply(sim, {type: 'fault', key: 'd1Blocked', value: true});
  start(sim);
  run(sim, 12000);
  assert.equal(sim.plc.M['M0.1'], true);
  assert.equal(sim.spot.id, 'fault_set');
});
