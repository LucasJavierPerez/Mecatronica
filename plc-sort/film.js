// The self-running tour of the sorting station: one SCRIPT of operator moves (sim events, camera views, subsystem
// buttons, console mode, cutaway, captions) played over a sim recorded once at load. tourAt(t) is a pure function
// of time: the live page plays it when nobody touches it, and window.seek(t) renders it for stills.
// Core only (no DOM, no three.js): the console spots the cursor travels to come from the page, as `spots`.
import {record} from './sim.js';

export const SIM_OPTS = {
  sequence: ['metal', 'red', 'black', 'red', 'metal', 'black', 'black', 'red', 'metal', 'black', 'red', 'metal', 'metal', 'black', 'red', 'metal', 'black', 'red', 'metal', 'black', 'red', 'metal', 'black', 'red', 'metal', 'black', 'red', 'metal', 'black', 'red', 'metal'],
  seed: 7,
  refill: 'random',
};
const FPS = 30;

// Entries are in seconds. Fields (all optional):
//   event    a sim event, exactly what sim.apply takes (press / release / fault / emptyChute)
//   spot     console control the cursor clicks at t (keys: start, stop, reset, estop, fault, sub:<name>, mode:<name>, chute:<i>)
//   hold     seconds the click stays down (a pushbutton held for a few scans), default 0.16
//   rest     where the cursor parks after this click (default: a spot in the 3D free area)
//   view     camera view the tour flies to ('hero' or a subsystem name)
//   sub      subsystem isolated (null clears); mode  console mode; cut  cutaway on/off
//   step     {phase, rungId}: the ladder cursor marks one rung
//   caption  the line shown in the caption box (null clears); beat marks the start of a beat (named, for stills)
export const SCRIPT = [
  {t: 0, view: 'hero', sub: null, mode: 'default', cut: false},
  {t: 0.3, beat: 'intro', caption: 'Estación de clasificación de piezas'},
  // 1. MARCHA and the self-holding (autorretención) rung
  {t: 2.2, beat: 'marcha', sub: 'arranque', view: 'arranque', spot: 'sub:arranque', caption: 'MARCHA: la autorretención mantiene la marcha al soltar el pulsador'},
  {t: 4.0, spot: 'start', hold: 0.5, event: {type: 'press', button: 'start'}},
  {t: 4.5, event: {type: 'release', button: 'start'}},
  // 2. mixed batch running
  {t: 7.2, beat: 'lote', sub: null, view: 'hero', spot: 'sub:arranque', caption: 'Lote mixto en marcha: metal, plástico rojo y negro'},
  // 3. sensors
  {t: 12.2, beat: 'sensores', sub: 'sensores', view: 'sensores', spot: 'sub:sensores', caption: 'Sensores: el capacitivo detecta todo, el inductivo solo metal y el óptico el rojo'},
  // 4. classification memory
  {t: 17.7, beat: 'memoria', sub: 'memoria', view: 'memoria', spot: 'sub:memoria', caption: 'Memoria de clasificación: el registro se desplaza con cada pulso del encoder'},
  // 5. diverters, cut open
  {t: 23.2, beat: 'desviadores', sub: 'desviadores', view: 'desviadores', cut: true, spot: 'sub:desviadores', caption: 'Desviadores con corte: el vástago empuja la pieza hacia su rampa'},
  // 6. fault: diverter 1 blocked
  {t: 29.0, beat: 'falla', cut: false, sub: null, view: 'hero', spot: 'fault', caption: 'Falla inyectada: Desviador 1 bloqueado', event: {type: 'fault', key: 'd1Blocked', value: true}},
  {t: 32.0, beat: 'enclavada', caption: 'FALLA enclavada: el watchdog detiene la cinta y la pieza metálica pasó de largo'},
  // 7. clear it: the pending stroke finishes, then the chutes are emptied BEFORE any RESET (RESET zeroes the counters)
  {t: 36.4, beat: 'recupera', spot: 'fault', caption: 'Falla quitada: C1 sube a 5, la rampa 1 tenía 4: el contador cuenta carreras, no piezas', event: {type: 'fault', key: 'd1Blocked', value: false}},
  {t: 38.4, spot: 'chute:0', event: {type: 'emptyChute', i: 0}},
  {t: 39.2, spot: 'chute:1', event: {type: 'emptyChute', i: 1}},
  {t: 40.0, spot: 'chute:2', event: {type: 'emptyChute', i: 2}},
  {t: 41.0, spot: 'reset', hold: 0.3, caption: 'Con las rampas vacías, RESET pone los contadores en cero; luego MARCHA', event: {type: 'press', button: 'reset'}},
  {t: 41.3, event: {type: 'release', button: 'reset'}},
  {t: 42.2, spot: 'start', hold: 0.3, event: {type: 'press', button: 'start'}},
  {t: 42.5, event: {type: 'release', button: 'start'}},
  // 8. emergency stop
  {t: 46.0, beat: 'emergencia', spot: 'estop', hold: 0.2, caption: 'PARADA DE EMERGENCIA: todas las salidas caen y las piezas quedan donde están', event: {type: 'press', button: 'estop'}},
  // 9. release, empty the chutes, RESET, START
  {t: 51.6, beat: 'reinicio', spot: 'estop', hold: 0.2, caption: 'Se suelta el hongo: antes del RESET se vacían las rampas y los contadores coinciden', event: {type: 'release', button: 'estop'}},
  {t: 53.2, spot: 'chute:0', event: {type: 'emptyChute', i: 0}},
  {t: 54.0, spot: 'chute:1', event: {type: 'emptyChute', i: 1}},
  {t: 54.8, spot: 'chute:2', event: {type: 'emptyChute', i: 2}},
  {t: 56.0, spot: 'reset', hold: 0.3, caption: 'RESET y MARCHA: las piezas de la cinta siguen bien clasificadas', event: {type: 'press', button: 'reset'}},
  {t: 56.3, event: {type: 'release', button: 'reset'}},
  {t: 57.2, spot: 'start', hold: 0.3, event: {type: 'press', button: 'start'}},
  {t: 57.5, event: {type: 'release', button: 'start'}},
  // 10. ladder mode on the self-holding rung
  {t: 61.0, beat: 'ladder', sub: 'arranque', view: 'arranque', mode: 'ladder', spot: 'mode:ladder', rest: [1390, 680], step: {phase: 'exec', rungId: 'run'}, caption: 'Modo Ladder: el segmento de autorretención sostiene M_RUN'},
  {t: 67.0, mode: 'default', sub: null, view: 'hero', step: null, caption: null},
];
export const DURATION = 68;

