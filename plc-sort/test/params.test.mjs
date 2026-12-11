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
