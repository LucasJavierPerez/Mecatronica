import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADDR as A } from '../io.js';
import { MEM } from '../program.js';
import { P } from '../params.js';
import { createSim, advance, stepScan, apply, record } from '../sim.js';

const runMs = (sim, ms) => { for (let t = 0; t < ms; t += 10) advance(sim, 10); };
const tap = (sim, button) => {
  apply(sim, { type: 'press', button });
  runMs(sim, 30);
  apply(sim, { type: 'release', button });
  runMs(sim, 30);
};
const kindsIn = (sim, chute) => sim.plant.parts.filter((p) => p.where === `chute${chute}`).map((p) => p.kind);
const started = (sequence, extra = {}) => {
  const sim = createSim({ sequence, seed: 1, ...extra });
  tap(sim, 'start');
  return sim;
};

test('metal, red, black land in chutes 1, 2, 3', () => {
  const sim = started(['metal', 'red', 'black']);
  runMs(sim, 20000);
  assert.deepEqual(sim.plant.chutes, [1, 1, 1]);
  assert.deepEqual(kindsIn(sim, 1), ['metal']);
  assert.deepEqual(kindsIn(sim, 2), ['red']);
  assert.deepEqual(kindsIn(sim, 3), ['black']);
});

test('nine mixed parts sort 3/3/3 with no FAULT', () => {
  const seq = ['metal', 'black', 'red', 'red', 'metal', 'black', 'black', 'red', 'metal'];
  const sim = started(seq);
  for (let t = 0; t < 40000; t += 10) {
    advance(sim, 10);
    assert.ok(!sim.plc.M[MEM.M_FAULT]);
  }
  assert.deepEqual(sim.plant.chutes, [3, 3, 3]);
  assert.ok(kindsIn(sim, 1).every((k) => k === 'metal'));
  assert.ok(kindsIn(sim, 2).every((k) => k === 'red'));
  assert.ok(kindsIn(sim, 3).every((k) => k === 'black'));
});

test('E-stop with parts on the belt, release, RESET, START: still sorted', () => {
  const seq = ['metal', 'red', 'black', 'metal', 'red', 'black'];
  const sim = started(seq);
  runMs(sim, 4000);
  assert.ok(sim.plant.parts.some((p) => p.where === 'belt'));
  apply(sim, { type: 'press', button: 'estop' });
  runMs(sim, 2000);
  const frozen = sim.plant.beltPos;
  assert.equal(sim.plc.M[MEM.M_ESTOP], true);
  apply(sim, { type: 'release', button: 'estop' });
  runMs(sim, 200);
  assert.equal(sim.plc.M[MEM.M_RUN], false);
  assert.equal(sim.plant.beltPos, frozen);
  tap(sim, 'reset');
  tap(sim, 'start');
  runMs(sim, 40000);
  assert.deepEqual(sim.plant.chutes, [2, 2, 2]);
  assert.ok(kindsIn(sim, 1).every((k) => k === 'metal'));
  assert.ok(kindsIn(sim, 2).every((k) => k === 'red'));
  assert.ok(kindsIn(sim, 3).every((k) => k === 'black'));
});

test('chute 1 full at 5 stops the belt; emptyChute + RESET + START finishes the 6th', () => {
  const sim = started(Array(6).fill('metal'));
  runMs(sim, 40000);
  assert.equal(sim.plant.chutes[0], 5);
  assert.equal(sim.Q[A.LAMP_FULL], true);
  assert.equal(sim.Q[A.BELT], false);
  apply(sim, { type: 'emptyChute', i: 0 });
  assert.equal(sim.plant.chutes[0], 0);
  tap(sim, 'reset');
  tap(sim, 'start');
  runMs(sim, 15000);
  assert.equal(sim.plant.chutes[0], 1);
  assert.deepEqual(kindsIn(sim, 1), ['metal']);
});

test('S1 stuck0: nothing identified, so metal and red parts all end in chute 3', () => {
  const sim = createSim({ sequence: ['metal', 'red', 'black'], seed: 1 });
  apply(sim, { type: 'fault', key: 'S1', value: 'stuck0' });
  tap(sim, 'start');
  runMs(sim, 25000);
  assert.ok(sim.plant.chutes[2] >= 1);
  assert.deepEqual(sim.plant.chutes, [0, 0, 3]);
  assert.deepEqual(kindsIn(sim, 3).sort(), ['black', 'metal', 'red']);
});

