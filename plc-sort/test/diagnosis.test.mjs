import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnose} from '../diagnosis.js';
import {createSim, stepScan, apply} from '../sim.js';

const run = (sim, ms) => {
  for (let i = 0; i < ms / 10; i++) stepScan(sim);
};
const tap = (sim, button) => {
  apply(sim, {type: 'press', button});
  run(sim, 30);
  apply(sim, {type: 'release', button});
  run(sim, 30);
};
const look = (s) => diagnose({I: s.inputs, M: s.plc.M, C: s.plc.C, faults: s.faults, buttons: s.plant.buttons, chutes: s.plant.chutes});
const fault = (sim, key, value) => apply(sim, {type: 'fault', key, value});

test('stopped asks for MARCHA, running asks for nothing', () => {
  const sim = createSim({sequence: ['metal']});
  run(sim, 20);
  assert.deepEqual([look(sim).level, look(sim).next], ['stop', 'start']);
  tap(sim, 'start');
  assert.deepEqual([look(sim).level, look(sim).next], ['run', null]);
});

for (const [n, kind] of [[1, 'metal'], [2, 'red']]) {
  test(`jammed diverter ${n}: following the steps in order brings the line back`, () => {
    const sim = createSim({sequence: [kind, 'black']});
    fault(sim, `d${n}Blocked`, true);
    tap(sim, 'start');
    assert.equal(look(sim).level, 'note');
    run(sim, 12000);
    let d = look(sim);
    assert.deepEqual([d.level, d.jam, d.next], ['alarm', n, 'faults']);
    fault(sim, `d${n}Blocked`, false);
    run(sim, 1000);
    d = look(sim);
    assert.deepEqual([d.level, d.jam, d.next], ['alarm', 0, 'reset']);
    tap(sim, 'reset');
    assert.equal(look(sim).next, 'start');
    tap(sim, 'start');
    assert.equal(look(sim).level, 'run');
  });
}

test('emergency stop: release, RESET, MARCHA', () => {
  const sim = createSim({sequence: ['metal']});
  tap(sim, 'start');
  apply(sim, {type: 'press', button: 'estop'});
  run(sim, 50);
  assert.equal(look(sim).next, 'estop');
  apply(sim, {type: 'release', button: 'estop'});
  run(sim, 50);
  assert.equal(look(sim).next, 'reset');
  tap(sim, 'reset');
  assert.equal(look(sim).next, 'start');
});

test('full chute: names it, then empty, RESET, MARCHA', () => {
  const sim = createSim({sequence: Array(7).fill('black')});
  tap(sim, 'start');
  run(sim, 40000);
  assert.equal(look(sim).title, 'Rampa 3 llena');
  assert.equal(look(sim).next, 'chutes');
  for (const i of [0, 1, 2]) apply(sim, {type: 'emptyChute', i});
  assert.equal(look(sim).next, 'reset');
});

// the note claims where the parts end up: check it against the simulation
for (const [key, value, want] of [
  ['S1', 'stuck0', [0, 0, 3]], ['S2', 'stuck0', [0, 1, 2]], ['S2', 'stuck1', [3, 0, 0]],
  ['S3', 'stuck0', [1, 0, 2]], ['S3', 'stuck1', [1, 2, 0]], ['S1', 'stuck1', [0, 0, 0]],
]) {
  test(`${key} ${value}: the parts go where the note says`, () => {
    const sim = createSim({sequence: ['metal', 'red', 'black']});
    fault(sim, key, value);
    tap(sim, 'start');
    run(sim, 20000);
    assert.deepEqual([...sim.plant.chutes], want);
    assert.equal(look(sim).level, 'note');
  });
}
