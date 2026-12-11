import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BEATS, DURATION, SCRIPT, SIM_OPTS, frameAt, makeCursor, tourAt, tourFrames } from '../film.js';
import { createSim, apply } from '../sim.js';

const beat = (name) => BEATS.find((b) => b.name === name).t;
// console.js (DOM, three.js) is not importable here: the subsystem names it lists
const SUBS = ['arranque', 'alimentador', 'sensores', 'memoria', 'desviadores', 'contadores', 'scan'];
const KIND_CHUTE = { metal: 1, red: 2, black: 3 };

test('the tour has the ten beats in order and runs about a minute', () => {
  assert.deepEqual(BEATS.map((b) => b.name), [
    'intro', 'marcha', 'lote', 'sensores', 'memoria', 'desviadores', 'falla', 'enclavada', 'recupera', 'emergencia', 'reinicio', 'ladder',
  ]);
  assert.ok(BEATS.every((b, i) => i === 0 || b.t > BEATS[i - 1].t));
  assert.ok(DURATION >= 55 && DURATION <= 70, `duration ${DURATION}`);
  assert.equal(tourFrames.length, DURATION * 30 + 1);
});

test('every caption stays up 1 s plus 0.25 s per word beyond three', () => {
  const caps = SCRIPT.filter((e) => 'caption' in e).concat([{ t: DURATION, caption: null }]);
  for (let i = 0; i < caps.length - 1; i++) {
    if (!caps[i].caption) continue;
    const words = caps[i].caption.trim().split(/\s+/).length;
    const need = 1 + 0.25 * Math.max(0, words - 3);
    assert.ok(caps[i + 1].t - caps[i].t >= need, `"${caps[i].caption}" shows ${caps[i + 1].t - caps[i].t} s, needs ${need}`);
  }
});

test('script events are real sim events and cursor targets are console controls', () => {
  const sim = createSim(SIM_OPTS);
  for (const e of SCRIPT.filter((x) => x.event)) apply(sim, e.event);
  const keys = new Set(['fault', 'start', 'stop', 'reset', 'estop', 'mode:default', 'mode:ladder', 'mode:io',
    ...SUBS.map((k) => `sub:${k}`), 'chute:0', 'chute:1', 'chute:2']);
  for (const e of SCRIPT.filter((x) => x.spot)) assert.ok(keys.has(e.spot), e.spot);
  for (const e of SCRIPT.filter((x) => x.sub)) assert.ok(SUBS.includes(e.sub), e.sub);
});

test('tourAt is a pure function of t and drives the views the beats name', () => {
  assert.equal(JSON.stringify(tourAt(20)), JSON.stringify(tourAt(20)));
  assert.equal(tourAt(0).mode, 'default');
  assert.equal(tourAt(0).caption, null);
  const sens = tourAt(beat('sensores') + 3);
  assert.deepEqual([sens.subsystem, sens.cam.to, sens.cam.k], ['sensores', 'sensores', 1]);
  assert.equal(tourAt(beat('sensores') + 0.3).cam.from, 'hero');
  assert.ok(tourAt(beat('sensores') + 0.3).cam.k < 0.5, 'camera is still flying 0.3 s in');
  assert.equal(tourAt(beat('desviadores') + 1).cut, true);
  assert.equal(tourAt(beat('falla') + 1).cut, false);
  const lad = tourAt(beat('ladder') + 1);
  assert.deepEqual([lad.mode, lad.subsystem, lad.step.rungId], ['ladder', 'arranque', 'run']);
  const end = tourAt(DURATION);
  assert.deepEqual([end.mode, end.subsystem, end.cam.to, end.step], ['default', null, 'hero', null]);
});

test('the recorded run tells the story: MARCHA, FAULT stops the belt, E-stop drops outputs, parts stay', () => {
  const f = (t) => frameAt(t);
  assert.equal(f(1).M['M0.0'], false);
  const press = SCRIPT.find((e) => e.event?.button === 'start' && e.event.type === 'press').t;
  assert.equal(f(press + 0.2).buttons.start, true);
  assert.equal(f(press + 1).buttons.start, false);
  assert.equal(f(press + 1).M['M0.0'], true, 'MARCHA stays on after the button is released');
  assert.equal(f(beat('lote') + 2).M['M0.0'], true);
  assert.equal(f(beat('lote') + 2).Q['Q0.0'], true);
  // the injected fault latches M_FAULT, the belt output drops, the lamp lights
  const fault = f(beat('enclavada') + 0.5);
  assert.equal(fault.faults.d1Blocked, true);
  assert.equal(fault.M['M0.1'], true);
  assert.ok(!fault.Q['Q0.0'] && fault.Q['Q0.7']);
  // cleared and restarted
  const back = f(beat('emergencia') - 0.5);
  assert.equal(back.faults.d1Blocked, false);
  assert.equal(back.M['M0.1'], false);
  assert.equal(back.Q['Q0.0'], true);
  // E-stop: every output falls except the red lamp, the parts on the belt stay put
  const e1 = f(beat('emergencia') + 0.5);
  const e2 = f(beat('reinicio') - 0.2);
  assert.deepEqual(Object.keys(e1.Q).filter((k) => e1.Q[k]), ['Q0.7']);
  const onBelt = (fr) => fr.parts.filter((p) => p.where === 'belt').map((p) => [p.id, p.x]);
  assert.ok(onBelt(e1).length >= 2);
  assert.deepEqual(onBelt(e1), onBelt(e2));
  assert.equal(f(beat('ladder') - 0.5).Q['Q0.0'], true);
});

test('every part ends in its own chute, except the one the blocked diverter let through', () => {
  const last = tourFrames[tourFrames.length - 1];
  const inChutes = last.parts.filter((p) => p.where.startsWith('chute'));
  assert.ok(inChutes.length >= 14);
  const wrong = inChutes.filter((p) => KIND_CHUTE[p.kind] !== Number(p.where.slice(5)));
  assert.equal(wrong.length, 1, JSON.stringify(wrong));
  assert.equal(wrong[0].kind, 'metal');
  // no chute fills up and stops the feed during the tour
  assert.ok(tourFrames.every((f) => !f.Q['Q1.0'] || (f.t > 36000 && f.t < 38600)), 'amber lamp only after the fault');
});

test('frameAt interpolates belt, cylinders and parts between recorded frames', () => {
  const i = 30 * 12;
  const a = tourFrames[i];
  const b = tourFrames[i + 1];
  const mid = frameAt((i + 0.5) / 30);
  assert.ok(mid.beltPos > a.beltPos && mid.beltPos < b.beltPos);
  const pa = a.parts.find((p) => p.where === 'belt');
  const pm = mid.parts.find((p) => p.id === pa.id);
  assert.ok(pm.x > pa.x && pm.x < b.parts.find((p) => p.id === pa.id).x);
  assert.equal(frameAt(i / 30), a);
});

test('the cursor lands on each spot at its click time and presses there', () => {
  const spots = Object.fromEntries(SCRIPT.filter((e) => e.spot).map((e, k) => [e.spot, [100 + 37 * k, 200 + 11 * k]]));
  const at = makeCursor(spots);
  for (const e of SCRIPT.filter((x) => x.spot)) {
    const c = at(e.t + 0.05);
    assert.ok(Math.hypot(c.x - spots[e.spot][0], c.y - spots[e.spot][1]) < 3, `${e.spot} @${e.t}`);
    assert.equal(c.press, true);
    assert.ok(c.ring > 0.8);
  }
  assert.equal(at(0.2).press, false);
  assert.ok(Object.values(spots).every(([x, y]) => Number.isFinite(at(30).x + at(30).y + x + y)));
});
