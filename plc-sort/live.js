// The live page: every console control drives the sim, Paso runs exactly one scan and animates it, the subsystem
// buttons isolate parts and frame the 3D, orbit / wheel zoom, quality tiers that only step down, window scaling.
// With nobody touching it the page plays film.js's tour (cursor, captions, chip) over a recorded sim; any pointerdown,
// wheel or key hands control to the visitor (hero view, mode Vista; the first time a fresh live sim, afterwards the
// session they left) and 25 s of quiet, never while paused or stepping, hands it back.
// Debug / capture params: ?render (frozen clock, window.seek(t) renders the tour at t), ?tier=N, ?notour (start
// in live mode), ?cut=1, ?iso=<sub>, ?mode=ladder|io, ?sub=<sub> (the last four need ?notour),
// ?az= ?el= ?d= ?tx= ?ty= ?tz= (hero camera).
// Console modes 'ladder' and 'io' cover the screen with panels, so the 3D is hidden and not drawn at all there.
import * as THREE from 'three';
import {warmComposer} from 'teardown-kit/warm.js';
import {createStage, TIERS} from './stage.js';
import {createStation} from './station.js';
import {advance, apply, createSim, stepScan} from './sim.js';
import {SUBSYSTEMS, createConsole} from './console.js';
import {createCallouts} from './callouts.js';
import {CALLOUT} from './params.js';
import {DURATION, SIM_OPTS, makeCursor, ss, tourAt} from './film.js';

