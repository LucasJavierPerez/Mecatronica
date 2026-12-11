// Physical model of the sorting station: belt, parts, cylinders, sensors,
// chutes. Pure and deterministic (no DOM, no three.js, no Math.random, no Date).
// Units: mm and ms. Part x = part centre along the belt; the part occupies
// [x - d/2, x + d/2]. Task 5 couples it with the PLC every scan.

import { P } from './params.js';
import { ADDR as A } from './io.js';

const HALF = P.part.d / 2;
const SENSOR_HALF = 10; // S1/S2/S3 look at identX +- 10 mm
const DIVERTERS = [
  { key: 'd1', x: P.div1X, ext: A.D1_EXTEND, ret: A.D1_RETRACT, chute: 1 },
  { key: 'd2', x: P.div2X, ext: A.D2_EXTEND, ret: A.D2_RETRACT, chute: 2 },
];
const clamp01 = (v) => Math.min(1, Math.max(0, v));

export function createPlant({ sequence }) {
  return {
    t: 0,
    beltPos: 0,
    // Whole operator queue lives here; the 3D view shows the first P.magazine.
    parts: sequence.map((kind, id) => ({ id, kind, where: 'magazine', x: 0, y: 0, fallT: 0 })),
    cyl: {
      ejector: { pos: 0, blocked: false, placed: false },
      d1: { pos: 0, blocked: false },
      d2: { pos: 0, blocked: false },
    },
    nextId: sequence.length,
    chutes: [0, 0, 0],
    buttons: { start: false, stop: false, estop: false, reset: false },
  };
}

// Moves a cylinder toward target (1 extend, 0 retract, null hold).
function moveCylinder(c, target, dtMs) {
  if (target === null) return;
  const step = dtMs / (P.cyl.strokeTime * 1000);
  c.pos = clamp01(target === 1 ? c.pos + step : c.pos - step);
  if (c.blocked && c.pos > 0.3) c.pos = 0.3;
}

export function stepPlant(plant, Q, dtMs) {
  plant.t += dtMs;
  const on = (addr) => !!(Q && Q[addr]);

  // Belt
  if (on(A.BELT)) {
    const dx = (P.belt.speed * dtMs) / 1000;
    plant.beltPos += dx;
    for (const part of plant.parts) {
      if (part.where !== 'belt') continue;
      part.x += dx;
      if (part.x >= P.exitX) {
        part.where = 'chute3';
        plant.chutes[2]++;
      }
    }
  }

  // Ejector: spring return, places the next magazine part once per full stroke.
  const ej = plant.cyl.ejector;
  moveCylinder(ej, on(A.EJECTOR) ? 1 : 0, dtMs);
  if (ej.pos >= 1 && !ej.placed) {
    const next = plant.parts.find((p) => p.where === 'magazine');
    if (next) {
      next.where = 'belt';
      next.x = HALF;
      next.y = 0;
    }
    ej.placed = true;
  } else if (ej.pos < 0.98) {
    ej.placed = false;
  }

  // Diverters: double acting, hold when both (or neither) solenoid is on.
  for (const d of DIVERTERS) {
    const c = plant.cyl[d.key];
    const before = c.pos;
    const e = on(d.ext), r = on(d.ret);
    moveCylinder(c, e && !r ? 1 : r && !e ? 0 : null, dtMs);
    if (c.pos > 0.5 && c.pos > before) {
      for (const part of plant.parts) {
        if (part.where === 'belt' && Math.abs(part.x - d.x) <= P.paddleWidth / 2 + HALF) {
          part.where = 'falling';
          part.chute = d.chute;
          part.fallT = 0;
        }
      }
    }
  }

  // Pushed parts slide across the belt, then drop into their chute.
  for (const part of plant.parts) {
    if (part.where !== 'falling') continue;
    part.fallT += dtMs;
    part.y = P.beltWidth * Math.min(1, part.fallT / P.fallMs);
    if (part.fallT >= P.fallMs) {
      part.where = `chute${part.chute}`;
      plant.chutes[part.chute - 1]++;
    }
  }
}

const overlaps = (part, lo, hi) => part.x + HALF >= lo && part.x - HALF <= hi;

// Reads every PLC input from the plant. Order: physical -> faults -> forces.
// Side effect: copies faults.d1Blocked/d2Blocked onto the cylinders, because
// stepPlant does not receive faults.
export function sense(plant, faults, forces) {
  const belt = plant.parts.filter((p) => p.where === 'belt');
  const ident = belt.filter((p) => overlaps(p, P.identX - SENSOR_HALF, P.identX + SENSOR_HALF));
  const { d1, d2, ejector } = plant.cyl;
  const pitch = P.encoderPitch;

  const inputs = {
    [A.START]: !!plant.buttons.start,
    [A.STOP]: !plant.buttons.stop,
    [A.ESTOP]: !plant.buttons.estop,
    [A.RESET]: !!plant.buttons.reset,
    [A.S1_PRESENT]: ident.length > 0,
    [A.S2_METAL]: ident.some((p) => p.kind === 'metal'),
    [A.S3_RED]: ident.some((p) => p.kind === 'red'),
    [A.MAG_NOT_EMPTY]: plant.parts.some((p) => p.where === 'magazine'),
    [A.EJ_RET]: ejector.pos <= 0.02,
    [A.EJ_EXT]: ejector.pos >= 0.98,
    [A.D1_RET]: d1.pos <= 0.02,
    [A.D1_EXT]: d1.pos >= 0.98,
    [A.D2_RET]: d2.pos <= 0.02,
    [A.D2_EXT]: d2.pos >= 0.98,
    [A.EXIT]: belt.some((p) => overlaps(p, P.exitX - SENSOR_HALF, P.exitX)),
    [A.ENCODER]: ((plant.beltPos % pitch) + pitch) % pitch < pitch / 2,
  };

  d1.blocked = !!faults?.d1Blocked;
  d2.blocked = !!faults?.d2Blocked;
  if (faults) {
    for (const [name, addr] of [['S1', A.S1_PRESENT], ['S2', A.S2_METAL], ['S3', A.S3_RED]]) {
      if (faults[name] === 'stuck0') inputs[addr] = false;
      else if (faults[name] === 'stuck1') inputs[addr] = true;
    }
  }
  if (forces) {
    for (const [addr, v] of Object.entries(forces)) if (typeof v === 'boolean') inputs[addr] = v;
  }
  return inputs;
}

// Operator empties chute i (0-based): counter to zero, its parts disappear.
export function emptyChute(plant, i) {
  plant.chutes[i] = 0;
  const where = `chute${i + 1}`;
  for (let k = plant.parts.length - 1; k >= 0; k--) {
    if (plant.parts[k].where === where) plant.parts.splice(k, 1);
  }
}

// Appends a part to the end of the operator queue (ids never repeat).
export function enqueue(plant, kind) {
  const part = { id: plant.nextId++, kind, where: 'magazine', x: 0, y: 0, fallT: 0 };
  plant.parts.push(part);
  return part;
}
