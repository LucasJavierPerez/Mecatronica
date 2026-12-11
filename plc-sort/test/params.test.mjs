import { test } from 'node:test';
import assert from 'node:assert/strict';
import { P, D } from '../params.js';
import { INPUTS, OUTPUTS, ADDR } from '../io.js';

test('derived values', () => {
  assert.ok(Math.abs(D.cylForceN - 120.6) <= 0.5);
  assert.equal(D.div1Cell, 7);
  assert.equal(D.div2Cell, 11);
  assert.equal(D.exitCell, 14);
  assert.equal(D.encoderPeriodMs, 200);
  assert.equal(D.cellOf(P.identX), 0);
});

test('P is deeply frozen', () => {
  assert.ok(Object.isFrozen(P));
  assert.ok(Object.isFrozen(P.part) && Object.isFrozen(P.belt) && Object.isFrozen(P.cyl));
});

test('I/O table is well formed', () => {
  assert.equal(INPUTS.length, 16);
  assert.equal(OUTPUTS.length, 9);
  const all = [...INPUTS, ...OUTPUTS];
  for (const { addr, sym, desc } of all) {
    assert.match(addr, /^[IQ]\d\.\d$/);
    assert.ok(sym && desc);
  }
  assert.equal(new Set(all.map((x) => x.addr)).size, all.length);
  assert.equal(new Set(all.map((x) => x.sym)).size, all.length);
  assert.ok(INPUTS.every((x) => x.addr[0] === 'I'));
  assert.ok(OUTPUTS.every((x) => x.addr[0] === 'Q'));
  assert.equal(ADDR.START, 'I0.0');
  assert.equal(ADDR.ENCODER, 'I1.7');
  assert.equal(ADDR.BELT, 'Q0.0');
  assert.equal(ADDR.LAMP_FULL, 'Q1.0');
});

test('plant geometry numbers live in P', () => {
  assert.ok(P.paddleWidth > 0 && P.beltWidth > 0 && P.fallMs > 0);
});

test('station geometry G is frozen and consistent with P', async () => {
  const { G } = await import('../params.js');
  assert.ok(Object.isFrozen(G) && Object.isFrozen(G.cyl) && Object.isFrozen(G.chute) && Object.isFrozen(G.panel));
  // 8 encoder slots per drum turn: one slot per encoder pitch of belt travel
  assert.ok(Math.abs(2 * Math.PI * G.rollerR - G.encoderSlots * P.encoderPitch) < 1e-9);
  // the retracted paddle face touches a part (belt axis, edge at -part.d/2) exactly at half stroke
  assert.ok(Math.abs(G.face0 + P.cyl.stroke * 0.5 - -P.part.d / 2) < 1e-9);
  // the ejector pusher reaches the part centre of the belt axis at full stroke
  assert.equal(G.magazine.z + P.cyl.stroke, 0);
  // the cylinder interior holds the piston travel
  assert.ok(G.cyl.len - 2 * G.cyl.cap > G.cyl.pistonLead + P.cyl.stroke + G.cyl.pistonT);
});

test('station mechanism dimensions in G are frozen and consistent', async () => {
  const { G } = await import('../params.js');
  for (const k of ['feet', 'motor', 'encoder', 'magPlate', 'gantry', 'exitSensor', 'tube', 'panel']) assert.ok(Object.isFrozen(G[k]), k);
  assert.ok(Object.isFrozen(G.tube.lifts) && Object.isFrozen(G.panel.btn.lampX));
  // sensors read parts over the belt: their face is above the part top, and the crossbar is above the face
  assert.ok(G.gantry.faceY > P.part.h);
  assert.ok(G.gantry.top - G.profile > G.gantry.faceY);
  // tubes arch above the cylinder barrels and the reed switches
  assert.ok(Math.min(...G.tube.lifts) > G.paddle.lift + G.paddle.h + G.cyl.capR);
  assert.equal(G.tube.lifts.length, 5);
  // the magazine plate holds the part footprint
  assert.ok(G.magPlate.w >= P.part.d && G.magPlate.d >= P.part.d);
});