const LAYOUT = {w: 1600, h: 900, }; // the console's grid; each camera pose says where on it (fx, fy) its look-at point lands
const STEP_MS = 1200;
const STEP_PHASES = [['read', 0.25], ['exec', 0.75], ['write', 1]]; // phase ends as fractions of STEP_MS
const CAM_MS = 900;
const IDLE_DEFAULT_MS = 25000; // no input for this long: back to the tour
const MIN_FRAME_MS = 1000 / 60 - 1; // frame cap: at most 60 renders per second, also on 120 Hz screens
const STILL_MS = 600; // paused, no tween, no step and no input for this long: stop redrawing an unchanging scene
const DEFAULT_TIER = 1; // mid quality by default (classroom PCs); ?tier=0 for the full-quality look
const SLOW_FRAME_MS = 24; // mean frame time above this for 2 s drops one quality tier (20 ms would be exactly 50 Hz)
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
  const IDLE_MS = num('idle', IDLE_DEFAULT_MS);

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

  // the tour's overlay, on the same 1600 x 900 layout as the console: caption, chip, the operator's cursor
  const ui = document.createElement('div');
  ui.className = 'tour';
  ui.innerHTML = `<div class="tcap"></div><div class="tchip"></div><div class="tring"></div>
    <svg class="tcur" width="26" height="26" viewBox="0 0 34 34"><path d="M4 3 L30 13.5 L17.5 17.5 L13.5 30 Z" fill="#111" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/></svg>`;
  app.appendChild(ui);
  const [capEl, chipEl, ringEl, curEl] = ui.children;
  const fitUi = () => {
    const s = Math.min(innerWidth / 1600, innerHeight / 900);
    ui.style.transform = `translate(${(innerWidth - 1600 * s) / 2}px, ${(innerHeight - 900 * s) / 2}px) scale(${s})`;
  };
  fitUi();
  addEventListener('resize', fitUi);

  // ------------------------------------------------------------------------------------------ sim (live)
  let live = createSim(SIM_OPTS); // the visitor's session: created once, kept across tour round trips
  let liveStarted = false; // the first takeover starts it from the defaults
  let paused = false;
  let speed = 1;
  let tour = !q.has('notour'); // the tour plays until the first input
  let tourClock = 0; // seconds into the tour
  let lastInput = performance.now();
  let shown = null; // what the console / station drew last (a Frame in the tour, the Sim live)

  // ------------------------------------------------------------------------------------------ camera
  const HERO = {tx: 0.3, ty: 0.1, tz: 0.03, az: 0.55, el: 0.5, d: 1.88, fx: 765, fy: 385};
  const cam = {...HERO};
  for (const k of Object.keys(cam)) cam[k] = num(k, cam[k]);
  const a = station.anchors;
  const mid = (...vs) => {
    const c = new THREE.Vector3();
    vs.forEach((v) => c.add(v));
    return c.divideScalar(vs.length);
  };
  const look = (pts, az, el, d, fy = 375) => {
    const c = mid(...pts);
    return {tx: c.x, ty: c.y, tz: c.z, az, el, d, fx: 606, fy};
  };
  // per-subsystem views built from the station anchors (az 0 looks from +z, the pushbutton side)
  const VIEWS = {
    arranque: look([a.panel], 0.35, 0.3, 1.3),
    alimentador: look([a.magazine, a.ejector], -0.7, 0.5, 1.7),
    sensores: look([a.sensorS1, a.sensorS2, a.sensorS3, a.sensorExit], 0.5, 0.4, 1.6),
    memoria: look([a.identZone, a.diverter2Belt], 0.45, 0.6, 1.5), // identification zone -> diverter 2: where the register lives
    desviadores: look([a.diverter1, a.diverter2, a.paddle1, a.paddle2, a.valves], -0.35, 0.55, 1.45, 290),
    contadores: look([a.chute1, a.chute2, a.chute3], 0.55, 0.45, 2.2),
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
  let tier = RENDER ? 0 : num('tier', matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700 ? 2 : DEFAULT_TIER);
  tier = clamp(tier, 0, TIERS.length - 1);
  const fit = () => {
    const w = innerWidth;
    const h = innerHeight;
    stage.resize(w, h, Math.min(devicePixelRatio || 1, TIERS[tier].pr));
    aim();
  };
  // shift the projection so the look-at point lands at (fx, fy) of the console's grid, clear of its panels
  const aim = () => {
    const w = innerWidth;
    const h = innerHeight;
    const s = Math.min(w / LAYOUT.w, h / LAYOUT.h);
    const cx = (w - LAYOUT.w * s) / 2 + cam.fx * s;
    const cy = (h - LAYOUT.h * s) / 2 + cam.fy * s;
    stage.camera.setViewOffset(w, h, w / 2 - cx, h / 2 - cy, w, h);
  };
  stage.setTier(tier);
  fit();
  addEventListener('resize', fit);
  addEventListener('resize', () => (lastInput = performance.now())); // a paused scene must redraw at the new size

  // what the console and station show now, for the callouts (they belong to the plain default view)
  const view = {sub: null, mode: 'default'};
  const setSub = (name) => {
    view.sub = name;
    ui.dataset.sub = name ?? '';
    con.setSubsystem(name);
  };
  const toLayout = (v) => {
    const p = stage.project(v);
    if (!p) return null;
    const k = Math.min(innerWidth / LAYOUT.w, innerHeight / LAYOUT.h);
    return [(p[0] - (innerWidth - LAYOUT.w * k) / 2) / k, (p[1] - (innerHeight - LAYOUT.h * k) / 2) / k];
  };
  // screen rects (layout px) of the station parts: the 8 corners of each world box through the stage camera
  const obstacleRects = () => station.obstacles().flatMap((b) => {
    const ps = [];
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) ps.push(toLayout(new THREE.Vector3(x, y, z)));
    if (ps.some((p) => !p)) return [];
    const xs = ps.map((p) => p[0]);
    const ys = ps.map((p) => p[1]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return [{x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y}];
  });
  const callouts = createCallouts(ui, station.anchors, toLayout, obstacleRects);
  addEventListener('resize', () => callouts.invalidate());
  const nearHero = () => Object.keys(HERO).reduce((d, k) => d + Math.abs(cam[k] - HERO[k]) * (k === 'd' ? 0.5 : 1), 0) < CALLOUT.heroTol;

  function setModeView(m) {
    view.mode = m;
    ui.dataset.mode = m;
    con.setMode(m);
    canvas.classList.toggle('dim', m !== 'default');
  }

  // ------------------------------------------------------------------------------------------ tour
  // Where the cursor goes: the centre of each console control the script presses, in the 1600 x 900 layout.
  // Measured while the console shows the overview (the other views move or hide the controls).
  let cursorAt = null;
  const measureSpots = () => {
    const plc = app.querySelector('.plc');
    if (plc.dataset.mode !== 'default' || plc.dataset.sub) return; // the overview is where every control is on screen
    const r0 = ui.getBoundingClientRect();
    const k = r0.width / 1600;
    const at = (sel) => {
      const el = app.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return [(r.left + r.width / 2 - r0.left) / k, (r.top + r.height / 2 - r0.top) / k];
    };
    const spots = {fault: at('.faults [data-f="d1Blocked:true"]')};
    for (const b of ['start', 'stop', 'reset', 'estop']) spots[b] = at(`.pb [data-b="${b}"]`);
    for (const [name] of SUBSYSTEMS) spots[`sub:${name}`] = at(`.subs [data-sub="${name}"]`);
    for (const m of ['default', 'ladder', 'io']) spots[`mode:${m}`] = at(`.tabs [data-mode="${m}"]`);
    for (let i = 0; i < 3; i++) spots[`chute:${i}`] = at(`.rt [data-chute="${i}"]`);
    cursorAt = makeCursor(spots);
  };
  measureSpots();
  addEventListener('resize', measureSpots);

  const poseOf = (name) => (name === 'hero' ? HERO : VIEWS[name]);
  let applied = {}; // what the tour last pushed into the console and station, to touch them only on change
  const applyTour = (tt) => {
    // the rung marker goes first when it clears (a rebuild would re-scroll to it) and last when it is set
    const rung = tt.step?.rungId ?? null;
    const markRung = () => {
      if (applied.rung === rung) return;
      applied.rung = rung;
      con.setStepCursor(tt.step);
    };
    if (rung === null) markRung();
    if (applied.mode !== tt.mode) {
      applied.mode = tt.mode;
      setModeView(tt.mode);
    }
    if (applied.sub !== tt.subsystem) {
      applied.sub = tt.subsystem;
      station.isolate(tt.subsystem);
      setSub(tt.subsystem);
    }
    if (applied.cut !== tt.cut) {
      applied.cut = tt.cut;
      station.setCutaway(tt.cut);
    }
    markRung();
    const A = poseOf(tt.cam.from);
    const B = poseOf(tt.cam.to);
    for (const key of Object.keys(cam)) cam[key] = A[key] + (B[key] - A[key]) * tt.cam.k;
    if (capEl.textContent !== (tt.caption ?? '')) capEl.textContent = tt.caption ?? '';
    capEl.style.opacity = tt.caption ? ss(0, 0.25, tt.captionAge).toFixed(3) : '0';
    const c = tt.cursor;
    if (c) {
      curEl.style.transform = `translate(${(c.x - 3).toFixed(1)}px, ${(c.y - 2).toFixed(1)}px) scale(${c.press ? 0.88 : 1})`;
      ringEl.style.left = `${c.ringX}px`;
      ringEl.style.top = `${c.ringY}px`;
      ringEl.style.opacity = (c.ring * 0.85).toFixed(3);
      ringEl.style.transform = `scale(${(0.35 + 0.9 * (1 - c.ring)).toFixed(3)})`;
    }
  };
  const paintChip = () => {
    ui.classList.toggle('live', !tour);
    chipEl.classList.toggle('on', tour);
    chipEl.innerHTML = tour ? '<i></i>RECORRIDO AUTOMÁTICO · tocá para tomar el control' : '▶ RETOMAR RECORRIDO';
  };
  const startTour = () => {
    tour = true;
    tourClock = 0;
    applied = {};
    tween = null;
    finishStep();
    // a held pushbutton must not stay pressed while the sim sleeps (the E-stop is a latched switch: it stays)
    for (const b of ['start', 'stop', 'reset']) if (live.plant.buttons[b]) apply(live, {type: 'release', button: b});
    pressedAt.clear();
    pendingRelease.clear();
    lastInput = performance.now();
    paintChip();
  };
  // snap: the input landed on the 3D view, where an orbit or zoom starts from the hero view at once
  const takeOver = (snap) => {
    tour = false;
    if (!liveStarted) {
      liveStarted = true; // first takeover: the sim created at load, stopped, for the visitor to start
      paused = false;
      speed = 1;
    }
    finishStep();
    setModeView('default');
    setSub(null);
    station.isolate(null);
    station.setCutaway(false);
    if (snap) {
      Object.assign(cam, HERO);
      tween = null;
    } else flyTo(HERO);
    con.update(live); // the console's E-stop toggle reads the last state it was given
    paintChip();
  };

  if (tour) paintChip();
  else {
    if (q.get('iso')) station.isolate(q.get('iso'));
    if (q.has('cut')) station.setCutaway(true);
    if (q.get('mode')) setModeView(q.get('mode'));
    if (q.get('sub')) setSub(q.get('sub'));
    paintChip();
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
    view.sub = name;
    ui.dataset.sub = name ?? '';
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

  // ------------------------------------------------------------------------------------------ input -> takeover
  if (!RENDER) {
    const touch = (e) => {
      lastInput = performance.now();
      if (tour && !e.target.closest?.('.tchip')) takeOver(e.target === canvas);
    };
    addEventListener('pointerdown', touch, true);
    addEventListener('wheel', touch, {capture: true, passive: true});
    addEventListener('keydown', touch, true);
    addEventListener('pointermove', () => (lastInput = performance.now()), {passive: true});
    // coming back to a hidden tab is not 25 s of neglect
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) lastInput = performance.now();
    });
    chipEl.addEventListener('pointerdown', () => {
      if (tour) takeOver(false);
      else startTour();
    });
  }

  // ------------------------------------------------------------------------------------------ frame
  const draw = (state) => {
    shown = state;
    con.update(state);
    if (view.mode !== 'default') return callouts.update(false, ''); // the panels cover the whole screen: draw no 3D
    station.update(state);
    aim();
    stage.frame(cam);
    const show = view.mode === 'default' && view.sub === null && !tween && nearHero();
    callouts.update(show, `${innerWidth}x${innerHeight}:${Object.keys(HERO).map((k) => cam[k].toFixed(3)).join()}`);
  };
  const drawTour = (t) => {
    const tt = tourAt(t, cursorAt);
    applyTour(tt);
    draw(tt.frame);
  };

  window.DURATION = DURATION;
  window.FPS = 60;
  window.STATION = station;
  window.CONSOLE = con;
  Object.defineProperty(window, 'LIVE', {get: () => live});
  window.seek = (t) => {
    if (!tour) {
      tour = true;
      applied = {};
      paintChip();
    }
    measureSpots();
    tourClock = clamp(t, 0, DURATION);
    drawTour(tourClock);
  };
  window.SIMSTATE = () => (tour ? shown : live);

  // warmComposer is async: the first frame waits for it
  const ready = warmComposer(stage.renderer, stage.composer, stage.scene, stage.camera);
  ready.then(() => {
    if (RENDER) return window.seek(0);
    measureSpots();
    let last = performance.now();
    let win = {t0: last, sum: 0, n: 0, skip: 8};
    const loop = (now) => {
      requestAnimationFrame(loop);
      if (now - last < MIN_FRAME_MS) return;
      const dt = Math.min(100, now - last); // hitch / hidden tab: at most 100 ms of sim per frame
      const ft = now - last;
      last = now;
      let still = false;
      if (tour) {
        tourClock += dt / 1000;
        if (tourClock >= DURATION) tourClock -= DURATION; // the tour loops
        drawTour(tourClock);
      } else {
        if (!paused) advance(live, dt * speed);
        flushReleases();
        stepTween(now);
        paintStep(now);
        still = paused && !tween && !stepAnim && now - lastInput > STILL_MS;
        if (!still) draw(live);
        if (!paused && now - lastInput > IDLE_MS) startTour();
      }
      // quality: mean frame time over 2 s above SLOW_FRAME_MS -> one tier down, never back up
      if (win.skip > 0) win.skip--;
      else if (ft < 250 && !still) {
        win.sum += ft;
        win.n++;
      }
      if (now - win.t0 >= 2000) {
        if (win.n > 10 && win.sum / win.n > SLOW_FRAME_MS && tier < TIERS.length - 1) {
          tier++;
          stage.setTier(tier);
          fit();
          win = {t0: now, sum: 0, n: 0, skip: 8};
        } else win = {t0: now, sum: 0, n: 0, skip: 0};
      }
    };
    requestAnimationFrame(loop);
  }).catch((err) => {
    // WebGL missing or the shader warm-up failed: say so instead of leaving a blank page
    console.error(err);
    const box = document.createElement('div');
    box.className = 'fatal';
    box.textContent = 'No se pudo iniciar la vista 3D. Probá recargar la página o abrirla en un navegador con WebGL activado (Chrome, Edge o Firefox actualizados).';
    document.body.appendChild(box);
  });
}