test('d1Blocked: FAULT within 1.1 s of the extend command, RESET semantics, forces persist', () => {
  const sim = started(['metal', 'metal']);
  apply(sim, { type: 'fault', key: 'd1Blocked', value: true });
  apply(sim, { type: 'force', addr: A.S3_RED, value: false });
  let extendAt = null, faultAt = null;
  for (let i = 0; i < 3000 && faultAt === null; i++) {
    stepScan(sim);
    if (extendAt === null && sim.Q[A.D1_EXTEND]) extendAt = sim.t;
    if (sim.plc.M[MEM.M_FAULT]) faultAt = sim.t;
  }
  assert.ok(extendAt !== null && faultAt !== null);
  assert.ok(faultAt - extendAt <= 1100, `fault after ${faultAt - extendAt} ms`);
  assert.equal(sim.Q[A.BELT], false);
  tap(sim, 'reset');
  assert.equal(sim.plc.M[MEM.M_FAULT], true, 'fault still on: RESET must not clear it');
  apply(sim, { type: 'fault', key: 'd1Blocked', value: false });
  runMs(sim, 500); // cylinder frees, reaches the extended reed, watchdog drops
  tap(sim, 'reset');
  assert.ok(!sim.plc.M[MEM.M_FAULT]);
  assert.equal(sim.forces[A.S3_RED], false);
  apply(sim, { type: 'force', addr: A.S3_RED, value: null });
  assert.deepEqual(sim.forces, {});
});

test('advance(500) equals 50 x advance(10)', () => {
  const mk = () => started(['metal', 'red', 'black']);
  const a = mk(), b = mk();
  for (let i = 0; i < 20; i++) {
    advance(a, 500);
    for (let k = 0; k < 50; k++) advance(b, 10);
  }
  assert.deepEqual(a, b);
});

test('advance caps at 100 scans per call and carries the rest', () => {
  const sim = createSim({ sequence: [] });
  advance(sim, 5000);
  assert.equal(sim.scans, 100);
  advance(sim, 0);
  assert.equal(sim.scans, 200);
  advance(sim, 7);
  assert.equal(sim.scans, 300);
  assert.equal(sim.acc, 2007);
});

test('stepScan advances t by exactly 10 ms whatever the previous speed', () => {
  const sim = started(['metal']);
  advance(sim, 37);
  advance(sim, 480);
  const t0 = sim.t;
  stepScan(sim);
  assert.equal(sim.t, t0 + 10);
});

test('nextPart replaces the next queued kind, or enqueues when empty', () => {
  const sim = createSim({ sequence: ['metal', 'red'] });
  apply(sim, { type: 'nextPart', kind: 'black' });
  assert.deepEqual(sim.plant.parts.map((p) => p.kind), ['black', 'red']);
  const empty = createSim({ sequence: [] });
  apply(empty, { type: 'nextPart', kind: 'red' });
  assert.deepEqual(empty.plant.parts.map((p) => p.kind), ['red']);
  const r1 = createSim({ sequence: [], seed: 7 }), r2 = createSim({ sequence: [], seed: 7 });
  apply(r1, { type: 'nextPart', kind: 'random' });
  apply(r2, { type: 'nextPart', kind: 'random' });
  assert.equal(r1.plant.parts[0].kind, r2.plant.parts[0].kind);
});

test('refill random keeps the magazine topped up', () => {
  const sim = createSim({ sequence: [], seed: 3, refill: 'random' });
  tap(sim, 'start');
  runMs(sim, 20000);
  assert.ok(sim.plant.parts.filter((p) => p.where === 'magazine').length >= 8);
  assert.ok(sim.plant.chutes.reduce((a, b) => a + b, 0) >= 3);
});

test('record is deterministic and JSON-safe; events apply before the scan at their time', () => {
  const script = [
    { t: 100, event: { type: 'press', button: 'start' } },
    { t: 200, event: { type: 'release', button: 'start' } },
    { t: 4000, event: { type: 'fault', key: 'S2', value: 'stuck1' } },
  ];
  const opts = { sequence: ['metal', 'red', 'black'], seed: 5 };
  const a = record(opts, script, 6, 30);
  const b = record(opts, script, 6, 30);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a.length, 6 * 30 + 1);
  assert.deepEqual(Object.keys(a[0]).sort(),
    ['C', 'DB', 'I', 'M', 'Q', 'T', 'beltPos', 'buttons', 'chutes', 'cyl', 'faults', 'forces', 'parts', 'scanPhase', 'spot', 't', 'trace'].sort());
  assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
  const fAt = (ms) => a.find((f) => f.t >= ms);
  assert.equal(fAt(60).I[A.START], false);
  assert.equal(fAt(130).I[A.START], true);
  assert.equal(fAt(1000).Q[A.BELT], true);
});

test('frames carry part fallT so a replayed fall animates, plus buttons and faults', () => {
  const script = [
    { t: 100, event: { type: 'press', button: 'start' } },
    { t: 200, event: { type: 'release', button: 'start' } },
    { t: 500, event: { type: 'fault', key: 'd2Blocked', value: true } },
  ];
  const frames = record({ sequence: ['metal', 'red'], seed: 1 }, script, 12, 30);
  const falling = frames.filter((f) => f.parts.some((p) => p.where === 'falling'));
  assert.ok(falling.length > 3, 'some frames show a part mid-fall');
  const fallTs = falling.map((f) => f.parts.find((p) => p.where === 'falling').fallT);
  assert.ok(fallTs.every((v) => Number.isFinite(v) && v >= 0));
  assert.ok(Math.max(...fallTs) > Math.min(...fallTs), 'fallT advances during the fall');
  assert.ok(frames.every((f) => f.parts.every((p) => typeof p.fallT === 'number')));
  assert.equal(frames[3].buttons.start, true);
  assert.equal(frames[frames.length - 1].faults.d2Blocked, true);
});

