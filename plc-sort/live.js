// The live page: every console control drives the sim, Paso runs exactly one scan and animates it, the subsystem
// buttons isolate parts and frame the 3D, orbit / wheel zoom, quality tiers that only step down, window scaling.
// Debug / capture params: ?render (frozen clock, scripted run, window.seek), ?tier=N, ?cut=1, ?iso=<sub>,
// ?mode=ladder|io, ?sub=<sub>, ?az= ?el= ?d= ?tx= ?ty= ?tz= (camera).
// Console modes 'ladder' and 'io' cover the screen with panels, so the 3D is dimmed (CSS opacity) and redrawn
// only every 3rd frame there; 'default' shows it at full strength.
import * as THREE from 'three';
import {warmComposer} from 'teardown-kit/warm.js';
import {createStage, TIERS} from './stage.js';
import {createStation} from './station.js';
import {advance, apply, createSim, stepScan} from './sim.js';
import {P} from './params.js';
import {createConsole} from './console.js';

const SIM_OPTS = {
  sequence: ['metal', 'red', 'black', 'red', 'metal', 'black', 'black', 'red', 'metal', 'red'],
  seed: 7,
  refill: 'random',
};
// scripted run for ?render / window.seek (Task 9 points seek at the tour instead)
const SCRIPT = [
  {t: 200, event: {type: 'press', button: 'start'}},
  {t: 300, event: {type: 'release', button: 'start'}},
];
const DURATION = 30;
const LAYOUT = {w: 1600, h: 900, free: {x0: 290, x1: 940, y0: 64, y1: 600}}; // free area left by the console
const STEP_MS = 1200;
const STEP_PHASES = [['read', 0.25], ['exec', 0.75], ['write', 1]]; // phase ends as fractions of STEP_MS
const CAM_MS = 900;
const MIN_HOLD_SCANS = 2; // a pushbutton stays down at least this many scans so a quick click is never missed
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// cubic-bezier(0.65, 0, 0.35, 1)
function bezier(x1, y1, x2, y2) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const X = (t) => ((ax * t + bx) * t + cx) * t;
  const Y = (t) => ((ay * t + by) * t + cy) * t;
  return (x) => {
    let t = x;
    for (let i = 0; i < 12; i++) {
      const d = (3 * ax * t + 2 * bx) * t + cx;
      if (Math.abs(d) < 1e-6) break;
      t = clamp(t - (X(t) - x) / d, 0, 1);
    }
    return Y(t);
  };
}
const ease = bezier(0.65, 0, 0.35, 1);

