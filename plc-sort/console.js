// Console overlay (1600 x 900 CSS px, scaled to the window): live ladder diagram, I/O table, scan strip,
// tracking register, timers/counters and the teacher controls. It only renders state and emits events;
// update(state) reads nothing but the state it is given (a Sim, or a recorded Frame with fewer fields).
//
// The ladder SVG is generated from PROGRAM data (series/parallel net trees), never drawn per rung. The DOM is
// built once and rebuilt only when the mode or subsystem changes; update() toggles classes and text.
import {INPUTS, OUTPUTS} from './io.js';
import {createPlc} from './plc.js';
import {PROGRAM, SUBSYSTEM_RUNGS, MEM, MEM_DESC} from './program.js';
import {D, P} from './params.js';
import {ADDR as A} from './io.js';
import {COL} from './stage.js';
import {SPOTS} from './spotlight.js';
import {diagnose} from './diagnosis.js';

export const SUBSYSTEMS = [
  ['arranque', 'Arranque y paro'],
  ['alimentador', 'Alimentador'],
  ['sensores', 'Sensores'],
  ['memoria', 'Memoria de clasificación'],
  ['desviadores', 'Desviadores'],
  ['contadores', 'Contadores y rampas'],
  ['scan', 'Ciclo de scan'],
];
const MODES = [['default', 'Vista'], ['ladder', 'Ladder'], ['io', 'E/S']];
const PIECES = [['metal', 'Metal'], ['red', 'Rojo'], ['black', 'Negro'], ['random', 'Al azar']];
// one row per device: [label, [button text, fault key, value when on, value when off], ...]
const FAULTS = [
  ['S1 capacitivo', ['en 0', 'S1', 'stuck0', null], ['en 1', 'S1', 'stuck1', null]],
  ['S2 inductivo', ['en 0', 'S2', 'stuck0', null], ['en 1', 'S2', 'stuck1', null]],
  ['S3 óptico', ['en 0', 'S3', 'stuck0', null], ['en 1', 'S3', 'stuck1', null]],
  ['Desviador', ['1', 'd1Blocked', true, false], ['2', 'd2Blocked', true, false]],
];
const BUTTONS = [['start', 'MARCHA'], ['stop', 'PARO'], ['reset', 'RESET'], ['estop', 'PARADA DE EMERGENCIA']];
const PHASES = [['read', 'Leer entradas'], ['exec', 'Ejecutar programa'], ['write', 'Escribir salidas']];
const T_NAMES = ['T_gap', 'T_settle', 'T_wd'];
const C_NAMES = ['C1', 'C2', 'C3'];
const REG_FIELDS = [['present', 'Presente'], ['metal', 'Metal'], ['red', 'Rojo']];
const LADDER_CFG = {
  default: {slot: 80, fs: 14, gh: 12, boxW: 182},
  ladder: {slot: 150, fs: 22, gh: 18, boxW: 286},
};

const SYM = new Map([...INPUTS, ...OUTPUTS].map((p) => [p.addr, p.sym]));
for (const [k, addr] of Object.entries(MEM)) SYM.set(addr, k);
const LAD_PROGRAM = createPlc(PROGRAM).program; // same clone the sim runs: carries the trace keys
const NS = 'http://www.w3.org/2000/svg';
const fmt1 = (n) => n.toFixed(1).replace('.', ',');

const h = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
const sv = (tag, attrs, parent, text) => {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  if (parent) parent.appendChild(n);
  return n;
};
const setText = (el, s) => {
  if (el._t !== s) {
    el._t = s;
    el.textContent = s;
  }
};
const setCls = (el, c, on) => {
  if (el._c?.[c] !== on) {
    (el._c ??= {})[c] = on;
    el.classList.toggle(c, on);
  }
};

// ---------------------------------------------------------------- ladder geometry

const measure = (n) => {
  if (n.s) {
    const m = n.s.map(measure);
    return {w: m.reduce((a, b) => a + b.w, 0), h: Math.max(...m.map((x) => x.h))};
  }
  if (n.p) {
    const m = n.p.map(measure);
    return {w: Math.max(...m.map((x) => x.w)), h: m.reduce((a, b) => a + b.h, 0)};
  }
  return {w: 1, h: 1};
};
const OUT_ROWS = (o) => (o.coil || o.set || o.reset ? 1 : 2);

// Address / symbol shown for an operand. Register cells and timer/counter bits get a readable form.
function operandLabel(addr) {
  const reg = /^(\w+)\.(present|metal|red)\[(\d+)\]$/.exec(addr);
  if (reg) return [`${reg[2]}[${reg[3]}]`, 'registro'];
  if (/^[TC]/.test(addr) && !/^[TC]\d+\.\d$/.test(addr)) return [addr, '.Q'];
  return [addr, SYM.get(addr) ?? ''];
}
const operandOf = (n) => n.no ?? n.nc ?? n.pos ?? n.neg;

