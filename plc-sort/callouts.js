// Callout labels with leader lines for the default view: short Spanish names pinned to the main parts of the 3D
// station through station.anchors projected by the stage camera. The layout is a pure function of the projected
// anchors (layoutCallouts, tested without a DOM); createCallouts only paints its result.
import {CALLOUT} from './params.js';

// What gets a label: [anchor key in station.anchors, text]. Order is priority: earlier labels win a crowded spot.
export const CALLOUT_ITEMS = [
  ['sensorS1', 'S1 capacitivo'],
  ['sensorS2', 'S2 inductivo'],
  ['sensorS3', 'S3 óptico'],
  ['diverter1', 'Desviador 1'],
  ['diverter2', 'Desviador 2'],
  ['encoder', 'Encoder'],
  ['chute1', 'Rampa 1'],
  ['chute2', 'Rampa 2'],
  ['chute3', 'Rampa 3'],
];

const hits = (r, q, pad) => r.x < q.x + q.w + pad && q.x < r.x + r.w + pad && r.y < q.y + q.h + pad && q.y < r.y + r.h + pad;
const inside = (r, p, pad) => p.x > r.x - pad && p.x < r.x + r.w + pad && p.y > r.y - pad && p.y < r.y + r.h + pad;

// items: [{key, text, x, y}] with (x, y) the projected anchor in layout px, or null when it is behind the camera.
// Returns [{key, text, rect: {x, y, w, h}, from: [ax, ay], to: [lx, ly]}] for the labels that found room; the others
// are left out. A label never overlaps another label or an obstacle, never covers any anchor (the part it names
// included), stays inside the free region and its leader never crosses another label.
// obstacles: [{x, y, w, h}] screen rects of the station parts. A label never overlaps one (with cfg.gap): labels only sit
// on empty background, so besides the radial search around the anchor there is a scan of the whole free region
// (nearest legal spot first), which also finds the margins left and right of the station.
export function layoutCallouts(items, cfg = CALLOUT, obstacles = []) {
  const {region, gap} = cfg;
  const live = items.filter((it) => it.x != null);
  const pts = live.map((it) => ({x: it.x, y: it.y}));
  const cx = pts.reduce((a, p) => a + p.x, 0) / (pts.length || 1);
  const cy = pts.reduce((a, p) => a + p.y, 0) / (pts.length || 1);
  const box = {x: region.x0, y: region.y0, w: region.x1 - region.x0, h: region.y1 - region.y0};
  const placed = [];
  for (const it of live) {
    if (!inside(box, it, 0)) continue; // the part itself is outside the free area: nothing to point at
    const w = it.text.length * cfg.charW + cfg.padX;
    const h = cfg.h;
    let ux = it.x - cx;
    let uy = it.y - cy;
    const n = Math.hypot(ux, uy) || 1;
    ux /= n;
    uy /= n;
    // a candidate rect is legal when it is inside the region, clear of labels, obstacles and anchors, with a leader
    // that crosses no other label
    const legal = (r) => {
      if (r.x < box.x || r.y < box.y || r.x + r.w > box.x + box.w || r.y + r.h > box.y + box.h) return null;
      if (placed.some((p) => hits(r, p.rect, gap))) return null;
      if (obstacles.some((o) => hits(r, o, gap))) return null;
      if (pts.some((p) => inside(r, p, gap))) return null;
      const to = [Math.min(r.x + r.w, Math.max(r.x, it.x)), Math.min(r.y + r.h, Math.max(r.y, it.y))];
      for (let k = 1; k < 12; k++) {
        const q = {x: to[0] + ((it.x - to[0]) * k) / 12, y: to[1] + ((it.y - to[1]) * k) / 12};
        if (placed.some((p) => inside(p.rect, q, 0))) return null;
      }
      return to;
    };
    let best = null;
    const accept = (r) => {
      const to = legal(r);
      if (!to) return false;
      best = {key: it.key, text: it.text, rect: r, from: [it.x, it.y], to};
      return true;
    };
    search: for (const d of cfg.dists) {
      for (const turn of cfg.turns) {
        const c = Math.cos(turn);
        const s = Math.sin(turn);
        const dx = ux * c - uy * s;
        const dy = ux * s + uy * c;
        if (accept({x: it.x + dx * d + dx * (w / 2) - w / 2, y: it.y + dy * d + dy * (h / 2) - h / 2, w, h})) break search;
      }
    }
    if (!best && cfg.scanStep) {
      const cand = [];
      for (let y = box.y; y + h <= box.y + box.h; y += cfg.scanStep) {
        for (let x = box.x; x + w <= box.x + box.w; x += cfg.scanStep) {
          const to = [Math.min(x + w, Math.max(x, it.x)), Math.min(y + h, Math.max(y, it.y))];
          const dist = Math.hypot(to[0] - it.x, to[1] - it.y);
          if (dist <= cfg.maxLeader) cand.push({x, y, dist});
        }
      }
      cand.sort((a, b) => a.dist - b.dist || a.y - b.y || a.x - b.x);
      for (const c of cand) if (accept({x: c.x, y: c.y, w, h})) break;
    }
    if (best) placed.push(best);
  }
  return placed;
}

// DOM layer inside the 1600 x 900 overlay `parent`. project(v) -> [x, y] in layout px or null.
// obstacles() -> [{x, y, w, h}] projected station parts, read when the layout is redone.
export function createCallouts(parent, anchors, project, obstacles = () => []) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'co-svg');
  svg.setAttribute('width', '1600');
  svg.setAttribute('height', '900');
  parent.appendChild(svg);
  const els = CALLOUT_ITEMS.map(([key, text]) => {
    const label = document.createElement('div');
    label.className = 'co';
    label.textContent = text;
    label.style.display = 'none';
    parent.appendChild(label);
    const line = document.createElementNS(NS, 'line');
    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('r', '3.5');
    line.style.display = dot.style.display = 'none';
    svg.append(line, dot);
    return {key, text, label, line, dot};
  });
  let shown = '';
  return {
    // show: whether the default view is on; poseKey: changes whenever the camera moves
    update(show, poseKey) {
      const key = show ? poseKey : '';
      if (key === shown) return;
      shown = key;
      const laid = show
        ? layoutCallouts(els.map((e) => {
          const p = project(anchors[e.key]);
          return {key: e.key, text: e.text, x: p?.[0] ?? null, y: p?.[1] ?? null};
        }), CALLOUT, obstacles())
        : [];
      const byKey = new Map(laid.map((l) => [l.key, l]));
      for (const e of els) {
        const l = byKey.get(e.key);
        const d = l ? '' : 'none';
        e.label.style.display = e.line.style.display = e.dot.style.display = d;
        if (!l) continue;
        e.label.style.left = `${l.rect.x.toFixed(1)}px`;
        e.label.style.top = `${l.rect.y.toFixed(1)}px`;
        e.label.style.width = `${l.rect.w.toFixed(1)}px`;
        e.line.setAttribute('x1', l.to[0].toFixed(1));
        e.line.setAttribute('y1', l.to[1].toFixed(1));
        e.line.setAttribute('x2', l.from[0].toFixed(1));
        e.line.setAttribute('y2', l.from[1].toFixed(1));
        e.dot.setAttribute('cx', l.from[0].toFixed(1));
        e.dot.setAttribute('cy', l.from[1].toFixed(1));
      }
    },
    invalidate() {
      shown = '';
    },
  };
}
