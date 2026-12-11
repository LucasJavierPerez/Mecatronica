import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlc, scan, read } from '../plc.js';

const run = (rungs, steps, dt = 10) => {
  const plc = createPlc(rungs);
  let last;
  for (const inp of steps) last = scan(plc, inp, dt);
  return { plc, last };
};

test('no/nc series: I0.0 & !I0.1 -> Q0.0', () => {
  const rungs = [{ id: 'r1', comment: '', net: { s: [{ no: 'I0.0' }, { nc: 'I0.1' }] }, out: [{ coil: 'Q0.0' }] }];
  const cases = [[0, 0, false], [1, 0, true], [0, 1, false], [1, 1, false]];
  for (const [a, b, q] of cases) {
    const { last } = run(rungs, [{ 'I0.0': !!a, 'I0.1': !!b }]);
    assert.equal(last.Q['Q0.0'], q, `I0.0=${a} I0.1=${b}`);
  }
});

const holding = () => [{
  id: 'r1', comment: '',
  net: { s: [{ p: [{ no: 'I0.0' }, { no: 'Q0.0' }] }, { no: 'I0.1' }] },
  out: [{ coil: 'Q0.0' }],
}];

test('parallel self-holding: start latches, open stop drops', () => {
  const plc = createPlc(holding());
  assert.equal(scan(plc, { 'I0.0': true, 'I0.1': true }, 10).Q['Q0.0'], true);
  assert.equal(scan(plc, { 'I0.0': false, 'I0.1': true }, 10).Q['Q0.0'], true);
  assert.equal(scan(plc, { 'I0.0': false, 'I0.1': true }, 10).Q['Q0.0'], true);
  assert.equal(scan(plc, { 'I0.0': false, 'I0.1': false }, 10).Q['Q0.0'], false);
  assert.equal(scan(plc, { 'I0.0': false, 'I0.1': true }, 10).Q['Q0.0'], false);
});

test('input image: plc.I equals snapshot and is detached from caller object', () => {
  const rungs = [{ id: 'r1', comment: '', net: { no: 'I0.0' }, out: [{ coil: 'Q0.0' }] }];
  const plc = createPlc(rungs);
  const inputs = { 'I0.0': true, 'I0.1': false };
  scan(plc, inputs, 10);
  assert.deepEqual(plc.I, { 'I0.0': true, 'I0.1': false });
  inputs['I0.0'] = false;
  inputs['I0.7'] = true;
  assert.deepEqual(plc.I, { 'I0.0': true, 'I0.1': false });
  assert.equal(read(plc, 'I0.0'), true);
});

test('rising edge: pos fires once over 5 scans of I0.0=1', () => {
  const rungs = [
    { id: 'r1', comment: '', net: { pos: 'I0.0', mem: 'M9.0' }, out: [{ set: 'M0.0' }, { ctu: 'C1', pv: 99, r: 'I0.3' }] },
    { id: 'r2', comment: '', net: { no: 'M0.0' }, out: [{ reset: 'M0.0' }, { coil: 'Q0.0' }] },
  ];
  const plc = createPlc(rungs);
  const seen = [];
  for (let i = 0; i < 5; i++) seen.push(scan(plc, { 'I0.0': true }, 10).Q['Q0.0']);
  assert.deepEqual(seen, [true, false, false, false, false]);
  assert.equal(plc.C.C1.cv, 1);
  scan(plc, { 'I0.0': false }, 10);
  scan(plc, { 'I0.0': true }, 10);
  assert.equal(plc.C.C1.cv, 2);
});

test('set/reset: order decides who wins', () => {
  const sr = [
    { id: 'a', comment: '', net: { no: 'I0.0' }, out: [{ set: 'M0.0' }] },
    { id: 'b', comment: '', net: { no: 'I0.1' }, out: [{ reset: 'M0.0' }] },
  ];
  const both = { 'I0.0': true, 'I0.1': true };
  assert.equal(read(run(sr, [both]).plc, 'M0.0'), false, 'reset later wins');
  const rs = [sr[1], sr[0]];
  assert.equal(read(run(rs, [both]).plc, 'M0.0'), true, 'set later wins');
  // the bit is retained once the rungs go false
  const { plc } = run(sr, [{ 'I0.0': true }, {}]);
  assert.equal(read(plc, 'M0.0'), true);
});

test('TON: 50 ms preset at 10 ms scans', () => {
  const rungs = [{ id: 'r1', comment: '', net: { no: 'I0.0' }, out: [{ ton: 'T1', pt: 50 }] }];
  const plc = createPlc(rungs);
  const on = { 'I0.0': true };
  for (let i = 1; i <= 4; i++) scan(plc, on, 10);
  assert.equal(read(plc, 'T1'), false, 'false at 40 ms');
  assert.equal(plc.T.T1.et, 40);
  scan(plc, on, 10);
  assert.equal(read(plc, 'T1'), true, 'true at 50 ms');
  scan(plc, on, 10);
  assert.equal(plc.T.T1.et, 50, 'et capped at pt');
  scan(plc, { 'I0.0': false }, 10);
  assert.equal(read(plc, 'T1'), false);
  assert.equal(plc.T.T1.et, 0);
});