// Builds one rung (header + SVG). Returns the node plus the dynamic bindings update() will toggle.
function buildRung(rung, number, cfg, width) {
  const {slot, fs, gh, boxW} = cfg;
  const rowH = 2 * gh + 2 * fs + 20;
  const gw = Math.round(gh * 0.75);
  const wire = [];
  const boxes = [];
  const root = h(`<section class="rung" data-rung="${rung.id}"><div class="rh"><b>Segmento ${number}</b><span>${rung.id}</span></div><p class="rc"></p></section>`);
  root.querySelector('.rc').textContent = rung.comment;

  const net = measure(rung.net);
  const outRows = rung.out.reduce((a, o) => a + OUT_ROWS(o), 0);
  const rows = Math.max(net.h, outRows);
  const svg = sv('svg', {width, height: rows * rowH + 8, class: 'lad-svg'}, root);
  const top = 4;
  const cy = (row) => top + row * rowH + rowH / 2;
  const railL = 3;
  const railR = width - 3;
  const bind = (el, src) => {
    wire.push({el, src, v: null});
    return el;
  };
  const line = (x1, y1, x2, y2, src, cls = 'w') => bind(sv('line', {x1, y1, x2, y2, class: cls}, svg), src);
  const label = (x, y, text, mono, maxW, cls) => {
    const t = sv('text', {x, y, 'text-anchor': 'middle', 'font-size': fs, class: cls}, svg, text);
    if (text.length * fs * (0.62) > maxW) {
      t.setAttribute('textLength', maxW);
      t.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    }
  };
  const operandText = (cx, y, addr, maxW) => {
    const [a, s] = operandLabel(addr);
    label(cx, y - gh - 5, a, true, maxW, 'ta');
    if (s) label(cx, y + gh + fs + 1, s, false, maxW, 'ts');
  };

  sv('line', {x1: railL, y1: top, x2: railL, y2: rows * rowH + top, class: 'rail'}, svg);
  sv('line', {x1: railR, y1: top, x2: railR, y2: rows * rowH + top, class: 'rail'}, svg);

  const contact = (n, px, row, wpx, src) => {
    const y = cy(row);
    const cx = px + wpx / 2;
    line(px, y, cx - gw, y, src);
    line(cx + gw, y, px + wpx, y, n.key);
    const g = bind(sv('g', {class: 'gl'}, svg), n.key);
    sv('line', {x1: cx - gw, y1: y - gh, x2: cx - gw, y2: y + gh}, g);
    sv('line', {x1: cx + gw, y1: y - gh, x2: cx + gw, y2: y + gh}, g);
    if ('nc' in n) sv('line', {x1: cx - gw + 3, y1: y + gh - 2, x2: cx + gw - 3, y2: y - gh + 2}, g);
    if ('pos' in n) sv('text', {x: cx, y: y + fs * 0.35, 'text-anchor': 'middle', 'font-size': fs * 0.95, class: 'tp'}, g, 'P');
    if ('neg' in n) sv('text', {x: cx, y: y + fs * 0.35, 'text-anchor': 'middle', 'font-size': fs * 0.95, class: 'tp'}, g, 'N');
    operandText(cx, y, operandOf(n), slot - 10);
  };

  const place = (n, px, row, wpx, src) => {
    if (n.s) {
      const nat = n.s.map((k) => measure(k).w * slot);
      const extra = wpx - nat.reduce((a, b) => a + b, 0);
      let x = px;
      let inSrc = src;
      n.s.forEach((k, i) => {
        const w = nat[i] + (i === n.s.length - 1 ? extra : 0);
        place(k, x, row, w, inSrc);
        x += w;
        inSrc = k.key;
      });
    } else if (n.p) {
      let r = row;
      const y0 = cy(row);
      n.p.forEach((k, i) => {
        place(k, px, r, wpx, src);
        if (i > 0) {
          line(px, y0, px, cy(r), src);
          line(px + wpx, y0, px + wpx, cy(r), k.key);
        }
        r += measure(k).h;
      });
    } else contact(n, px, row, wpx, src);
  };

  // outputs hang on a bus at the right end; the net is drawn from the left rail
  const colW = Math.max(...rung.out.map((o) => (OUT_ROWS(o) === 1 ? slot : boxW + 14)));
  const busX = railR - colW;
  const netW = Math.max(net.w * slot, 0);
  place(rung.net, railL, 0, netW, true);
  line(railL + netW, cy(0), busX, cy(0), rung.net.key);
  let orow = 0;
  const lastY = [];
  rung.out.forEach((o) => {
    const y = cy(orow);
    lastY.push(y);
    if (OUT_ROWS(o) === 1) {
      const cx = railR - slot / 2;
      const cw = Math.round(gh * 1.0);
      line(busX, y, cx - cw, y, rung.net.key);
      line(cx + cw, y, railR, y, o.key);
      const g = bind(sv('g', {class: 'gl'}, svg), o.key);
      sv('path', {d: `M${cx - cw + 7} ${y - gh}Q${cx - cw - 7} ${y} ${cx - cw + 7} ${y + gh}`, fill: 'none'}, g);
      sv('path', {d: `M${cx + cw - 7} ${y - gh}Q${cx + cw + 7} ${y} ${cx + cw - 7} ${y + gh}`, fill: 'none'}, g);
      const letter = o.set ? 'S' : o.reset ? 'R' : '';
      if (letter) sv('text', {x: cx, y: y + fs * 0.35, 'text-anchor': 'middle', 'font-size': fs * 0.95, class: 'tp'}, g, letter);
      operandText(cx, y, o.coil ?? o.set ?? o.reset, slot - 14);
    } else {
      const bx = railR - 14 - boxW;
      const by = top + orow * rowH + 6;
      const bh = 2 * rowH - 12;
      line(busX, y, bx, y, rung.net.key);
      boxes.push(buildBox(svg, o, bx, by, boxW, bh, cfg, o.key, bind));
    }
    orow += OUT_ROWS(o);
  });
  if (lastY.length > 1) line(busX, lastY[0], busX, lastY[lastY.length - 1], rung.net.key);
  return {id: rung.id, root, wire, boxes};
}

