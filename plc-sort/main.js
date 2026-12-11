// Temporary entry (Task 6): studio + station + a sim running a mixed batch, autostarted at t = 0.2 s.
// Later tasks replace this with the console, live controls and the tour. Contract for capture (R11):
// window.DURATION, window.seek(t), and the RAF clock frozen when the URL has ?render.
// Debug URL params: ?cut=1 (cylinder cutaway), ?iso=<subsystem>, ?az= ?el= ?d= ?tx= ?ty= ?tz= (camera).
import {warmComposer} from 'teardown-kit/warm.js';
import {createStage, TIERS} from './stage.js';
import {createStation} from './station.js';
import {advance, apply, createSim} from './sim.js';
import {P} from './params.js';
import {createConsole} from './console.js';

const SIM_OPTS = {
  sequence: ['metal', 'red', 'black', 'red', 'metal', 'black', 'black', 'red', 'metal', 'red'],
  seed: 7,
  refill: 'random',
};
const SCRIPT = [
  {t: 200, event: {type: 'press', button: 'start'}},
  {t: 300, event: {type: 'release', button: 'start'}},
];
const DURATION = 30;

const q = new URLSearchParams(location.search);
const RENDER = q.has('render');
const num = (k, d) => (q.has(k) ? Number(q.get(k)) : d);

const app = document.getElementById('app');
const canvas = document.createElement('canvas');
canvas.id = 'gl';
app.appendChild(canvas);
const stage = createStage({canvas});
const station = createStation(stage.scene);
if (q.get('iso')) station.isolate(q.get('iso'));
if (q.has('cut')) station.setCutaway(true);

// a fresh sim driven by the script. advanceBy uses sim.js advance (whole 10 ms scans, remainder carried in sim.acc,
// capped per call); it is split at event times so each event lands on the scan at its time, whatever the frame rate.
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
        while (sim.acc >= P.scanMs) advance(sim, 0); // a long seek exceeds the per-call scan cap: drain it
        left -= chunk;
        flush();
      }
    },
  };
}
let runner = makeRunner();

const cam = {tx: num('tx', 0.3), ty: num('ty', 0.1), tz: num('tz', 0.03), az: num('az', 0.55), el: num('el', 0.5), d: num('d', 1.28)};
let tier = RENDER ? 0 : matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700 ? 2 : 0;
const fit = () => {
  stage.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, TIERS[tier].pr));
};
stage.setTier(tier);
fit();
addEventListener('resize', fit);

// temporary wiring (Task 8 replaces it): the console only renders; debug params ?mode=ladder|io ?sub=<subsystem>
const con = createConsole(app);
if (q.get('mode')) con.setMode(q.get('mode'));
if (q.get('sub')) con.setSubsystem(q.get('sub'));
window.CONSOLE = con;

const draw = () => {
  station.update(runner.sim);
  con.update(runner.sim);
  stage.frame(cam);
};

// orbit: drag to rotate, wheel to zoom
if (!RENDER) {
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = {x: e.clientX, y: e.clientY, az: cam.az, el: cam.el};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    cam.az = drag.az - (e.clientX - drag.x) * 0.006;
    cam.el = Math.min(1.45, Math.max(0.05, drag.el + (e.clientY - drag.y) * 0.006));
  });
  canvas.addEventListener('pointerup', () => (drag = null));
  canvas.addEventListener('wheel', (e) => {
    cam.d = Math.min(4, Math.max(0.4, cam.d * Math.exp(e.deltaY * 0.001)));
    e.preventDefault();
  }, {passive: false});
}

window.DURATION = DURATION;
window.FPS = 60;
window.STATION = station;
window.seek = (t) => {
  const ms = Math.round(t * 1000);
  if (ms < runner.clock) runner = makeRunner();
  runner.advanceBy(ms - runner.clock);
  draw();
};
window.SIMSTATE = () => runner.sim;

await warmComposer(stage.renderer, stage.composer, stage.scene, stage.camera);
if (RENDER) {
  draw();
} else {
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(100, now - last);
    last = now;
    runner.advanceBy(dt);
    draw();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
