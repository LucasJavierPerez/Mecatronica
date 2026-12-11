import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutCallouts, CALLOUT_ITEMS } from '../callouts.js';
import { CALLOUT } from '../params.js';

const R = CALLOUT.region;
const mid = [(R.x0 + R.x1) / 2, (R.y0 + R.y1) / 2];
const items = (pts) => pts.map(([x, y], i) => ({ key: `k${i}`, text: `Etiqueta ${i}`, x, y }));
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('every label sits inside the free region, clear of the others and of every anchor', () => {
  const pts = [[mid[0], mid[1]], [mid[0] + 30, mid[1] + 10], [mid[0] - 60, mid[1] - 40], [mid[0] + 150, mid[1] - 90], [mid[0] - 200, mid[1] + 80], [mid[0], mid[1] - 120]];
  const out = layoutCallouts(items(pts));
  assert.ok(out.length >= 4, `only ${out.length} labels found room`);
  out.forEach((a, i) => {
    assert.ok(a.rect.x >= R.x0 && a.rect.y >= R.y0 && a.rect.x + a.rect.w <= R.x1 && a.rect.y + a.rect.h <= R.y1, a.key);
    out.slice(i + 1).forEach((b) => assert.ok(!overlap(a.rect, b.rect), `${a.key} overlaps ${b.key}`));
    for (const [x, y] of pts) assert.ok(!(x > a.rect.x && x < a.rect.x + a.rect.w && y > a.rect.y && y < a.rect.y + a.rect.h), `${a.key} covers an anchor`);
  });
});

test('a part outside the free area (behind the console) gets no label; a part behind the camera neither', () => {
  const out = layoutCallouts([{ key: 'a', text: 'Fuera', x: R.x0 - 40, y: mid[1] }, { key: 'b', text: 'Atrás', x: null, y: null }, { key: 'c', text: 'Dentro', x: mid[0], y: mid[1] }]);
  assert.deepEqual(out.map((o) => o.key), ['c']);
});

test('the leader runs from the label edge to the anchor and the layout is deterministic', () => {
  const a = layoutCallouts(items([[mid[0], mid[1]], [mid[0] + 90, mid[1] + 30]]));
  const b = layoutCallouts(items([[mid[0], mid[1]], [mid[0] + 90, mid[1] + 30]]));
  assert.deepEqual(a, b);
  for (const l of a) {
    assert.deepEqual(l.from, l.key === 'k0' ? [mid[0], mid[1]] : [mid[0] + 90, mid[1] + 30]);
    assert.ok(l.to[0] >= l.rect.x && l.to[0] <= l.rect.x + l.rect.w && l.to[1] >= l.rect.y && l.to[1] <= l.rect.y + l.rect.h);
  }
});

test('the callout list names the spec parts in Spanish', () => {
  assert.deepEqual(CALLOUT_ITEMS.map(([k]) => k), ['sensorS1', 'sensorS2', 'sensorS3', 'diverter1', 'diverter2', 'encoder', 'chute1', 'chute2', 'chute3']);
});

test('a label is never placed over an obstacle, and the labels still find room around them', () => {
  const obstacles = [
    { x: mid[0] - 120, y: mid[1] - 30, w: 240, h: 60 }, // a long part across the middle
    { x: mid[0] - 20, y: mid[1] - 150, w: 40, h: 90 },
  ];
  const pts = [[mid[0] - 90, mid[1]], [mid[0], mid[1]], [mid[0] + 90, mid[1]], [mid[0], mid[1] - 100]];
  const out = layoutCallouts(items(pts), CALLOUT, obstacles);
  assert.ok(out.length >= 3, `only ${out.length} labels found room`);
  for (const a of out) {
    for (const o of obstacles) {
      const gap = CALLOUT.gap;
      const clear = a.rect.x + a.rect.w + gap <= o.x || o.x + o.w + gap <= a.rect.x || a.rect.y + a.rect.h + gap <= o.y || o.y + o.h + gap <= a.rect.y;
      assert.ok(clear, `${a.key} sits over an obstacle`);
    }
    assert.ok(a.rect.x >= R.x0 && a.rect.y >= R.y0 && a.rect.x + a.rect.w <= R.x1 && a.rect.y + a.rect.h <= R.y1, a.key);
  }
  assert.deepEqual(out, layoutCallouts(items(pts), CALLOUT, obstacles));
});

test('a label with no empty background within reach is dropped rather than placed over a part', () => {
  const wall = [{ x: R.x0, y: R.y0, w: R.x1 - R.x0, h: R.y1 - R.y0 }];
  assert.deepEqual(layoutCallouts(items([[mid[0], mid[1]]]), CALLOUT, wall), []);
});
