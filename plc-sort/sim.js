// Couples the ladder interpreter, the program and the plant at a fixed scan.
// Deterministic from (sequence, seed, events). No DOM, no three.js, no clock,
// no Math.random: randomness comes from a seeded mulberry32 kept in sim.rng.

import { createPlc, scan } from './plc.js';
import { PROGRAM } from './program.js';
import { createPlant, stepPlant, sense, emptyChute, enqueue } from './plant.js';
import { P } from './params.js';
import { nextSpot } from './spotlight.js';

const KINDS = ['metal', 'red', 'black'];
export const MAX_SCANS_PER_ADVANCE = 100;
const BUTTONS = ['start', 'stop', 'estop', 'reset'];
const cloneState = (v) => structuredClone(v);

// mulberry32 with its state in sim.rng, so the sim stays cloneable.
function nextRandom(sim) {
  sim.rng = (sim.rng + 0x6d2b79f5) >>> 0;
  let t = sim.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const randomKind = (sim) => KINDS[Math.floor(nextRandom(sim) * KINDS.length)];

export function createSim({ sequence = [], seed = 1, refill = null } = {}) {
  const plc = createPlc(PROGRAM);
  const plant = createPlant({ sequence });
  const sim = {
    t: 0,
    scans: 0,
    acc: 0,
    seed,
    rng: seed >>> 0,
    refill,
    plc,
    plant,
    inputs: {},
    Q: { ...plc.Q },
    trace: {},
    spot: null, // the rung that acted last (spotlight.js); display only
    faults: { S1: null, S2: null, S3: null, d1Blocked: false, d2Blocked: false },
    forces: {},
    phase: 'read',
  };
  topUp(sim);
  return sim;
}

function topUp(sim) {
  if (sim.refill !== 'random') return;
  let waiting = sim.plant.parts.filter((p) => p.where === 'magazine').length;
  for (; waiting < P.magazine; waiting++) enqueue(sim.plant, randomKind(sim));
}

// Exactly one scan: read inputs, execute the program, write outputs, move the plant.
export function stepScan(sim) {
  sim.phase = 'read';
  sim.inputs = sense(sim.plant, sim.faults, sim.forces); // before stepPlant: copies blocked faults
  sim.phase = 'exec';
  const { Q, trace } = scan(sim.plc, sim.inputs, P.scanMs);
  sim.Q = Q;
  sim.spot = nextSpot(sim.spot, sim.trace, trace, sim.plc.M, sim.t);
  sim.trace = trace;
  sim.phase = 'write';
  stepPlant(sim.plant, Q, P.scanMs);
  sim.t += P.scanMs;
  sim.scans += 1;
  topUp(sim);
  sim.phase = 'read';
}

// Runs whole scans only; the remainder (and anything over the cap) is carried.
export function advance(sim, dtMs) {
  sim.acc += dtMs;
  const n = Math.min(MAX_SCANS_PER_ADVANCE, Math.floor(sim.acc / P.scanMs));
  for (let i = 0; i < n; i++) stepScan(sim);
  sim.acc -= n * P.scanMs;
}

export function apply(sim, event) {
  switch (event.type) {
    case 'press':
    case 'release': {
      const b = String(event.button).toLowerCase();
      if (!BUTTONS.includes(b)) throw new Error(`Unknown button ${event.button}`);
      sim.plant.buttons[b] = event.type === 'press';
      break;
    }
    case 'force':
      if (event.value === null || event.value === undefined) delete sim.forces[event.addr];
      else sim.forces[event.addr] = !!event.value;
      break;
    case 'fault':
      sim.faults[event.key] = event.value;
      break;
    case 'emptyChute':
      emptyChute(sim.plant, event.i);
      break;
    case 'nextPart': {
      const kind = event.kind === 'random' ? randomKind(sim) : event.kind;
      const next = sim.plant.parts.find((p) => p.where === 'magazine');
      if (next) next.kind = kind;
      else enqueue(sim.plant, kind);
      break;
    }
    default:
      throw new Error(`Unknown event type ${event.type}`);
  }
}

function frame(sim, t) {
  const { plant, plc } = sim;
  return cloneState({
    t,
    parts: plant.parts.map(({ id, kind, where, x, y, fallT, chute }) =>
      chute ? { id, kind, where, x, y, fallT, chute } : { id, kind, where, x, y, fallT }),
    cyl: {
      ejector: plant.cyl.ejector.pos,
      d1: plant.cyl.d1.pos,
      d2: plant.cyl.d2.pos,
    },
    beltPos: plant.beltPos,
    chutes: plant.chutes,
    I: sim.inputs,
    Q: sim.Q,
    M: plc.M,
    T: plc.T,
    C: plc.C,
    DB: plc.DB,
    trace: sim.trace,
    spot: sim.spot,
    scanPhase: sim.phase,
    buttons: plant.buttons,
    faults: sim.faults,
    forces: sim.forces,
  });
}

// Simulates `durationS` from a fresh sim built from `opts` ({sequence, seed,
// refill}). Each script event ({t ms, event}) is applied before the scan at its
// time. Returns one frame per 1/fps, reflecting the state at the frame time.
export function record(opts, script, durationS, fps) {
  const sim = createSim(opts);
  const events = script
    .map((e, i) => ({ ...e, i }))
    .sort((a, b) => a.t - b.t || a.i - b.i);
  let next = 0;
  const flush = () => {
    while (next < events.length && events[next].t <= sim.t) apply(sim, events[next++].event);
  };
  const frames = [];
  const count = Math.floor(durationS * fps);
  for (let j = 0; j <= count; j++) {
    const target = Math.round((j * 1000) / fps);
    while (sim.t + P.scanMs <= target) {
      flush();
      stepScan(sim);
    }
    flush();
    frames.push(frame(sim, target));
  }
  return frames;
}