for (const [kind, chute] of [['metal', 1], ['red', 2]]) {
  test(`E-stop at every scan of the ${kind} diverter stroke: after release, RESET, START it still lands in chute ${chute}`, () => {
    // Find the scan where the extend command is set, from a reference run.
    const cmd = kind === 'metal' ? MEM.M_D1_CMD : MEM.M_D2_CMD;
    const ref = started([kind]);
    let setAt = -1;
    for (let n = 0; n < 3000 && setAt < 0; n++) {
      stepScan(ref);
      if (ref.plc.M[cmd]) setAt = n;
    }
    assert.ok(setAt > 0, 'command was set');
    for (let off = 0; off <= 25; off++) {
      const sim = started([kind]);
      for (let n = 0; n < setAt + off; n++) stepScan(sim);
      apply(sim, { type: 'press', button: 'estop' });
      runMs(sim, 500);
      apply(sim, { type: 'release', button: 'estop' });
      runMs(sim, 100);
      tap(sim, 'reset');
      tap(sim, 'start');
      runMs(sim, 15000);
      assert.deepEqual(sim.plant.chutes.map((_, i) => kindsIn(sim, i + 1).length),
        [0, 1, 2].map((i) => (i + 1 === chute ? 1 : 0)), `offset ${off} scans`);
      assert.deepEqual(kindsIn(sim, chute), [kind], `offset ${off} scans`);
      assert.ok(!sim.plc.M[MEM.M_FAULT], `no fault, offset ${off}`);
    }
  });
}

test('d1Blocked: E-stop + RESET with the cause still there keeps the FAULT', () => {
  const sim = started(['metal', 'metal']);
  apply(sim, { type: 'fault', key: 'd1Blocked', value: true });
  for (let i = 0; i < 3000 && !sim.plc.M[MEM.M_FAULT]; i++) stepScan(sim);
  assert.equal(sim.plc.M[MEM.M_FAULT], true);
  apply(sim, { type: 'press', button: 'estop' });
  runMs(sim, 500);
  apply(sim, { type: 'release', button: 'estop' });
  runMs(sim, 100);
  tap(sim, 'reset');
  assert.equal(sim.plc.M[MEM.M_FAULT], true, 'the E-stop trick must not clear a live fault');
  tap(sim, 'start');
  assert.equal(sim.plc.M[MEM.M_RUN], false);
  apply(sim, { type: 'fault', key: 'd1Blocked', value: false });
  runMs(sim, 500);
  tap(sim, 'reset');
  assert.ok(!sim.plc.M[MEM.M_FAULT]);
});

test('identification happens with the part centred on the sensors (cell 0 written at identX)', () => {
  for (const kind of ['metal', 'red', 'black']) {
    const sim = started([kind]);
    let x = null;
    for (let i = 0; i < 3000 && x === null; i++) {
      stepScan(sim);
      if (sim.plc.DB.DB_Seguimiento.present[0]) x = sim.plant.parts[0].x;
    }
    assert.ok(x !== null, kind);
    assert.ok(Math.abs(x - P.identX) <= 2, `${kind}: cell 0 written at x=${x}`);
  }
});

test('every chute counter equals the parts in its chute, through full -> Vaciar -> RESET -> START cycles', () => {
  const inChute = (sim, i) => sim.plant.parts.filter((p) => p.where === `chute${i + 1}`).length;
  const counters = (sim) => ['C1', 'C2', 'C3'].map((c) => sim.plc.C[c].cv);
  for (const [kind, i, c] of [['metal', 0, 'C1'], ['red', 1, 'C2'], ['black', 2, 'C3']]) {
    const sim = started(Array(12).fill(kind));
    for (let cycle = 0; cycle < 2; cycle++) {
      for (let t = 0; t < 60000 && !sim.plc.M[MEM.M_FULL]; t += 10) {
        advance(sim, 10);
        if (!sim.plant.parts.some((p) => p.where === 'belt' || p.where === 'falling')) {
          assert.equal(sim.plc.C[c].cv, inChute(sim, i), `${kind}: counter == chute while at rest`);
        }
      }
      assert.equal(sim.plc.M[MEM.M_FULL], true, `${kind} cycle ${cycle}: full`);
      runMs(sim, 1500); // settle the part still falling in, if any
      assert.equal(inChute(sim, i), P.chuteFull, `${kind}: the 5th part is already in the chute when full is raised`);
      assert.equal(sim.plc.C[c].cv, P.chuteFull);
      assert.equal(sim.Q[A.BELT], false);
      apply(sim, { type: 'emptyChute', i });
      tap(sim, 'reset');
      assert.deepEqual(counters(sim), [0, 0, 0]);
      assert.equal(sim.Q[A.BELT], false, 'RESET alone does not restart');
      tap(sim, 'start');
    }
  }
});
