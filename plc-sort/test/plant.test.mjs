import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P } from '../params.js';
import { ADDR as A } from '../io.js';
import { createPlant, stepPlant, sense, emptyChute, enqueue } from '../plant.js';

const run = (plant, Q, ms) => { for (let t = 0; t < ms; t += 10) stepPlant(plant, Q, 10); };
const clean = { S1: null, S2: null, S3: null, d1Blocked: false, d2Blocked: false };
const onBelt = (plant, kind, x) => {
  const part = plant.parts.find((p) => p.kind === kind && p.where === 'magazine');
  part.where = 'belt'; part.x = x; part.y = 0;
  return part;
};
const BELT = { [A.BELT]: true };

test('belt off: nothing moves', () => {
  const pl = createPlant({ sequence: ['metal'] });
  const part = onBelt(pl, 'metal', 100);
  run(pl, {}, 1000);
  assert.equal(part.x, 100);
  assert.equal(pl.beltPos, 0);
});

test('belt on for 1 s moves a part 100 mm', () => {
  const pl = createPlant({ sequence: ['metal'] });
  const part = onBelt(pl, 'metal', 100);
  run(pl, BELT, 1000);
  assert.ok(Math.abs(part.x - 200) < 0.01);
  assert.ok(Math.abs(pl.beltPos - 100) < 0.01);
  assert.ok(Math.abs(pl.t - 1000) < 1e-9);
});

test('encoder gives 5 rising edges per 100 mm', () => {
  const pl = createPlant({ sequence: [] });
  let prev = sense(pl, clean, {})[A.ENCODER], rises = 0;
  for (let i = 0; i < 100; i++) {
    stepPlant(pl, BELT, 10);
    const v = sense(pl, clean, {})[A.ENCODER];
    if (v && !prev) rises++;
    prev = v;
  }
  assert.equal(rises, 5);
});

test('cylinder reaches the extended reed after 0.2 s, not before', () => {
  const pl = createPlant({ sequence: [] });
  assert.equal(sense(pl, clean, {})[A.D1_RET], true);
  run(pl, { [A.D1_EXTEND]: true }, 150);
  assert.equal(sense(pl, clean, {})[A.D1_EXT], false);
  assert.equal(sense(pl, clean, {})[A.D1_RET], false);
  run(pl, { [A.D1_EXTEND]: true }, 60);
  assert.equal(sense(pl, clean, {})[A.D1_EXT], true);
});

test('diverter holds with both solenoids off, retracts with retract on', () => {
  const pl = createPlant({ sequence: [] });
  run(pl, { [A.D2_EXTEND]: true }, 100);
  const mid = pl.cyl.d2.pos;
  assert.ok(mid > 0.4 && mid < 0.6);
  run(pl, {}, 500);
  assert.equal(pl.cyl.d2.pos, mid);
  run(pl, { [A.D2_RETRACT]: true }, 300);
  assert.equal(pl.cyl.d2.pos, 0);
  run(pl, { [A.D2_EXTEND]: true, [A.D2_RETRACT]: true }, 300);
  assert.equal(pl.cyl.d2.pos, 0);
});

test('ejector spring-returns and places the next part once per full stroke', () => {
  const pl = createPlant({ sequence: ['red', 'black'] });
  run(pl, { [A.EJECTOR]: true }, 300);
  assert.equal(pl.cyl.ejector.pos, 1);
  const first = pl.parts[0];
  assert.equal(first.where, 'belt');
  assert.equal(first.x, P.part.d / 2);
  assert.equal(pl.parts[1].where, 'magazine');
  run(pl, { [A.EJECTOR]: true }, 500); // held extended: still only one part
  assert.equal(pl.parts[1].where, 'magazine');
  run(pl, {}, 300);
  assert.equal(pl.cyl.ejector.pos, 0);
});

test('magazine not-empty reads the whole queue, even beyond 8 parts', () => {
  const pl = createPlant({ sequence: Array(10).fill('black') });
  assert.equal(sense(pl, clean, {})[A.MAG_NOT_EMPTY], true);
  for (let i = 0; i < 10; i++) {
    run(pl, { [A.EJECTOR]: true }, 300);
    run(pl, {}, 300);
  }
  assert.equal(sense(pl, clean, {})[A.MAG_NOT_EMPTY], false);
  assert.equal(pl.parts.filter((p) => p.where === 'belt').length, 10);
});

for (const [kind, s2, s3] of [['metal', true, false], ['red', false, true], ['black', false, false]]) {
  test(`${kind} part under the ident zone: S1 true, S2 ${s2}, S3 ${s3}`, () => {
    const pl = createPlant({ sequence: [kind] });
    onBelt(pl, kind, P.identX);
    const i = sense(pl, clean, {});
    assert.equal(i[A.S1_PRESENT], true);
    assert.equal(i[A.S2_METAL], s2);
    assert.equal(i[A.S3_RED], s3);
  });
}

test('sensor windows follow part extent', () => {
  const pl = createPlant({ sequence: ['metal'] });
  const part = onBelt(pl, 'metal', P.identX - 29);
  assert.equal(sense(pl, clean, {})[A.S1_PRESENT], true); // edge at identX-9
  part.x = P.identX - 31;
  assert.equal(sense(pl, clean, {})[A.S1_PRESENT], false);
  part.x = P.identX + 31;
  assert.equal(sense(pl, clean, {})[A.S1_PRESENT], false);
});