// Function-block style boxes: TON, CTU and the two FC calls. Returns the text bindings.
function buildBox(svg, o, x, y, w, bh, cfg, key, bind) {
  const {fs} = cfg;
  const g = sv('g', {class: 'box'}, svg);
  bind(sv('rect', {x, y, width: w, height: bh, rx: 4, class: 'br'}, g), key);
  const lh = fs * 1.4;
  const dyn = [];
  const txt = (i, text, cls = 'tb', dx = 8) => sv('text', {x: x + dx, y: y + fs + 6 + i * lh, 'font-size': fs, class: cls}, g, text);
  if (o.ton) {
    txt(0, 'TON', 'tbh');
    txt(0, o.ton, 'tb', 8 + fs * 2.5);
    txt(1, 'IN', 'tm');
    txt(2, `PT ${o.pt} ms`);
    const et = txt(3, '');
    dyn.push({el: et, get: (st) => `ET ${st.T[o.ton]?.et ?? 0} ms`});
    const q = sv('circle', {cx: x + w - 12, cy: y + fs * 0.7 + 4, r: fs * 0.32, class: 'qd'}, g);
    dyn.push({el: q, q: (st) => !!st.T[o.ton]?.q});
    sv('text', {x: x + w - 12 - fs * 0.9, y: y + fs + 6, 'font-size': fs, 'text-anchor': 'end', class: 'tm'}, g, 'Q');
  } else if (o.ctu) {
    txt(0, 'CTU', 'tbh');
    txt(0, o.ctu, 'tb', 8 + fs * 2.5);
    txt(1, 'CU', 'tm');
    txt(2, `PV ${o.pv}`);
    const cv = txt(3, '');
    dyn.push({el: cv, get: (st) => `CV ${st.C[o.ctu]?.cv ?? 0}`});
    const [ra, rs] = operandLabel(o.r);
    txt(4, `R  ${ra} ${rs}`, 'tm');
    const q = sv('circle', {cx: x + w - 12, cy: y + fs * 0.7 + 4, r: fs * 0.32, class: 'qd'}, g);
    dyn.push({el: q, q: (st) => !!st.C[o.ctu]?.q});
    sv('text', {x: x + w - 12 - fs * 0.9, y: y + fs + 6, 'font-size': fs, 'text-anchor': 'end', class: 'tm'}, g, 'Q');
  } else if (o.call === 'shift') {
    txt(0, 'FC', 'tbh');
    txt(1, 'Desplazar', 'tb');
    txt(2, o.db, 'tm');
    txt(3, `${o.len} celdas`, 'tm');
  } else if (o.write) {
    txt(0, 'FC', 'tbh');
    txt(1, `Escribir celda ${o.write.index}`, 'tb');
    txt(2, o.write.db, 'tm');
    txt(3, Object.keys(o.write.fields).join(', '), 'tm');
  }
  return dyn;
}

// ---------------------------------------------------------------- console