// ------------------------------------------------------------------------------------------------ recorded sim
const SIM_SCRIPT = SCRIPT.filter((e) => e.event).map((e) => ({t: Math.round(e.t * 1000), event: e.event}));
export const tourFrames = record(SIM_OPTS, SIM_SCRIPT, DURATION, FPS);
export const BEATS = SCRIPT.filter((e) => e.beat).map((e) => ({name: e.beat, t: e.t}));

// ------------------------------------------------------------------------------------------------ helpers
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smoother = (x) => {
  const u = clamp(x, 0, 1);
  return u * u * u * (u * (u * 6 - 15) + 10);
};
export const ss = (a, b, t) => smoother((t - a) / (b - a));
const lerp = (a, b, k) => a + (b - a) * k;
export const CAM_S = 1.1; // seconds a camera move takes

// the last entry at or before t that sets `key` (undefined when none)
const lastWith = (key, t) => {
  let hit;
  for (const e of SCRIPT) if (e.t <= t && key in e) hit = e;
  return hit;
};

// ------------------------------------------------------------------------------------------------ the frame at t
// Nearest recorded frame, with the moving numbers (belt, cylinders, parts) interpolated towards the next one so the
// 30 fps recording plays smoothly at any display rate.
export function frameAt(t) {
  const x = clamp(t, 0, DURATION) * FPS;
  const i = Math.min(tourFrames.length - 1, Math.floor(x));
  const a = tourFrames[i];
  const b = tourFrames[Math.min(tourFrames.length - 1, i + 1)];
  const u = x - i;
  if (a === b || u === 0) return a;
  const byId = new Map(b.parts.map((p) => [p.id, p]));
  return {
    ...a,
    t: lerp(a.t, b.t, u),
    beltPos: lerp(a.beltPos, b.beltPos, u),
    cyl: {ejector: lerp(a.cyl.ejector, b.cyl.ejector, u), d1: lerp(a.cyl.d1, b.cyl.d1, u), d2: lerp(a.cyl.d2, b.cyl.d2, u)},
    parts: a.parts.map((p) => {
      const q = byId.get(p.id);
      if (!q || q.where !== p.where) return p;
      return {...p, x: lerp(p.x, q.x, u), y: lerp(p.y, q.y, u), fallT: lerp(p.fallT, q.fallT, u)};
    }),
  };
}