test('exit sensor sees a part near the end; faults then forces apply in order', () => {
  const pl = createPlant({ sequence: ['black'] });
  onBelt(pl, 'black', P.exitX - 15);
  assert.equal(sense(pl, clean, {})[A.EXIT], true);
  assert.equal(sense(pl, { ...clean, S1: 'stuck1' }, {})[A.S1_PRESENT], true);
  assert.equal(sense(pl, { ...clean, S1: 'stuck1' }, { [A.S1_PRESENT]: false })[A.S1_PRESENT], false);
  assert.equal(sense(pl, { ...clean, S2: 'stuck0' }, {})[A.S2_METAL], false);
});

test('stuck1 on S1 gives S1 with no part', () => {
  const pl = createPlant({ sequence: [] });
  assert.equal(sense(pl, clean, {})[A.S1_PRESENT], false);
  assert.equal(sense(pl, { ...clean, S1: 'stuck1' }, {})[A.S1_PRESENT], true);
});

test('buttons: STOP and E-STOP are NC', () => {
  const pl = createPlant({ sequence: [] });
  let i = sense(pl, clean, {});
  assert.deepEqual([i[A.START], i[A.STOP], i[A.ESTOP], i[A.RESET]], [false, true, true, false]);
  Object.assign(pl.buttons, { start: true, stop: true, estop: true, reset: true });
  i = sense(pl, clean, {});
  assert.deepEqual([i[A.START], i[A.STOP], i[A.ESTOP], i[A.RESET]], [true, false, false, true]);
});

test('sense returns every input address as a boolean', () => {
  const i = sense(createPlant({ sequence: [] }), clean, null);
  assert.equal(Object.keys(i).length, 16);
  for (const v of Object.values(i)) assert.equal(typeof v, 'boolean');
});

test('extended paddle at div1 pushes an overlapping part into chute 1', () => {
  const pl = createPlant({ sequence: ['metal'] });
  const part = onBelt(pl, 'metal', P.div1X);
  run(pl, { [A.D1_EXTEND]: true }, 200);
  assert.equal(part.where, 'falling');
  assert.ok(part.y > 0);
  run(pl, {}, P.fallMs + 20);
  assert.equal(part.where, 'chute1');
  assert.deepEqual(pl.chutes, [1, 0, 0]);
});

test('paddle at div2 sends to chute 2; part far from paddle is left alone', () => {
  const pl = createPlant({ sequence: ['red', 'black'] });
  const a = onBelt(pl, 'red', P.div2X);
  const b = onBelt(pl, 'black', P.div2X - 120);
  run(pl, { [A.D2_EXTEND]: true }, 200);
  run(pl, {}, P.fallMs + 20);
  assert.equal(a.where, 'chute2');
  assert.equal(b.where, 'belt');
  assert.deepEqual(pl.chutes, [0, 1, 0]);
});

test('part passing exitX drops into chute 3', () => {
  const pl = createPlant({ sequence: ['black'] });
  const part = onBelt(pl, 'black', P.exitX - 10);
  run(pl, BELT, 200);
  assert.equal(part.where, 'chute3');
  assert.deepEqual(pl.chutes, [0, 0, 1]);
});

test('blocked diverter never exceeds 0.3 and never pushes', () => {
  const pl = createPlant({ sequence: ['metal'] });
  const part = onBelt(pl, 'metal', P.div1X);
  sense(pl, { ...clean, d1Blocked: true }, {});
  run(pl, { [A.D1_EXTEND]: true }, 1000);
  assert.ok(pl.cyl.d1.pos <= 0.3 + 1e-9);
  assert.equal(part.where, 'belt');
  assert.equal(sense(pl, { ...clean, d1Blocked: true }, {})[A.D1_EXT], false);
});

test('emptyChute clears the count and the parts of that chute', () => {
  const pl = createPlant({ sequence: ['black', 'black'] });
  onBelt(pl, 'black', P.exitX - 5);
  run(pl, BELT, 100);
  assert.deepEqual(pl.chutes, [0, 0, 1]);
  emptyChute(pl, 2);
  assert.deepEqual(pl.chutes, [0, 0, 0]);
  assert.equal(pl.parts.filter((p) => p.where === 'chute3').length, 0);
});

test('deterministic: same inputs give same state', () => {
  const mk = () => {
    const pl = createPlant({ sequence: ['metal', 'red', 'black'] });
    run(pl, { [A.EJECTOR]: true, [A.BELT]: true }, 700);
    return JSON.stringify(pl);
  };
  assert.equal(mk(), mk());
});

test('sense clears the diverter blocked flag when faults are null or false', () => {
  const pl = createPlant({ sequence: [] });
  sense(pl, { d1Blocked: true, d2Blocked: true }, {});
  assert.equal(pl.cyl.d1.blocked, true);
  assert.equal(pl.cyl.d2.blocked, true);
  sense(pl, null, {});
  assert.equal(pl.cyl.d1.blocked, false);
  assert.equal(pl.cyl.d2.blocked, false);
  sense(pl, { d1Blocked: true }, {});
  sense(pl, { d1Blocked: false }, {});
  assert.equal(pl.cyl.d1.blocked, false);
});

test('emptyChute mutates plant.parts in place', () => {
  const pl = createPlant({ sequence: ['metal', 'red'] });
  const ref = pl.parts;
  pl.parts[0].where = 'chute1';
  pl.chutes[0] = 1;
  emptyChute(pl, 0);
  assert.equal(pl.parts, ref);
  assert.equal(ref.length, 1);
  assert.equal(pl.chutes[0], 0);
});

test('enqueue appends a magazine part with a fresh id', () => {
  const pl = createPlant({ sequence: ['metal'] });
  const part = enqueue(pl, 'black');
  assert.equal(pl.parts.length, 2);
  assert.equal(part.kind, 'black');
  assert.equal(part.where, 'magazine');
  assert.notEqual(part.id, pl.parts[0].id);
  emptyChute(pl, 0);
  assert.equal(enqueue(pl, 'red').id !== part.id, true);
});