test('CTU: 5 rising edges set C1, reset input clears', () => {
  const rungs = [{ id: 'r1', comment: '', net: { no: 'I0.0' }, out: [{ ctu: 'C1', pv: 5, r: 'I0.3' }] }];
  const plc = createPlc(rungs);
  for (let i = 0; i < 4; i++) { scan(plc, { 'I0.0': true }, 10); scan(plc, { 'I0.0': false }, 10); }
  assert.equal(read(plc, 'C1'), false);
  scan(plc, { 'I0.0': true }, 10);
  assert.equal(plc.C.C1.cv, 5);
  assert.equal(read(plc, 'C1'), true);
  scan(plc, { 'I0.0': true }, 10); // held: no extra count
  assert.equal(plc.C.C1.cv, 5);
  scan(plc, { 'I0.0': false, 'I0.3': true }, 10);
  assert.equal(plc.C.C1.cv, 0);
  assert.equal(read(plc, 'C1'), false);
  scan(plc, { 'I0.0': true, 'I0.3': true }, 10); // reset dominates
  assert.equal(plc.C.C1.cv, 0);
});

test('shift + write: register moves one cell per call and empties after 16', () => {
  const rungs = [
    { id: 'w', comment: '', net: { no: 'I0.4' },
      out: [{ write: { db: 'DB_Seguimiento', index: 0, fields: { present: true, metal: 'I0.5', red: 'I0.6' } } }] },
    { id: 's', comment: '', net: { no: 'I0.7' }, out: [{ call: 'shift', db: 'DB_Seguimiento', len: 16 }] },
  ];
  const plc = createPlc(rungs);
  scan(plc, { 'I0.4': true, 'I0.5': true, 'I0.6': false, 'I0.7': true }, 10);
  // write then shift in the same scan: cell 0 -> cell 1
  const db = plc.DB.DB_Seguimiento;
  assert.equal(db.present.length, 16);
  assert.deepEqual([db.present[0], db.metal[0], db.red[0]], [false, false, false]);
  assert.deepEqual([db.present[1], db.metal[1], db.red[1]], [true, true, false]);
  for (let i = 0; i < 15; i++) scan(plc, { 'I0.7': true }, 10);
  assert.ok(db.present.every((v) => v === false));
  assert.ok(db.metal.every((v) => v === false));
});

test('DB register addresses are readable by read() and contacts', () => {
  const rungs = [
    { id: 'w', comment: '', net: { no: 'I0.4' },
      out: [{ write: { db: 'DB_Seguimiento', index: 3, fields: { present: true, metal: 'I0.5' } } }] },
    { id: 'a', comment: '', net: { no: 'DB_Seguimiento.present[3]' }, out: [{ coil: 'Q0.0' }] },
    { id: 'b', comment: '', net: { nc: 'DB_Seguimiento.metal[3]' }, out: [{ coil: 'Q0.1' }] },
  ];
  const plc = createPlc(rungs);
  const res = scan(plc, { 'I0.4': true, 'I0.5': false }, 10);
  assert.equal(read(plc, 'DB_Seguimiento.present[3]'), true);
  assert.equal(read(plc, 'DB_Seguimiento.present[4]'), false);
  assert.equal(read(plc, 'DB_Seguimiento.red[99]'), false);
  assert.equal(res.Q['Q0.0'], true);
  assert.equal(res.Q['Q0.1'], true);
});

test('trace: self-holding rung, START pressed, first scan', () => {
  const plc = createPlc(holding());
  const { trace } = scan(plc, { 'I0.0': true, 'I0.1': true }, 10);
  const keys = Object.keys(trace.r1);
  assert.ok(keys.length >= 5);
  const t = trace.r1;
  assert.equal(t['r1.n0.n0'], true, 'START contact');
  assert.equal(t['r1.n0.n1'], false, 'Q0.0 branch');
  assert.equal(t['r1.n0'], true, 'parallel');
  assert.equal(t['r1.n1'], true, 'STOP contact');
  assert.equal(t['r1.o0'], true, 'coil');
  assert.equal(plc.program[0].net.s[0].p[0].key, 'r1.n0.n0');
});

test('cloned plc does not count a spurious edge with the enable held high', () => {
  const rungs = [{ id: 'c', comment: '', net: { no: 'I0.0' }, out: [{ ctu: 'C1', pv: 5, r: 'I0.3' }] }];
  const plc = createPlc(rungs);
  scan(plc, { 'I0.0': true }, 10);
  assert.equal(plc.C.C1.cv, 1);
  const copy = structuredClone(plc);
  scan(copy, { 'I0.0': true }, 10);
  assert.equal(copy.C.C1.cv, 1);
});

test('falling edge: neg fires once when I0.0 drops, memory follows the operand', () => {
  const rungs = [
    { id: 'r1', comment: '', net: { neg: 'I0.0', mem: 'M9.0' }, out: [{ ctu: 'C1', pv: 99, r: 'I0.3' }, { coil: 'Q0.0' }] },
  ];
  const plc = createPlc(rungs);
  const seen = [];
  for (const v of [false, true, true, false, false, true, false]) seen.push(scan(plc, { 'I0.0': v }, 10).Q['Q0.0']);
  assert.deepEqual(seen, [false, false, false, true, false, false, true]);
  assert.equal(plc.C.C1.cv, 2);
});