export function runLive() {
  const q = new URLSearchParams(location.search);
  const RENDER = q.has('render');
  const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);

  const app = document.getElementById('app');
  const canvas = document.createElement('canvas');
  canvas.id = 'gl';
  app.appendChild(canvas);
  const stage = createStage({canvas});
  const station = createStation(stage.scene);
  const con = createConsole(app);
  const hint = document.createElement('div');
  hint.className = 'turn';
  hint.textContent = 'Girá el teléfono para ver la estación completa';
  document.body.appendChild(hint);

  // ------------------------------------------------------------------------------------------ sim (live + scripted)
  const live = createSim(SIM_OPTS);
  let paused = false;
  let speed = 1;

  function makeRunner() {
    const sim = createSim(SIM_OPTS);
    let next = 0;
    const flush = () => {
      while (next < SCRIPT.length && SCRIPT[next].t <= sim.t) apply(sim, SCRIPT[next++].event);
    };
    return {
      sim,
      get clock() {
        return sim.t + sim.acc;
      },
      advanceBy(dtMs) {
        let left = dtMs;
        flush();
        while (left > 0) {
          const chunk = next < SCRIPT.length ? Math.min(left, SCRIPT[next].t - sim.t - sim.acc) : left;
          advance(sim, chunk);
          while (sim.acc >= P.scanMs) advance(sim, 0);
          left -= chunk;
          flush();
        }
      },
    };
  }
  let runner = RENDER ? makeRunner() : null;
  const current = () => (runner ? runner.sim : live);

  // ------------------------------------------------------------------------------------------ camera
  const HERO = {tx: 0.3, ty: 0.1, tz: 0.03, az: 0.55, el: 0.5, d: 2.35};
  const cam = {...HERO};
  for (const k of Object.keys(cam)) cam[k] = num(k, cam[k]);
  const a = station.anchors;
  const mid = (...vs) => {
    const c = new THREE.Vector3();
    vs.forEach((v) => c.add(v));
    return c.divideScalar(vs.length);
  };
  const look = (pts, az, el, d) => {
    const c = mid(...pts);
    return {tx: c.x, ty: c.y, tz: c.z, az, el, d};
  };
  // per-subsystem views built from the station anchors (az 0 looks from +z, the pushbutton side)
  const VIEWS = {
    arranque: look([a.panel, a.motor], 0.35, 0.3, 1.2),
    alimentador: look([a.magazine, a.ejector], -0.7, 0.5, 1.0),
    sensores: look([a.sensorS1, a.sensorS2, a.sensorS3, a.sensorExit], 0.5, 0.4, 1.0),
    memoria: look([a.encoder, a.belt], 0.5, 0.55, 1.5),
    desviadores: look([a.diverter1, a.diverter2, a.paddle1, a.paddle2, a.valves], -0.35, 0.55, 1.1),
    contadores: look([a.chute1, a.chute2, a.chute3], 0.55, 0.45, 1.5),
    scan: HERO,
  };
  let tween = null;
  const flyTo = (to) => {
    tween = {from: {...cam}, to: {...to}, t0: performance.now()};
  };
  const stepTween = (now) => {
    if (!tween) return;
    const k = ease(clamp((now - tween.t0) / CAM_MS, 0, 1));
    for (const key of Object.keys(cam)) cam[key] = tween.from[key] + (tween.to[key] - tween.from[key]) * k;
    if (now - tween.t0 >= CAM_MS) tween = null;
  };

  // ------------------------------------------------------------------------------------------ quality + scaling
  let tier = RENDER ? 0 : num('tier', matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700 ? 2 : 0);
  tier = clamp(tier, 0, TIERS.length - 1);
  const fit = () => {
    const w = innerWidth;
    const h = innerHeight;
    stage.resize(w, h, Math.min(devicePixelRatio || 1, TIERS[tier].pr));
    // shift the projection so the look-at point lands at the centre of the console's free area
    const s = Math.min(w / LAYOUT.w, h / LAYOUT.h);
    const {x0, x1, y0, y1} = LAYOUT.free;
    const cx = (w - LAYOUT.w * s) / 2 + ((x0 + x1) / 2) * s;
    const cy = (h - LAYOUT.h * s) / 2 + ((y0 + y1) / 2) * s;
    stage.camera.setViewOffset(w, h, w / 2 - cx, h / 2 - cy, w, h);
  };
  stage.setTier(tier);
  fit();
  addEventListener('resize', fit);

  if (q.get('iso')) station.isolate(q.get('iso'));
  if (q.has('cut')) station.setCutaway(true);
  if (q.get('mode')) setModeView(q.get('mode'));
  if (q.get('sub')) con.setSubsystem(q.get('sub'));

  function setModeView(m) {
    con.setMode(m);
    canvas.classList.toggle('dim', m !== 'default');
  }

  // ------------------------------------------------------------------------------------------ console -> sim
  const pressedAt = new Map(); // button -> sim.scans when pressed
  const pendingRelease = new Set();
  function setButton(button, down) {
    const sim = live;
    if (down) {
      pendingRelease.delete(button);
      pressedAt.set(button, sim.scans);
      apply(sim, {type: 'press', button});
    } else if (button === 'estop' || sim.scans - (pressedAt.get(button) ?? -Infinity) >= MIN_HOLD_SCANS) {
      apply(sim, {type: 'release', button});
    } else pendingRelease.add(button);
  }
  const flushReleases = () => {
    for (const b of [...pendingRelease]) {
      if (live.scans - pressedAt.get(b) >= MIN_HOLD_SCANS) {
        pendingRelease.delete(b);
        apply(live, {type: 'release', button: b});
      }
    }
  };

  // Paso: one scan, then ~1.2 s of strip phases and a rung cursor over the visible rungs
  let stepAnim = null;
  const finishStep = () => {
    stepAnim = null;
    con.setStepCursor(null);
  };
  const paintStep = (now) => {
    if (!stepAnim) return;
    const u = (now - stepAnim.t0) / STEP_MS;
    if (u >= 1) return finishStep();
    const phase = STEP_PHASES.find(([, end]) => u < end)[0];
    let rungId = null;
    if (phase === 'exec') {
      const ids = con.rungIds();
      const w = (u - STEP_PHASES[0][1]) / (STEP_PHASES[1][1] - STEP_PHASES[0][1]);
      rungId = ids[Math.min(ids.length - 1, Math.floor(w * ids.length))];
    }
    con.setStepCursor({phase, rungId});
  };
  function step() {
    if (stepAnim) finishStep(); // a second click completes the running one first, never two scans in one click
    paused = true;
    con.setPaused(true);
    stepScan(live);
    flushReleases();
    stepAnim = {t0: performance.now()};
    paintStep(stepAnim.t0);
  }

  con.on('button', ({button, down}) => setButton(button, down));
  con.on('emptyChute', (i) => apply(live, {type: 'emptyChute', i}));
  con.on('force', ({addr, value}) => apply(live, {type: 'force', addr, value}));
  con.on('fault', ({key, value}) => apply(live, {type: 'fault', key, value}));
  con.on('nextPart', (kind) => apply(live, {type: 'nextPart', kind}));
  con.on('speed', (v) => (speed = v));
  con.on('pause', (p) => (paused = p));
  con.on('step', step);
  con.on('mode', setModeView);
  con.on('subsystem', (name) => {
    station.isolate(name);
    con.setSubsystem(name);
    flyTo(name ? VIEWS[name] : HERO);
  });

  // ------------------------------------------------------------------------------------------ orbit, zoom, picking
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pick = (e) => {
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, stage.camera);
    const hit = ray.intersectObject(station.root, true).find((h) => h.object.visible);
    for (let o = hit?.object; o; o = o.parent) {
      if (o.userData.chute) return {chute: o.userData.chute};
      if (o.userData.button) return {button: o.userData.button};
    }
    return null;
  };
  let drag = null;
  let held3d = null;
  if (!RENDER) {
    canvas.addEventListener('pointerdown', (e) => {
      tween = null;
      drag = {x: e.clientX, y: e.clientY, az: cam.az, el: cam.el, moved: false};
      canvas.setPointerCapture(e.pointerId);
      const hit = pick(e);
      if (hit?.button) {
        // a pushbutton in 3D behaves like the console one: E-stop toggles, the others are momentary
        if (hit.button === 'estop') setButton('estop', !live.plant.buttons.estop);
        else {
          held3d = hit.button;
          setButton(held3d, true);
        }
        drag = null;
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 4) {
        drag.moved = true;
        canvas.classList.add('drag');
      }
      cam.az = drag.az - dx * 0.006;
      cam.el = clamp(drag.el + dy * 0.006, 0.05, 1.45);
    });
    const up = (e) => {
      if (held3d) setButton(held3d, false);
      held3d = null;
      canvas.classList.remove('drag');
      if (drag && !drag.moved) {
        const hit = pick(e);
        if (hit?.chute) apply(live, {type: 'emptyChute', i: hit.chute - 1});
      }
      drag = null;
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => {
      tween = null;
      cam.d = clamp(cam.d * Math.exp(e.deltaY * 0.001), 0.4, 4);
      e.preventDefault();
    }, {passive: false});
    canvas.addEventListener('dblclick', () => flyTo(HERO));
  }

  // ------------------------------------------------------------------------------------------ frame
  let drawn = 0;
  const draw = () => {
    const sim = current();
    con.update(sim);
    if (canvas.classList.contains('dim') && drawn++ % 3) return;
    station.update(sim);
    stage.frame(cam);
  };

  window.DURATION = DURATION;
  window.FPS = 60;
  window.STATION = station;
  window.CONSOLE = con;
  window.LIVE = live;
  window.seek = (t) => {
    const ms = Math.round(t * 1000);
    runner ??= makeRunner();
    if (ms < runner.clock) runner = makeRunner();
    runner.advanceBy(ms - runner.clock);
    drawn = 0;
    draw();
  };
  window.SIMSTATE = () => current();

  // warmComposer is async: the first frame waits for it
  const ready = warmComposer(stage.renderer, stage.composer, stage.scene, stage.camera);
  ready.then(() => {
    if (RENDER) return draw();
    let last = performance.now();
    let win = {t0: last, sum: 0, n: 0, skip: 8};
    const loop = (now) => {
      const dt = Math.min(100, now - last); // hitch / hidden tab: at most 100 ms of sim per frame
      const ft = now - last;
      last = now;
      if (!paused) advance(live, dt * speed);
      flushReleases();
      stepTween(now);
      paintStep(now);
      draw();
      // quality: mean frame time over 2 s above 20 ms -> one tier down, never back up
      if (win.skip > 0) win.skip--;
      else if (ft < 250) {
        win.sum += ft;
        win.n++;
      }
      if (now - win.t0 >= 2000) {
        if (win.n > 10 && win.sum / win.n > 20 && tier < TIERS.length - 1) {
          tier++;
          stage.setTier(tier);
          fit();
          win = {t0: now, sum: 0, n: 0, skip: 8};
        } else win = {t0: now, sum: 0, n: 0, skip: 0};
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}