export function createConsole(app) {
  const handlers = {};
  const emit = (ev, v) => (handlers[ev] ?? []).forEach((f) => f(v));
  let mode = 'default';
  let subsystem = null;
  let last = null; // last state, to repaint after a rebuild and for the E-stop toggle
  let autoLadder = false; // the Ciclo de scan button put the console in Ladder mode by itself
  let stepCursor = null; // {phase, rungId} while a single-scan (Paso) animation plays; overrides the strip phase

  const root = h(`<div class="plc" data-mode="default" data-sub=""></div>`);
  root.style.setProperty('--accent', COL.accent);
  app.appendChild(root);
  const fit = () => {
    const s = Math.min(innerWidth / 1600, innerHeight / 900);
    root.style.transform = `translate(${(innerWidth - 1600 * s) / 2}px, ${(innerHeight - 900 * s) / 2}px) scale(${s})`;
  };
  fit();
  addEventListener('resize', fit);

  const col = h('<div class="col"></div>'); // left column: stacks by content height in the default view
  root.appendChild(col);
  const panel = (cls, title, inner = '', parent = root) => {
    const p = h(`<div class="pnl ${cls}">${title ? `<h3>${title}</h3>` : ''}${inner}</div>`);
    parent.appendChild(p);
    return p;
  };

  // ---- top bar
  const top = panel('top', '', `
    <span class="ttl">Estación de clasificación</span>
    <span class="tabs">${MODES.map(([k, l]) => `<button data-mode="${k}">${l}</button>`).join('')}</span>
    <label class="spd"><span class="lbl">Velocidad</span> <input type="range" min="0.1" max="2" step="0.1" value="1"><output>×1,0</output></label>
    <button class="pause">Pausa</button><button class="step">Paso</button>`);
  const speed = top.querySelector('input');
  const speedOut = top.querySelector('output');
  const pauseBtn = top.querySelector('.pause');
  let paused = false;
  top.querySelector('.tabs').addEventListener('click', (e) => {
    const k = e.target.dataset?.mode;
    if (k) {
      autoLadder = false;
      if (k === 'default' && subsystem === 'scan') { // back from Ciclo de scan: the plain overview
        setSubsystem(null);
        emit('subsystem', null);
      }
      setMode(k);
      emit('mode', k);
    }
  });
  speed.addEventListener('input', () => {
    const v = Number(speed.value);
    speedOut.textContent = `×${fmt1(v)}`;
    emit('speed', v);
  });
  pauseBtn.addEventListener('click', () => {
    setPaused(!paused);
    emit('pause', paused);
  });
  top.querySelector('.step').addEventListener('click', () => emit('step'));

  // ---- scan strip
  const scan = panel('scan', '', `${PHASES.map(([k, l], i) => `<span class="ph" data-ph="${k}"><i>${i + 1}</i>${l}</span>`).join('<em>→</em>')}<span class="sc">Scan <b>0</b> · <b>0,00</b> s</span>`);
  const phEls = [...scan.querySelectorAll('.ph')];
  const scanN = scan.querySelectorAll('.sc b');

  // ---- subsystems
  const subs = panel('subs', 'Subsistemas', SUBSYSTEMS.map(([k, l]) => `<button data-sub="${k}">${l}</button>`).join(''), col);
  subs.addEventListener('click', (e) => {
    const k = e.target.dataset?.sub;
    if (!k) return;
    const next = subsystem === k ? null : k;
    setSubsystem(next);
    emit('subsystem', next);
    // Ciclo de scan: the ladder takes the screen (and Paso is suggested by the hint); leaving it hands the screen back
    if (next === 'scan' && mode !== 'ladder') {
      autoLadder = true;
      setMode('ladder');
      emit('mode', 'ladder');
    } else if (next !== 'scan' && autoLadder) {
      autoLadder = false;
      setMode('default');
      emit('mode', 'default');
    }
  });

  // ---- pushbutton box
  const pb = panel('pb', 'Pulsadores', BUTTONS.map(([k, l]) => `<button data-b="${k}" class="b-${k}">${l}</button>`).join(''), col);
  const pbEls = Object.fromEntries([...pb.querySelectorAll('button')].map((b) => [b.dataset.b, b]));
  for (const [k, btn] of Object.entries(pbEls)) {
    if (k === 'estop') {
      btn.addEventListener('click', () => emit('button', {button: 'estop', down: !last?.plant?.buttons?.estop}));
      continue;
    }
    let down = false;
    const release = () => {
      if (down) emit('button', {button: k, down: (down = false)});
    };
    btn.addEventListener('pointerdown', (e) => {
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic pointer: no capture, pointerup/leave still release */
      }
      down = true;
      emit('button', {button: k, down: true});
    });
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
  }

  // ---- next part
  const piece = panel('piece', 'Próxima pieza', PIECES.map(([k, l]) => `<button data-kind="${k}"><i class="pc ${k}"></i>${l}</button>`).join(''), col);
  piece.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    const k = btn?.dataset.kind;
    if (!k) return;
    piece.querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b === btn));
    emit('nextPart', k);
  });

  // ---- faults and forces: each button switches its fault on and off
  const faults = panel('faults', 'Provocar una falla', `<div class="fg">${FAULTS.map(([label, ...bs]) => `<span>${label}</span>${bs.map(([l, k, on]) => `<button data-f="${k}:${on}" title="${label}: trabado ${l}">${l}</button>`).join('')}`).join('')}</div><button class="fx">Quitar fallas</button><p class="fo"></p>`, col);
  const faultEls = FAULTS.flatMap(([, ...bs]) => bs).map(([, key, on, off]) => ({key, on, off, el: faults.querySelector(`[data-f="${key}:${on}"]`)}));
  const clearFaults = faults.querySelector('.fx');
  const forceLine = faults.querySelector('.fo');
  for (const f of faultEls) f.el.addEventListener('click', () => emit('fault', {key: f.key, value: last?.faults?.[f.key] === f.on ? f.off : f.on}));
  clearFaults.addEventListener('click', () => {
    for (const f of faultEls) emit('fault', {key: f.key, value: f.off});
  });

  // ---- state of the line: what is happening, why, and the next steps (diagnosis.js)
  const statePnl = panel('state', '', '<b class="st"></b><p class="sc"></p><ol class="ss"></ol>');
  const [stTitle, stCause, stSteps] = statePnl.children;
  const side = h('<div class="ovr"></div>'); // right column of the overview
  root.appendChild(side);

  // ---- timers and counters (+ empty chute)
  const rt = panel('rt', 'Contadores y tiempos', `
    ${C_NAMES.map((n, i) => `<div class="row" data-c="${n}"><i class="pc ${PIECES[i][0]}"></i><span>Rampa ${i + 1}</span><u><s></s></u><b></b><button data-chute="${i}" title="Vaciar rampa ${i + 1}">Vaciar</button></div>`).join('')}
    ${T_NAMES.map((n) => `<div class="row" data-t="${n}"><span>${n}</span><u><s></s></u><b></b></div>`).join('')}`, side);
  rt.addEventListener('click', (e) => {
    const i = e.target.dataset?.chute;
    if (i !== undefined) emit('emptyChute', Number(i));
  });
  const rtRows = Object.fromEntries([...rt.querySelectorAll('.row')].map((r) => [r.dataset.t ?? r.dataset.c, r]));

  // ---- tracking register: the part each cell stands for, then the three bits the PLC really stores
  const regCells = {};
  const isMk = (i) => (i === D.div1Cell || i === D.div2Cell ? ' mk' : '');
  const cells = (fn) => Array.from({length: P.regLen}, (_, i) => fn(i)).join('');
  const reg = panel('reg', '', `<h3>Memoria de clasificación <small>DB_Seguimiento</small></h3>
    <div class="regg">
      <span class="rl">Celda</span>${cells((i) => `<i class="ix${isMk(i)}">${i === D.div1Cell ? 'D1' : i === D.div2Cell ? 'D2' : i}</i>`)}
      <span class="rl">Pieza</span>${cells((i) => `<i class="rp${isMk(i)}"><i class="pc"></i></i>`)}
      ${REG_FIELDS.map(([f, l]) => `<span class="rl">${l}</span>${cells((i) => `<i class="c${isMk(i)}" data-f="${f}" data-i="${i}"></i>`)}`).join('')}
    </div>`);
  reg.querySelectorAll('i.c').forEach((c) => {
    (regCells[c.dataset.f] ??= [])[Number(c.dataset.i)] = c;
  });
  const regParts = [...reg.querySelectorAll('.rp .pc')];

  // ---- the rung that acted last (overview only; spotlight.js picks it)
  const spot = panel('spot', '', '<h3>El PLC acaba de ejecutar</h3><p class="sx"></p><div class="sr"></div>');
  const [, spotText, spotBox] = spot.children;
  let spotRung = null; // {id, wire, boxes} drawn now

  // ---- Desviadores: the 5/2 valve of each diverter, its two solenoids live, and the force the cylinder develops
  const bar = P.cyl.pressure * 10; // MPa -> bar
  // ISO 1219-1 5/2 double-solenoid valve. The fixed ports (4, 2 on top; 5, 1, 3 below) sit over whichever square is
  // aligned; the pair of squares (with its solenoids) slides: solenoid 14 (extend) aligns the left square, solenoid 12
  // (retract) the right one. No springs: with both de-energised the valve keeps its last position.
  const SQ = {w: 44, h: 40, x0: 74, y0: 16, p4: 11, p2: 33, p5: 7, p1: 22, p3: 37};
  const arrow = (x1, y1, x2, y2) => { // straight line with one arrowhead at (x2, y2), the flow destination
    const a = Math.atan2(y2 - y1, x2 - x1), f = (n) => n.toFixed(1);
    const head = (k) => `M${f(x2)} ${f(y2)} l${f(-7 * Math.cos(a + k))} ${f(-7 * Math.sin(a + k))}`;
    return `M${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)} ${head(0.45)} ${head(-0.45)}`;
  };
  const stop = (x, y) => `M${x} ${y} V${y - 8} M${x - 4} ${y - 8} H${x + 4}`; // blocked port (T), drawn up from the square's bottom edge
  const squareSvg = (pos, ox) => {
    const t = SQ.y0 + 3, bm = SQ.y0 + SQ.h - 2, bt = SQ.y0 + SQ.h;
    const paths = pos === 'ext'
      ? [arrow(ox + SQ.p1, bm, ox + SQ.p4, t), arrow(ox + SQ.p2, t, ox + SQ.p3, bm), stop(ox + SQ.p5, bt)]
      : [arrow(ox + SQ.p1, bm, ox + SQ.p2, t), arrow(ox + SQ.p4, t, ox + SQ.p5, bm), stop(ox + SQ.p3, bt)];
    return `<g class="sq${pos === 'ret' ? ' al' : ''}" data-pos="${pos}"><rect x="${ox}" y="${SQ.y0}" width="${SQ.w}" height="${SQ.h}"/><path d="${paths.join(' ')}"/></g>`;
  };
  const solSvg = (q, x, label) => `<g class="sol" data-q="${q}"><rect x="${x}" y="${SQ.y0}" width="28" height="${SQ.h}"/><path d="M${x + 4} ${SQ.y0 + SQ.h - 4} L${x + 24} ${SQ.y0 + 4}"/><text class="sl" x="${x + 14}" y="${SQ.y0 + SQ.h + 13}" text-anchor="middle">${label}</text></g>`;
  const valveSvg = (n, ext, ret) => {
    const {x0, y0, w, h} = SQ, by = y0 + h;
    const px = (p) => x0 + SQ[p];
    const exh = (x) => `M${x} ${by} V${by + 6} M${x} ${by + 6} L${x - 4} ${by + 12} H${x + 4} Z`;
    return `
    <div class="vv" data-v="${n}">
      <b>Desviador ${n}</b>
      <svg viewBox="0 0 310 94" width="310" height="94">
        <g class="pair ret">
          ${solSvg(ext, x0 - 28, '14')}${squareSvg('ext', x0)}${squareSvg('ret', x0 + w)}${solSvg(ret, x0 + 2 * w, '12')}
        </g>
        <path class="pt" d="M${px('p4')} ${y0} V${y0 - 10} M${px('p2')} ${y0} V${y0 - 10} M${px('p1')} ${by} V${by + 12} ${exh(px('p5'))} ${exh(px('p3'))}"/>
        <text x="${px('p4')}" y="${y0 - 12}" text-anchor="middle">4</text><text x="${px('p2')}" y="${y0 - 12}" text-anchor="middle">2</text>
        <text x="${px('p5')}" y="${by + 26}" text-anchor="middle">5</text><text x="${px('p1')}" y="${by + 26}" text-anchor="middle">1</text><text x="${px('p3')}" y="${by + 26}" text-anchor="middle">3</text>
        <text class="ql" x="204" y="32">Extender ${ext}</text><text class="ql" x="204" y="54">Retraer ${ret}</text>
      </svg>
    </div>`;
  };
  const valves = panel('valves', 'Válvula 5/2 de cada desviador', `
    <div class="vr">${valveSvg(1, A.D1_EXTEND, A.D1_RETRACT)}${valveSvg(2, A.D2_EXTEND, A.D2_RETRACT)}</div>
    <p class="vf"><b>${bar} bar</b> · F = <b>${Math.round(D.cylForceN)} N</b> por cilindro (P · A, Ø${P.cyl.bore} mm)</p>`);
  const solEls = [...valves.querySelectorAll('.sol')].map((g) => ({g, addr: g.dataset.q}));
  const sqEls = [...valves.querySelectorAll('.vv')].map((v) => ({
    pair: v.querySelector('.pair'), ext: v.querySelector('[data-pos="ext"]'), ret: v.querySelector('[data-pos="ret"]'),
    qe: v.querySelectorAll('.sol')[0].dataset.q, qr: v.querySelectorAll('.sol')[1].dataset.q,
  }));
  const hint = panel('hint', '', 'Ciclo de scan: tocá <b>Paso</b> para avanzar un solo ciclo y ver cómo se leen las entradas, se ejecuta el programa y se escriben las salidas.');

  // ---- I/O LEDs as on the front of the PLC: one row per byte, bits 0 to 7 (names in the tooltip and in E/S)
  const chipEls = new Map();
  const byteRow = (list, prefix) => `<span>${prefix}</span>${list.map((p) => `<i class="chip" data-addr="${p.addr}" title="${p.addr} ${p.sym}: ${p.desc}"><i class="led"></i>${p.addr.slice(-1)}</i>`).join('')}`;
  const leds = panel('leds', 'Entradas y salidas', ['I0', 'I1', 'Q0', 'Q1'].map((b) => `<div class="by">${byteRow([...INPUTS, ...OUTPUTS].filter((p) => p.addr.startsWith(`${b}.`)), b)}</div>`).join(''), side);
  leds.querySelectorAll('.chip').forEach((e) => chipEls.set(e.dataset.addr, e));

  // ---- full I/O mode
  const ioIn = panel('io-in', 'Entradas · clic en una fila: forzar 1 → 0 → libre', `<table><thead><tr><th>Dir.</th><th>Símbolo</th><th>Descripción</th><th>Estado</th><th>F</th></tr></thead><tbody></tbody></table>`);
  const ioOut = panel('io-out', 'Salidas', `<table><tbody></tbody></table>`);
  const ioMtc = panel('io-mtc', 'Memorias, temporizadores y contadores', `<table><tbody></tbody></table>`);
  const rowEls = new Map();
  const ioRow = (p, forcible) => {
    const tr = h(`<table><tbody><tr class="${forcible ? 'frc' : ''}"><td>${p.addr}</td><td>${p.sym}</td><td>${p.desc}</td><td><i class="led"></i></td><td class="fm"></td></tr></tbody></table>`).querySelector('tr');
    rowEls.set(p.addr, tr);
    if (forcible) {
      tr.addEventListener('click', () => {
        const cur = last?.forces?.[p.addr];
        const value = cur === undefined ? true : cur === true ? false : null;
        emit('force', {addr: p.addr, value});
      });
    }
    return tr;
  };
  INPUTS.forEach((p) => ioIn.querySelector('tbody').appendChild(ioRow(p, true)));
  OUTPUTS.forEach((p) => ioOut.querySelector('tbody').appendChild(ioRow(p, false)));
  const mtcEls = [];
  {
    const tb = ioMtc.querySelector('tbody');
    const add = (key, name, desc, kind) => {
      const tr = h(`<table><tbody><tr><td>${key}</td><td>${name}</td><td>${desc}</td><td><i class="led"></i></td><td class="mv"></td></tr></tbody></table>`).querySelector('tr');
      tb.appendChild(tr);
      mtcEls.push({tr, key, kind, led: tr.querySelector('.led'), val: tr.querySelector('.mv')});
    };
    for (const [name, addr] of Object.entries(MEM)) add(addr, name, MEM_DESC[addr], 'M');
    for (const n of T_NAMES) add(n, 'TON', MEM_DESC[n], 'T');
    for (const n of C_NAMES) add(n, 'CTU', MEM_DESC[n], 'C');
  }

  // ---- ladder
  const lad = panel('lad', '', '<div class="scroll"></div>');
  const ladScroll = lad.firstElementChild;
  let rungs = []; // [{root, wire, boxes}]

  const relatedAddrs = () => {
    const set = new Set();
    for (const id of shownRungIds()) {
      const r = LAD_PROGRAM.find((x) => x.id === id);
      const walk = (n) => {
        if (n.s || n.p) (n.s || n.p).forEach(walk);
        else set.add(operandOf(n));
      };
      walk(r.net);
      for (const o of r.out) set.add(o.coil ?? o.set ?? o.reset);
    }
    return set;
  };
  const shownRungIds = () => {
    const list = subsystem ? SUBSYSTEM_RUNGS[subsystem] : 'all';
    return list === 'all' ? LAD_PROGRAM.map((r) => r.id) : list;
  };

  function rebuildLadder() {
    const cfg = LADDER_CFG[mode === 'ladder' ? 'ladder' : 'default'];
    ladScroll.replaceChildren();
    ladScroll.scrollTop = 0;
    const width = mode === 'ladder' ? 1130 : 596;
    rungs = shownRungIds().map((id) => {
      const idx = LAD_PROGRAM.findIndex((r) => r.id === id);
      const built = buildRung(LAD_PROGRAM[idx], idx + 1, cfg, width);
      ladScroll.appendChild(built.root);
      return built;
    });
    const rel = relatedAddrs();
    for (const [addr, el] of chipEls) el.classList.toggle('rel', subsystem !== null && rel.has(addr));
    for (const [addr, el] of rowEls) el.classList.toggle('rel', subsystem !== null && rel.has(addr));
    if (last) update(last);
    if (stepCursor) setStepCursor(stepCursor);
  }

  function setMode(m) {
    if (!MODES.some(([k]) => k === m)) return;
    mode = m;
    root.dataset.mode = m;
    top.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('sel', b.dataset.mode === m));
    rebuildLadder();
  }
  function setSubsystem(name) {
    subsystem = name ?? null;
    root.dataset.sub = subsystem ?? '';
    subs.querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b.dataset.sub === subsystem));
    rebuildLadder();
  }

  // ---------------------------------------------------------------- update (cheap: classes and text only)
  const overview = () => mode === 'default' && !subsystem;
  function paintRung(r, tr, s) {
    for (const w of r.wire) {
      const v = w.src === true || !!tr[w.src];
      if (w.v !== v) {
        w.v = v;
        w.el.classList.toggle('on', v);
      }
    }
    for (const list of r.boxes) {
      for (const d of list) {
        if (d.get) setText(d.el, d.get(s));
        else setCls(d.el, 'on', d.q(s));
      }
    }
  }
  function paintSpot(sp, s) {
    if (spotRung?.id !== sp?.id) {
      const idx = LAD_PROGRAM.findIndex((r) => r.id === sp?.id);
      spotRung = idx < 0 ? null : buildRung(LAD_PROGRAM[idx], idx + 1, LADDER_CFG.default, 606);
      spotBox.replaceChildren(...(spotRung ? [spotRung.root] : []));
    }
    setText(spotText, sp ? SPOTS[sp.id].text : 'Todavía nada: apretá MARCHA y acá vas a ver el segmento que actúa.');
    // still conducting: live flow. Otherwise the flow of the scan in which it fired (a single 10 ms scan, most times)
    const now = s.trace[sp?.id];
    if (spotRung) paintRung(spotRung, now?.[`${sp.id}.net`] ? now : sp.trace, s);
  }
  // The line's state, the cause and the steps, with the control to use next marked on the console.
  let stKey = '';
  let nextOn = null;
  function paintState(s) {
    const d = diagnose(s);
    const key = JSON.stringify(d);
    if (key === stKey) return;
    stKey = key;
    statePnl.dataset.level = d.level;
    root.dataset.level = d.level;
    stTitle.textContent = d.title;
    stCause.textContent = d.cause;
    stSteps.replaceChildren(...d.steps.map((x) => {
      const li = h(`<li class="${x.done ? 'done' : ''}"></li>`);
      li.textContent = x.text;
      return li;
    }));
    if (nextOn !== d.next) {
      nextOn = d.next;
      for (const [k, el] of Object.entries(pbEls)) el.classList.toggle('next', k === d.next);
      clearFaults.classList.toggle('next', d.next === 'faults');
      rt.querySelectorAll('button').forEach((b) => b.classList.toggle('next', d.next === 'chutes'));
    }
  }
  const valueOf = (s, k) => (k === 'T' ? s.T : k === 'C' ? s.C : s.M);
  function update(state) {
    last = state;
    const plc = state.plc ?? state;
    const s = {
      I: state.inputs ?? state.I ?? {},
      Q: state.Q ?? {},
      M: plc.M ?? {},
      T: plc.T ?? {},
      C: plc.C ?? {},
      DB: plc.DB ?? {},
      trace: state.trace ?? {},
      forces: state.forces ?? {},
      faults: state.faults ?? {},
      phase: state.phase ?? state.scanPhase,
      chutes: state.plant?.chutes ?? state.chutes ?? [0, 0, 0],
      buttons: state.plant?.buttons ?? state.buttons ?? {},
      t: state.t ?? 0,
    };
    paintPhases(s.phase);
    setText(scanN[0], String(state.scans ?? Math.round(s.t / 10)));
    setText(scanN[1], (s.t / 1000).toFixed(2).replace('.', ','));
    for (const [k, el] of Object.entries(pbEls)) setCls(el, 'on', !!s.buttons[k]);

    paintState(s);
    for (const f of faultEls) setCls(f.el, 'sel', s.faults[f.key] === f.on);
    if (mode !== 'io') {
      if (!overview()) for (const r of rungs) paintRung(r, s.trace[r.id] ?? {}, s); // the trace is nested: trace[rungId][nodeKey]
    }
    if (mode === 'default' && subsystem === 'desviadores') {
      for (const {g, addr} of solEls) setCls(g, 'on', !!s.Q[addr]);
      for (const v of sqEls) {
        const e = !!s.Q[v.qe], r = !!s.Q[v.qr];
        if (e === r) continue; // bistable: neither (or both) energised keeps the last position
        setCls(v.pair, 'ret', r);
        setCls(v.ext, 'al', e);
        setCls(v.ret, 'al', r);
      }
    }
    if (mode === 'default') {
      for (const [f, cells] of Object.entries(regCells)) {
        const arr = s.DB.DB_Seguimiento?.[f] ?? [];
        cells.forEach((c, i) => setCls(c, 'on', !!arr[i]));
      }
      const db = s.DB.DB_Seguimiento;
      regParts.forEach((e, i) => {
        const kind = !db?.present[i] ? '' : db.metal[i] ? 'metal' : db.red[i] ? 'red' : 'black';
        if (e.dataset.kind !== kind) e.dataset.kind = kind;
      });
      if (!subsystem) paintSpot(state.spot, s);
      for (const p of INPUTS) chipState(p.addr, !!s.I[p.addr], s.forces[p.addr] !== undefined);
      for (const p of OUTPUTS) chipState(p.addr, !!s.Q[p.addr], false);
      for (const n of T_NAMES) {
        const t = s.T[n];
        if (!t) continue;
        const row = rtRows[n];
        row.querySelector('s').style.width = `${(100 * t.et) / t.pt}%`;
        setCls(row, 'on', !!t.in);
        setText(row.querySelector('b'), `${t.et}/${t.pt} ms`);
      }
      C_NAMES.forEach((n) => {
        const c = s.C[n];
        if (!c) return;
        const row = rtRows[n];
        row.querySelector('s').style.width = `${Math.min(100, (100 * c.cv) / c.pv)}%`;
        setCls(row, 'on', !!c.q);
        setText(row.querySelector('b'), `${c.cv}/${c.pv}`);
      });
      const fo = Object.entries(s.forces).map(([a, v]) => `${a} = ${v ? 1 : 0}`);
      setText(forceLine, fo.length ? `Entradas forzadas: ${fo.join(', ')}` : '');
      setCls(forceLine, 'warn', fo.length > 0);
    } else if (mode === 'io') {
      for (const p of INPUTS) rowState(p.addr, !!s.I[p.addr], s.forces[p.addr] !== undefined);
      for (const p of OUTPUTS) rowState(p.addr, !!s.Q[p.addr], false);
      for (const m of mtcEls) {
        const v = valueOf(s, m.kind)[m.key];
        if (m.kind === 'M') setCls(m.led, 'on', !!v);
        else if (v) {
          setCls(m.led, 'on', !!v.q);
          setText(m.val, m.kind === 'T' ? `${v.et}/${v.pt} ms` : `${v.cv}/${v.pv}`);
        }
      }
    }
  }
  function chipState(addr, on, forced) {
    const e = chipEls.get(addr);
    setCls(e, 'on', on);
    setCls(e, 'forced', forced);
  }
  function rowState(addr, on, forced) {
    const e = rowEls.get(addr);
    setCls(e, 'on', on);
    setCls(e, 'forced', forced);
    setText(e.querySelector('.fm'), forced ? 'F' : '');
  }

  // Paso animation: lights one scan phase on the strip and marks one visible rung with the accent cursor.
  function setStepCursor(cur) {
    stepCursor = cur ?? null;
    for (const r of rungs) setCls(r.root, 'cur', stepCursor?.phase === 'exec' && r.id === stepCursor.rungId);
    const el = stepCursor?.phase === 'exec' ? rungs.find((r) => r.id === stepCursor.rungId)?.root : null;
    if (el) {
      const top = el.offsetTop - ladScroll.offsetTop;
      if (top < ladScroll.scrollTop || top + el.offsetHeight > ladScroll.scrollTop + ladScroll.clientHeight) ladScroll.scrollTop = top;
    }
    paintPhases(last?.phase ?? last?.scanPhase);
  }
  // A running PLC cycles read -> execute -> write far faster than the eye: while it runs freely all three phases
  // stay lit (the loop never stops). Paso, or a pause, shows the one phase the scan is in.
  function paintPhases(simPhase) {
    const free = !stepCursor && !paused;
    for (const p of phEls) setCls(p, 'on', free || p.dataset.ph === (stepCursor ? stepCursor.phase : simPhase));
  }
  function setPaused(v) {
    paused = !!v;
    pauseBtn.textContent = paused ? 'Reanudar' : 'Pausa';
    pauseBtn.classList.toggle('sel', paused);
    paintPhases(last?.phase ?? last?.scanPhase);
  }

  setMode('default');
  return {
    update,
    setStepCursor,
    setPaused,
    rungIds: shownRungIds,
    setMode,
    setSubsystem,
    on(ev, fn) {
      (handlers[ev] ??= []).push(fn);
    },
  };
}