// ------------------------------------------------------------------------------------------------ the pointer
// parking spots on the edge of the 3D free area, away from the subject at its centre
const REST = [[880, 190], [335, 150], [895, 300], [340, 250]];
const CLICKS = SCRIPT.filter((e) => e.spot).map((e) => ({t: e.t, hold: e.hold ?? 0.16, key: e.spot, rest: e.rest}));

// spots: {key: [x, y]} in the 1600 x 900 layout. Returns t -> {x, y, press, ring, ringX, ringY}.
export function makeCursor(spots) {
  const WP = [[0, 900, 560]];
  CLICKS.forEach((c, i) => {
    const s = spots[c.key];
    if (!s) return;
    WP.push([c.t - 0.14, s[0], s[1]], [c.t + c.hold + 0.08, s[0], s[1]]);
    const next = CLICKS[i + 1];
    if (!next || next.t - (c.t + c.hold) > 2.4) {
      const r = c.rest ?? REST[i % REST.length];
      WP.push([c.t + c.hold + 1.1, r[0], r[1]]);
    }
  });
  WP.sort((p, q) => p[0] - q[0]);
  return (t) => {
    let i = 0;
    while (i < WP.length - 2 && t > WP[i + 1][0]) i++;
    const [t0, x0, y0] = WP[i];
    const [t1, x1, y1] = WP[i + 1];
    const k = ss(t0, t1, t);
    const len = Math.hypot(x1 - x0, y1 - y0);
    const bow = Math.sin(Math.PI * k) * Math.min(24, len * 0.07);
    let press = false;
    let ring = 0;
    let ringX = 0;
    let ringY = 0;
    for (const c of CLICKS) {
      const s = spots[c.key];
      if (!s) continue;
      if (t >= c.t - 0.07 && t < c.t + c.hold) press = true;
      if (t >= c.t && t < c.t + 0.55) {
        ring = 1 - (t - c.t) / 0.55;
        [ringX, ringY] = s;
      }
    }
    return {
      x: x0 + (x1 - x0) * k + (len ? (-(y1 - y0) / len) * bow : 0),
      y: y0 + (y1 - y0) * k + (len ? ((x1 - x0) / len) * bow : 0),
      press,
      ring,
      ringX,
      ringY,
    };
  };
}

// ------------------------------------------------------------------------------------------------ tourAt
// cam = {from, to, k}: the views flown between (names) and the eased progress; the page maps names to poses.
export function tourAt(t, cursorAt = null) {
  const views = SCRIPT.filter((e) => e.view);
  let n = 0;
  while (n < views.length - 1 && views[n + 1].t <= t) n++;
  const to = views[n];
  const from = views[Math.max(0, n - 1)];
  const cap = lastWith('caption', t);
  return {
    frame: frameAt(t),
    cam: {from: from.view, to: to.view, k: n === 0 ? 1 : ss(to.t, to.t + CAM_S, t)},
    subsystem: lastWith('sub', t)?.sub ?? null,
    mode: lastWith('mode', t)?.mode ?? 'default',
    cut: lastWith('cut', t)?.cut ?? false,
    step: lastWith('step', t)?.step ?? null,
    caption: cap?.caption ?? null,
    captionAge: cap ? t - cap.t : 0,
    cursor: cursorAt ? cursorAt(t) : null,
  };
}
