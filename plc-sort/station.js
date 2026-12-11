// The sorting station, built from code and posed from the simulation state.
//
// Reference proportions (didactic bench-top sorting stations, no brand): a 20 x 20 aluminium T-slot frame about
// 110 mm to the belt; a 60 mm belt about 6 times as long as it is wide, with the encoder drum at the feed end;
// a vertical tube magazine beside the belt start with a pusher cylinder behind it; a sensor gantry just after the
// feed (three sensors reading the same cell: capacitive from the side, inductive and optical from above); two
// double-acting cylinders on the back side with flat paddles that sweep parts into slanted chutes on the front side;
// a third chute at the end of the belt; a valve island on a cross member behind the cylinders; a small pushbutton
// box with three lamps on its own post at the front.
//
// Units: the station is built in mm inside a group scaled 0.001, so world space is metres. Axes: x along the belt
// (sim x), y up, z across the belt (sim y). The cylinders, magazine and motor are on -z; chutes, the encoder and the
// pushbutton box on +z. Every dimension comes from P and G (params.js). anchors are world-space (metres).
//
// update(state) takes a Sim (state.plant, state.inputs, state.Q) or a Frame (state.parts, state.cyl, state.I, ...).
import * as THREE from 'three';
import {ADDR as A} from './io.js';
import {G, P} from './params.js';

const V3 = THREE.Vector3;
const HALF = P.part.d / 2;
const HB = G.beltTop;
const L = P.belt.length;
const ACCENT = '#e3562a';
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
const TAN = Math.tan(G.chute.slope);
const SIN = Math.sin(G.chute.slope);
const COS = Math.cos(G.chute.slope);
const SUBS = ['arranque', 'alimentador', 'sensores', 'memoria', 'desviadores', 'contadores', 'scan'];
// which subsystems each part state belongs to when one is isolated
const PART_SUBS = {
  magazine: ['alimentador'],
  belt: ['alimentador', 'sensores', 'memoria', 'desviadores'],
  falling: ['desviadores', 'contadores'],
  chute: ['contadores'],
};

const std = (color, o = {}) => new THREE.MeshStandardMaterial({color, roughness: 0.5, metalness: 0, ...o});
const MAT = {
  alu: std('#a7adb3', {metalness: 0.9, roughness: 0.5, envMapIntensity: 0.6}),
  aluDark: std('#7d848b', {metalness: 0.85, roughness: 0.55, envMapIntensity: 0.6}),
  plate: std('#9aa2aa', {metalness: 0.5, roughness: 0.6, envMapIntensity: 0.5}),
  steel: std('#cfd3d7', {metalness: 1, roughness: 0.4, envMapIntensity: 0.7}),
  dark: std('#2b2f35', {roughness: 0.55}),
  belt: std('#6c727a', {roughness: 0.85}),
  beltBack: std('#464b52', {roughness: 0.9}),
  tube: std('#2f4a68', {roughness: 0.45}),
  sensor: std('#c9ccd0', {metalness: 0.8, roughness: 0.45, envMapIntensity: 0.6}),
  cap: std('#2f4a68', {roughness: 0.5}),
  metalPart: std('#b4bac0', {metalness: 1, roughness: 0.5, envMapIntensity: 0.4}),
  redPart: std('#c2161d', {roughness: 0.4}),
  blackPart: std('#202226', {roughness: 0.42}),
  ledOff: std('#555a52', {roughness: 0.5}),
  ledOn: std(ACCENT, {emissive: ACCENT, emissiveIntensity: 0.9, roughness: 0.4}),
  chamberOn: new THREE.MeshStandardMaterial({color: ACCENT, transparent: true, opacity: 0.55, roughness: 0.6, depthWrite: false, side: THREE.DoubleSide}),
  chamberOff: new THREE.MeshStandardMaterial({color: '#9fb4c4', transparent: true, opacity: 0.35, roughness: 0.6, depthWrite: false, side: THREE.DoubleSide}),
  chamberHold: new THREE.MeshStandardMaterial({color: '#d9c58a', transparent: true, opacity: 0.45, roughness: 0.6, depthWrite: false, side: THREE.DoubleSide}),
  barrelCut: std('#a7adb3', {metalness: 0.9, roughness: 0.5, envMapIntensity: 0.6, side: THREE.DoubleSide}),
};
const GHOST = new THREE.MeshStandardMaterial({color: '#cfd2d6', transparent: true, opacity: 0.14, roughness: 1, depthWrite: false});
const PART_MAT = {metal: MAT.metalPart, red: MAT.redPart, black: MAT.blackPart};
const LAMPS = {
  green: {on: std('#27b24a', {emissive: '#27b24a', emissiveIntensity: 0.9}), off: std('#2c5a38')},
  red: {on: std('#e0302a', {emissive: '#e0302a', emissiveIntensity: 0.9}), off: std('#6a2a28')},
  amber: {on: std('#f0a21c', {emissive: '#f0a21c', emissiveIntensity: 0.9}), off: std('#6e5420')},
};

// 20 x 20 T-slot section, extruded 1 mm long and centred on its length: scale z to the bar length
function profileGeometry() {
  const h = G.profile / 2;
  const side = [[-h, -h], [-3.5, -h], [-3.5, -h + 5], [3.5, -h + 5], [3.5, -h]];
  const pts = [];
  for (let k = 0; k < 4; k++) {
    const c = Math.cos((k * Math.PI) / 2);
    const s = Math.sin((k * Math.PI) / 2);
    for (const [x, y] of side) pts.push(new THREE.Vector2(x * c - y * s, x * s + y * c));
  }
  const shape = new THREE.Shape(pts);
  const hole = new THREE.Path();
  hole.absarc(0, 0, 2.6, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, {depth: 1, bevelEnabled: false});
  g.translate(0, 0, -0.5);
  return g;
}

export function createStation(scene) {
  const root = new THREE.Group();
  root.scale.setScalar(0.001);
  scene.add(root);
  const meshes = [];
  const PROFILE = profileGeometry();
  const mm = (x, y, z) => new V3(x * 0.001, y * 0.001, z * 0.001);

  // ----------------------------------------------------------------------------------------------- helpers
  const put = (geo, mat, sub, parent = root, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    m.userData = {sub, base: mat, ghost: false, shadow};
    parent.add(m);
    meshes.push(m);
    return m;
  };
  const box = (w, h, d, x, y, z, mat, sub, parent) => {
    const m = put(new THREE.BoxGeometry(w, h, d), mat, sub, parent);
    m.position.set(x, y, z);
    return m;
  };
  // cylinder along 'x' | 'y' | 'z'
  const cyl = (r, len, axis, x, y, z, mat, sub, parent, seg = 28) => {
    const m = put(new THREE.CylinderGeometry(r, r, len, seg), mat, sub, parent);
    if (axis === 'z') m.rotation.x = Math.PI / 2;
    else if (axis === 'x') m.rotation.z = Math.PI / 2;
    m.position.set(x, y, z);
    return m;
  };
  // aluminium section from a centre point, along an axis
  const bar = (axis, x, y, z, len, sub = 'base', mat = MAT.alu, parent) => {
    const m = put(PROFILE, mat, sub, parent);
    m.scale.z = len;
    if (axis === 'x') m.rotation.y = Math.PI / 2;
    else if (axis === 'y') m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    return m;
  };
  const setBase = (m, mat) => {
    m.userData.base = mat;
    if (!m.userData.ghost) m.material = mat;
  };
  const led = (x, y, z, sub, parent, r = 2.4) => {
    const m = put(new THREE.SphereGeometry(r, 14, 10), MAT.ledOff, sub, parent, false);
    m.position.set(x, y, z);
    return m;
  };
  const lightLed = (m, on) => setBase(m, on ? MAT.ledOn : MAT.ledOff);

  // --------------------------------------------------------------------------------------------- frame + belt
  const railY = HB - G.railDrop - G.profile / 2;
  const legTop = railY - G.profile / 2;
  const railLen = G.railX[1] - G.railX[0];
  const railMid = (G.railX[0] + G.railX[1]) / 2;
  for (const sz of [-1, 1]) {
    bar('x', railMid, railY, sz * G.railZ, railLen);
    for (const lx of G.legX) {
      bar('y', lx, legTop / 2, sz * G.railZ, legTop);
      box(30, 4, 30, lx, 2, sz * G.railZ, MAT.dark, 'base');
    }
    bar('x', (G.legX[0] + G.legX[1]) / 2, 30, sz * G.railZ, G.legX[1] - G.legX[0]);
  }
  for (const lx of G.legX) bar('z', lx, 30, 0, 2 * G.railZ - G.profile);

  // belt: a slab with a scrolling rib texture, drums at both ends, a darker return run underneath
  const beltTex = (() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#6c727a';
    g.fillRect(0, 0, 128, 64);
    g.fillStyle = '#4d5259';
    g.fillRect(0, 0, 14, 64);
    g.fillStyle = '#868d95';
    g.fillRect(14, 0, 6, 64);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(L / P.encoderPitch, 1);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  })();
  const beltTopMat = std('#ffffff', {roughness: 0.85});
  beltTopMat.map = beltTex;
  const slab = put(new THREE.BoxGeometry(L, G.beltThick, P.beltWidth), [MAT.belt, MAT.belt, beltTopMat, MAT.beltBack, MAT.belt, MAT.belt], 'base');
  slab.position.set(L / 2, HB - G.beltThick / 2, 0);
  slab.userData.base = slab.material;
  const drumR = G.rollerR - G.beltThick;
  const drumY = HB - G.rollerR;
  for (const dx of [G.rollerR, L - G.rollerR]) cyl(drumR, P.beltWidth - 2, 'z', dx, drumY, 0, MAT.beltBack, 'base');
  box(L - 2 * G.rollerR, 2, P.beltWidth - 2, L / 2, drumY - drumR + 1, 0, MAT.beltBack, 'base');

  // motor at the exit drum (-z side); lit when Q0.0
  const mX = L - G.rollerR;
  cyl(4, 60, 'z', mX, drumY, -22, MAT.steel, 'base');
  cyl(26, 55, 'z', mX, drumY, -80, MAT.aluDark, 'base');
  box(30, 14, 26, mX, drumY + 30, -80, MAT.dark, 'base');
  const motorLed = led(mX, drumY + 39, -72, 'base', root, 3);

  // ------------------------------------------------------------------------------------ encoder (feed-end drum)
  const encSub = 'memoria';
  const encX = G.rollerR;
  const encZ = G.encoderZ + 1;
  cyl(4, 30, 'z', encX, drumY, 45, MAT.steel, encSub);
  box(26, 26, 5, encX, drumY, G.railZ + G.profile / 2 + 2.5, MAT.aluDark, encSub);
  const disc = new THREE.Group();
  disc.position.set(encX, drumY, encZ);
  root.add(disc);
  {
    const R = G.rollerR;
    const shape = new THREE.Shape();
    shape.absarc(0, 0, R, 0, Math.PI * 2, false);
    const sw = (0.5 * (2 * Math.PI) / G.encoderSlots) * (R - 4);
    for (let k = 0; k < G.encoderSlots; k++) {
      const a = (k * 2 * Math.PI) / G.encoderSlots + Math.PI / G.encoderSlots / 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const r0 = R - 10;
      const r1 = R - 2;
      const pts = [[r0, -sw / 2], [r1, -sw / 2], [r1, sw / 2], [r0, sw / 2]].map(([u, v]) => new THREE.Vector2(u * c - v * s, u * s + v * c));
      shape.holes.push(new THREE.Path(pts));
    }
    const geo = new THREE.ExtrudeGeometry(shape, {depth: 2, bevelEnabled: false});
    geo.translate(0, 0, -1);
    put(geo, MAT.dark, encSub, disc);
    cyl(5, 6, 'z', 0, 0, 0, MAT.steel, encSub, disc);
  }
  // fork sensor straddling the disc rim at -x
  const fork = new THREE.Group();
  fork.position.set(encX - G.rollerR, drumY, encZ);
  root.add(fork);
  box(12, 14, 10, -10, 0, 0, MAT.cap, encSub, fork);
  box(16, 12, 1.5, -2, 0, -3.25, MAT.cap, encSub, fork);
  box(16, 12, 1.5, -2, 0, 3.25, MAT.cap, encSub, fork);
  const encLed = led(-10, 9, 0, encSub, fork, 2.2);

  // ------------------------------------------------------------------------------------------------- magazine
  const MG = G.magazine;
  const aliSub = 'alimentador';
  box(52, 6, 46, MG.x, HB - 3, MG.z, MAT.plate, aliSub);
  for (const sx of [-1, 1]) {
    cyl(MG.postR, MG.height, 'y', MG.x + sx * (HALF + MG.clear), HB + MG.height / 2, MG.z, MAT.alu, aliSub, root, 12);
  }
  box(2 * (HALF + MG.clear) + 6, 5, 5, MG.x, HB + MG.height, MG.z - 10, MAT.alu, aliSub);
  box(5, 5, 24, MG.x - (HALF + MG.clear), HB + MG.height, MG.z - 10, MAT.alu, aliSub);
  box(5, 5, 24, MG.x + (HALF + MG.clear), HB + MG.height, MG.z - 10, MAT.alu, aliSub);
  // the plate keeps the next part from sliding off before the pusher moves it
  box(2 * (HALF + MG.clear), 12, 3, MG.x, HB + 6, MG.z - HALF - G.pusher.t - 6, MAT.aluDark, aliSub);
  // magazine-not-empty sensor (I0.7) on the right post
  const magLed = led(MG.x + HALF + MG.clear + 5, HB + 12, MG.z + 4, aliSub, root, 2.4);

  // ------------------------------------------------------------------------------------------ cylinders
  // A cylinder along z. Its front cap is at z = zc; the plate (pusher/paddle) back face is rodExp ahead of it at rest.
  const CY = G.cyl;
  function buildCylinder({x, zc, axisY, plate, sub, double}) {
    const grp = new THREE.Group();
    grp.position.set(x, axisY, 0);
    root.add(grp);
    const zr = zc - CY.len + CY.cap; // inner face of the rear cap
    const zf = zc - CY.cap; // inner face of the front cap
    const bodyLen = zf - zr;
    const mid = (zr + zf) / 2;
    const full = cyl(CY.r, bodyLen, 'z', 0, 0, mid, MAT.alu, sub, grp, 36);
    const halfGeo = new THREE.CylinderGeometry(CY.r, CY.r, bodyLen, 36, 1, true, -Math.PI / 2, Math.PI);
    const half = put(halfGeo, MAT.barrelCut, sub, grp);
    half.rotation.x = Math.PI / 2;
    half.position.set(0, 0, mid);
    half.visible = false;
    cyl(CY.capR, CY.cap, 'z', 0, 0, zc - CY.cap / 2, MAT.aluDark, sub, grp, 36);
    cyl(CY.capR, CY.cap, 'z', 0, 0, zc - CY.len + CY.cap / 2, MAT.aluDark, sub, grp, 36);
    // moving assembly: piston, rod, plate; offset by stroke * pos
    const mover = new THREE.Group();
    grp.add(mover);
    const zp = zr + CY.pistonLead;
    const rodBack = zp;
    const plateBack = zc + CY.rodExp;
    cyl(CY.r - 1, CY.pistonT, 'z', 0, 0, zp, MAT.steel, sub, mover, 28);
    cyl(CY.rodR, plateBack - rodBack, 'z', 0, 0, (plateBack + rodBack) / 2, MAT.steel, sub, mover, 16);
    box(plate.w, plate.h, plate.t, 0, plate.lift + plate.h / 2 - (axisY - HB), plateBack + plate.t / 2, MAT.aluDark, sub, mover);
    // chambers (visible only in the cutaway): rear and front, resized with the piston
    const chGeo = new THREE.CylinderGeometry(CY.r - 1.5, CY.r - 1.5, 1, 28, 1, false, -Math.PI / 2, Math.PI);
    const rear = put(chGeo, MAT.chamberOff, sub, grp, false);
    const front = put(chGeo, MAT.chamberOff, sub, grp, false);
    for (const c of [rear, front]) {
      c.rotation.x = Math.PI / 2;
      c.visible = false;
    }
    // reed switches (retracted / extended): a block on top of the barrel with an LED
    const reeds = [zp, zp + P.cyl.stroke].map((z) => {
      box(8, 5, 12, 0, CY.r + 2.5, z, MAT.dark, sub, grp);
      return led(0, CY.r + 6.2, z, sub, grp, 2);
    });
    // port nipples
    cyl(2.6, 5, 'y', 0, CY.capR + 2, zc - CY.len + CY.cap / 2, MAT.dark, sub, grp, 10);
    if (double) cyl(2.6, 5, 'y', 0, CY.capR + 2, zc - CY.cap / 2, MAT.dark, sub, grp, 10);
    // saddles down to the outrigger
    const outTop = HB - G.railDrop;
    const hs = axisY - CY.r - outTop;
    for (const z of [zc - CY.len + 18, zc - 26]) box(24, hs, 20, 0, outTop + hs / 2 - axisY, z, MAT.aluDark, sub, grp);
    let cut = false;
    return {
      grp,
      reeds,
      setPos(p) {
        mover.position.z = P.cyl.stroke * p;
        const pz = zp + P.cyl.stroke * p;
        const rl = pz - CY.pistonT / 2 - zr;
        const fl = zf - (pz + CY.pistonT / 2);
        rear.scale.y = Math.max(rl, 0.01);
        rear.position.set(0, 0, zr + rl / 2);
        front.scale.y = Math.max(fl, 0.01);
        front.position.set(0, 0, zf - fl / 2);
      },
      // rearP / frontP: 'on' | 'off' | 'hold'
      setPressure(rearP, frontP) {
        const m = {on: MAT.chamberOn, off: MAT.chamberOff, hold: MAT.chamberHold};
        rear.userData.base = m[rearP];
        front.userData.base = m[frontP];
        for (const c of [rear, front]) if (!c.userData.ghost) c.material = c.userData.base;
      },
      setCut(b) {
        cut = b;
        full.visible = !b;
        half.visible = b;
        rear.visible = b;
        front.visible = b;
      },
      get cut() {
        return cut;
      },
      double,
    };
  }
  const axisDiv = HB + G.paddle.lift + G.paddle.h / 2;
  const zcDiv = G.face0 - G.paddle.t - CY.rodExp;
  const zcEj = G.magazine.z - HALF - G.pusher.t - CY.rodExp;
  const axisEj = HB + G.pusher.lift + G.pusher.h / 2;
  const cylEj = buildCylinder({x: MG.x, zc: zcEj, axisY: axisEj, plate: {...G.pusher}, sub: 'alimentador', double: false});
  const cylD1 = buildCylinder({x: P.div1X, zc: zcDiv, axisY: axisDiv, plate: {...G.paddle}, sub: 'desviadores', double: true});
  const cylD2 = buildCylinder({x: P.div2X, zc: zcDiv, axisY: axisDiv, plate: {...G.paddle}, sub: 'desviadores', double: true});
  const cylinders = {ejector: cylEj, d1: cylD1, d2: cylD2};
  // outriggers from the frame to the cross member behind the cylinders
  const outLen = -(G.railZ + G.profile / 2) - (G.braceZ + G.profile / 2);
  for (const [x, sub] of [[MG.x, aliSub], [P.div1X, 'desviadores'], [P.div2X, 'desviadores']]) {
    bar('z', x, railY, -(G.railZ + G.profile / 2) - outLen / 2, outLen, sub);
  }
  bar('x', (MG.x + P.div2X) / 2 + 5, railY, G.braceZ, P.div2X - MG.x + 2 * G.profile, 'desviadores');

  // -------------------------------------------------------------------------------------------- valve island
  const V = G.valve;
  const vTop = HB - G.railDrop;
  const coilLeds = [];
  const slices = [[0, 0], [1, 2], [3, 4]];
  const vSub = ['alimentador', 'desviadores', 'desviadores'];
  slices.forEach(([a, b], i) => {
    const x0 = V.x0 + a * V.pitch - V.pitch / 2;
    const x1 = V.x0 + b * V.pitch + V.pitch / 2;
    box(x1 - x0 - 1, V.h - 10, V.d, (x0 + x1) / 2, vTop + (V.h - 10) / 2, G.braceZ, MAT.dark, vSub[i]);
    box(x1 - x0 - 1, 4, V.d - 6, (x0 + x1) / 2, vTop + V.h - 10 + 2, G.braceZ, MAT.alu, vSub[i]);
  });
  const coilSubs = ['alimentador', 'desviadores', 'desviadores', 'desviadores', 'desviadores'];
  for (let k = 0; k < 5; k++) {
    const cx = V.x0 + k * V.pitch;
    box(14, 12, 14, cx, vTop + V.h - 4 + 6, G.braceZ, MAT.cap, coilSubs[k]);
    coilLeds.push(led(cx, vTop + V.h + 8.4, G.braceZ + 3, coilSubs[k], root, 2.4));
    // front port nipple
    cyl(2.6, 6, 'z', cx, vTop + 8, G.braceZ + V.d / 2 + 3, MAT.alu, coilSubs[k], root, 10);
  }
  // tubes: port k -> cylinder port. [port index, cylinder x, target z, target y, lift, sub]
  const portTop = (axisY) => axisY + CY.capR + 4.5;
  const tubes = [
    [0, MG.x, zcEj - CY.len + CY.cap / 2, portTop(axisEj), 44, 'alimentador'],
    [1, P.div1X, zcDiv - CY.len + CY.cap / 2, portTop(axisDiv), 46, 'desviadores'],
    [2, P.div1X, zcDiv - CY.cap / 2, portTop(axisDiv), 52, 'desviadores'],
    [3, P.div2X, zcDiv - CY.len + CY.cap / 2, portTop(axisDiv), 58, 'desviadores'],
    [4, P.div2X, zcDiv - CY.cap / 2, portTop(axisDiv), 64, 'desviadores'],
  ];
  for (const [k, cx, tz, ty, lift, sub] of tubes) {
    const px = V.x0 + k * V.pitch;
    const a = new V3(px, vTop + 8, G.braceZ + V.d / 2 + 6);
    const yh = HB + lift;
    const pts = [a, new V3(px, vTop + 8, a.z + 4), new V3(px, yh, a.z + 12), new V3((px + cx) / 2, yh, (a.z + tz) / 2), new V3(cx, yh, tz + (tz > a.z ? -8 : 8)), new V3(cx, ty + 10, tz), new V3(cx, ty, tz)];
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 64, 1.8, 8, false);
    put(geo, MAT.tube, sub, root, false);
  }

  // ----------------------------------------------------------------------------------------------- chutes
  const CH = G.chute;
  const chuteLen = CH.perLayer * CH.pitch + 28;
  function buildChute(k, sub) {
    const grp = new THREE.Group();
    root.add(grp);
    const alongX = k === 3;
    if (alongX) {
      grp.position.set(L, 0, 0);
      grp.rotation.y = Math.PI / 2;
    } else {
      grp.position.set(k === 1 ? P.div1X : P.div2X, 0, 0);
    }
    const flat = alongX ? 0 : CH.flatTo - CH.start;
    const hinge = alongX ? 0 : CH.flatTo;
    if (flat > 0) {
      box(CH.w, CH.plate, flat, 0, HB - 3 - CH.plate / 2, CH.start + flat / 2, MAT.plate, sub, grp);
      for (const s of [-1, 1]) box(CH.wall, CH.wallH, flat, s * (CH.w / 2 - CH.wall / 2), HB - 3 + CH.wallH / 2, CH.start + flat / 2, MAT.plate, sub, grp);
    }
    const slope = new THREE.Group();
    slope.position.set(0, HB - 3, hinge);
    slope.rotation.x = G.chute.slope;
    grp.add(slope);
    box(CH.w, CH.plate, chuteLen, 0, -CH.plate / 2, chuteLen / 2, MAT.plate, sub, slope);
    for (const s of [-1, 1]) box(CH.wall, CH.wallH, chuteLen, s * (CH.w / 2 - CH.wall / 2), CH.wallH / 2, chuteLen / 2, MAT.plate, sub, slope);
    box(CH.w, CH.wallH, CH.wall, 0, CH.wallH / 2, chuteLen - CH.wall / 2, MAT.plate, sub, slope);
    // two posts to the floor
    for (const f of [0.35, 0.97]) {
      const zl = chuteLen * f;
      const yTop = HB - 3 - zl * SIN - CH.plate / COS;
      for (const s of [-1, 1]) bar('y', s * (CH.w / 2 - 8), yTop / 2, hinge + zl * COS, yTop, sub, MAT.aluDark, grp);
    }
  }
  [1, 2, 3].forEach((k) => buildChute(k, 'contadores'));

  // -------------------------------------------------------------------------------------------- sensor gantry
  const senSub = 'sensores';
  const gx = G.sensorGantryX;
  const gTop = HB + 95;
  for (const sz of [-1, 1]) bar('y', gx, gTop / 2, sz * G.sensorGantryZ, gTop, senSub);
  bar('z', gx, gTop - G.profile / 2, 0, 2 * G.sensorGantryZ + G.profile, senSub);
  box(30, 4, 30, gx, 2, -G.sensorGantryZ, MAT.dark, senSub);
  box(30, 4, 30, gx, 2, G.sensorGantryZ, MAT.dark, senSub);
  const sensorLed = {};
  // vertical sensors hanging from the crossbar: inductive (S2), optical (S3)
  const hang = (sx, key, tint) => {
    const yFace = HB + 40;
    const yTopS = gTop - G.profile;
    cyl(6, yTopS - yFace, 'y', sx, (yTopS + yFace) / 2, 0, MAT.sensor, senSub, root, 20);
    cyl(6.4, 8, 'y', sx, yFace + 4, 0, tint, senSub, root, 20);
    cyl(1.6, 8, 'y', sx, yTopS + 4, 0, MAT.dark, senSub, root, 8);
    sensorLed[key] = led(sx, yFace + 18, 6.2, senSub, root, 2.2);
  };
  hang(gx - 8, A.S2_METAL, MAT.cap);
  hang(gx + 8, A.S3_RED, MAT.redPart);
  // side sensor (S1, capacitive) on the +z upright, pointing at the belt
  {
    const zBack = G.sensorGantryZ - G.profile / 2;
    const zFace = P.beltWidth / 2 + 4;
    cyl(9, zBack - zFace, 'z', gx, HB + 12, (zBack + zFace) / 2, MAT.sensor, senSub, root, 24);
    cyl(9.4, 8, 'z', gx, HB + 12, zFace + 4, MAT.cap, senSub, root, 24);
    sensorLed[A.S1_PRESENT] = led(gx, HB + 12 + 11, zBack - 8, senSub, root, 2.4);
  }
  // exit sensor, on its own upright at the belt end
  {
    const ex = P.exitX - 5;
    const ez = G.railZ + G.profile / 2 + 14;
    bar('y', ex, (HB + 30) / 2, ez + 6, HB + 30, senSub);
    box(30, 4, 30, ex, 2, ez + 6, MAT.dark, senSub);
    const zBack = ez - 4;
    const zFace = P.beltWidth / 2 + 4;
    cyl(7, zBack - zFace, 'z', ex, HB + 12, (zBack + zFace) / 2, MAT.sensor, senSub, root, 20);
    cyl(7.4, 6, 'z', ex, HB + 12, zFace + 3, MAT.cap, senSub, root, 20);
    sensorLed[A.EXIT] = led(ex, HB + 12 + 8.5, zBack - 4, senSub, root, 2.2);
  }

  // ---------------------------------------------------------------------------------------- pushbutton box
  const PN = G.panel;
  const arrSub = 'arranque';
  const panel = new THREE.Group();
  panel.position.set(PN.x, 0, PN.z);
  root.add(panel);
  bar('y', 0, PN.postH / 2, 0, PN.postH, arrSub, MAT.alu, panel);
  box(40, 4, 40, 0, 2, 0, MAT.dark, arrSub, panel);
  const housing = new THREE.Group();
  housing.position.set(0, PN.postH + PN.h / 2 - 10, 14);
  housing.rotation.x = -PN.tilt;
  panel.add(housing);
  box(PN.w, PN.h, PN.d, 0, 0, 0, MAT.dark, arrSub, housing);
  // label plate
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = PN.w * 6;
  labelCanvas.height = PN.h * 6;
  const labelTex = new THREE.CanvasTexture(labelCanvas);
  labelTex.colorSpace = THREE.SRGBColorSpace;
  labelTex.anisotropy = 8;
  const BTN = {
    start: {x: -66, y: -14, name: 'MARCHA', r: 11},
    stop: {x: -26, y: -14, name: 'PARO', r: 11},
    reset: {x: 14, y: -14, name: 'RESET', r: 11},
    estop: {x: 58, y: -14, name: 'EMERGENCIA', r: 17},
  };
  const LAMPPOS = [
    {x: -50, y: 34, name: 'EN MARCHA', color: 'green'},
    {x: 0, y: 34, name: 'FALLA', color: 'red'},
    {x: 50, y: 34, name: 'RAMPA LLENA', color: 'amber'},
  ];
  const drawLabels = () => {
    const g = labelCanvas.getContext('2d');
    const s = 6;
    g.fillStyle = '#2b2f35';
    g.fillRect(0, 0, labelCanvas.width, labelCanvas.height);
    g.fillStyle = '#e9e7e1';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${5.2 * s}px Inter, Arial, sans-serif`;
    const px = (x) => (PN.w / 2 + x) * s;
    const py = (y) => (PN.h / 2 - y) * s;
    for (const b of Object.values(BTN)) {
      g.font = `700 ${(b.name === 'EMERGENCIA' ? 4.4 : 5.2) * s}px Inter, Arial, sans-serif`;
      g.fillText(b.name, px(b.x), py(b.y - 31));
    }
    g.font = `600 ${4.2 * s}px Inter, Arial, sans-serif`;
    for (const l of LAMPPOS) g.fillText(l.name, px(l.x), py(l.y - 13));
    labelTex.needsUpdate = true;
  };
  drawLabels();
  document.fonts?.ready.then(drawLabels);
  const labelPlane = put(new THREE.PlaneGeometry(PN.w, PN.h), new THREE.MeshBasicMaterial({map: labelTex, toneMapped: false}), arrSub, housing, false);
  labelPlane.position.z = PN.d / 2 + 0.05;
  const lampMeshes = {};
  for (const l of LAMPPOS) {
    const m = cyl(8, 6, 'z', l.x, l.y, PN.d / 2 + 3, LAMPS[l.color].off, arrSub, housing, 24);
    lampMeshes[l.color] = m;
  }
  const buttons = {};
  const mkBtn = (key, color) => {
    const b = BTN[key];
    const g = new THREE.Group();
    g.position.set(b.x, b.y, PN.d / 2);
    housing.add(g);
    cyl(b.r + 3, 4, 'z', 0, 0, 2, MAT.aluDark, arrSub, g, 28);
    const plunger = new THREE.Group();
    g.add(plunger);
    if (key === 'estop') {
      cyl(b.r + 5, 4, 'z', 0, 0, 2, std('#e8c11c', {roughness: 0.5}), arrSub, g, 32);
      cyl(5, 10, 'z', 0, 0, 8, MAT.steel, arrSub, plunger, 16);
      const dome = put(new THREE.SphereGeometry(b.r, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), std('#c8181f', {roughness: 0.35}), arrSub, plunger);
      dome.rotation.x = Math.PI / 2;
      dome.scale.y = 0.55;
      dome.position.z = 12;
    } else {
      cyl(b.r, 6, 'z', 0, 0, 7, std(color, {roughness: 0.4}), arrSub, plunger, 28);
    }
    buttons[key] = {plunger, depth: key === 'estop' ? 6 : 3};
  };
  mkBtn('start', '#2e9e4f');
  mkBtn('stop', '#c8181f');
  mkBtn('reset', '#2f6fd0');
  mkBtn('estop');

  // ------------------------------------------------------------------------------------------------- parts
  const partGeo = (() => {
    const r = HALF;
    const h = P.part.h;
    const c = 1.5;
    // chamfered disc with a shallow recessed top so the face catches the light
    const prof = [[0.001, -h / 2], [r - c, -h / 2], [r, -h / 2 + c], [r, h / 2 - c], [r - c, h / 2], [r - 6, h / 2], [r - 7, h / 2 - 1.2], [0.001, h / 2 - 1.2]].map(([x, y]) => new THREE.Vector2(x, y));
    return new THREE.LatheGeometry(prof, 40);
  })();
  const partMeshes = new Map();
  const getPart = (p) => {
    let m = partMeshes.get(p.id);
    if (!m) {
      m = put(partGeo, PART_MAT[p.kind], null, root);
      m.userData.kind = p.kind;
      partMeshes.set(p.id, m);
    }
    if (m.userData.kind !== p.kind) {
      m.userData.kind = p.kind;
      setBase(m, PART_MAT[p.kind]);
    }
    return m;
  };
  const partH = P.part.h;
  const surfaceZ = (z) => {
    if (z <= P.beltWidth / 2) return HB;
    if (z < P.beltWidth / 2 + 6) return HB - 3 * smooth((z - P.beltWidth / 2) / 6);
    return HB - 3 - Math.max(0, z - CH.flatTo) * TAN;
  };

  // --------------------------------------------------------------------------------------- isolate / cutaway
  let iso = null;
  const subsOf = (m) => m.userData.subs ?? (m.userData.sub === null ? [] : [m.userData.sub]);
  const applyIso = (m) => {
    const on = !m.visible ? true : iso === null || iso === 'scan' || subsOf(m).includes(iso);
    const ghost = !on;
    if (ghost === m.userData.ghost) return;
    m.userData.ghost = ghost;
    m.material = ghost ? GHOST : m.userData.base;
    m.castShadow = !ghost && m.userData.shadow;
    m.receiveShadow = !ghost; // under VSM a receiver is drawn into the shadow map too
  };
  const allIso = () => meshes.forEach(applyIso);

  // -------------------------------------------------------------------------------------------------- anchors
  const anchors = {
    sensorS1: mm(gx, HB + 12, P.beltWidth / 2 + 8),
    sensorS2: mm(gx - 8, HB + 50, 0),
    sensorS3: mm(gx + 8, HB + 50, 0),
    sensorExit: mm(P.exitX - 5, HB + 12, P.beltWidth / 2 + 8),
    encoder: mm(encX, drumY, encZ),
    ejector: mm(MG.x, axisEj, zcEj - 30),
    magazine: mm(MG.x, HB + 80, MG.z),
    diverter1: mm(P.div1X, axisDiv, zcDiv - 30),
    diverter2: mm(P.div2X, axisDiv, zcDiv - 30),
    paddle1: mm(P.div1X, axisDiv, G.face0 + 10),
    paddle2: mm(P.div2X, axisDiv, G.face0 + 10),
    valves: mm(V.x0 + 2 * V.pitch, vTop + V.h + 6, G.braceZ),
    chute1: mm(P.div1X, HB - 20, CH.slot0 + 90),
    chute2: mm(P.div2X, HB - 20, CH.slot0 + 90),
    chute3: mm(CH.slot0X + 90, HB - 20, 0),
    panel: mm(PN.x, PN.postH + PN.h / 2, PN.z + 20),
    belt: mm(L / 2, HB, 0),
    motor: mm(mX, drumY, -80),
    station: mm(L / 2, HB, 0),
  };

  // --------------------------------------------------------------------------------------------------- update
  const chuteSlots = {1: [], 2: [], 3: []};
  function update(state) {
    const plant = state.plant;
    const I = state.inputs ?? state.I ?? {};
    const Q = state.Q ?? {};
    const parts = plant ? plant.parts : state.parts;
    const cp = plant ? {ejector: plant.cyl.ejector.pos, d1: plant.cyl.d1.pos, d2: plant.cyl.d2.pos} : state.cyl;
    const beltPos = plant ? plant.beltPos : state.beltPos;

    // belt texture and encoder drum follow the belt
    beltTex.offset.x = -(((beltPos / P.encoderPitch) % 1) + 1) % 1;
    disc.rotation.z = -beltPos / G.rollerR;
    lightLed(encLed, !!I[A.ENCODER]);
    lightLed(motorLed, !!Q[A.BELT]);
    lightLed(magLed, !!I[A.MAG_NOT_EMPTY]);
    for (const [addr, m] of Object.entries(sensorLed)) lightLed(m, !!I[addr]);
    for (let k = 0; k < 5; k++) lightLed(coilLeds[k], !!Q[['Q0.1', 'Q0.2', 'Q0.3', 'Q0.4', 'Q0.5'][k]]);

    // cylinders
    cylEj.setPos(cp.ejector);
    cylD1.setPos(cp.d1);
    cylD2.setPos(cp.d2);
    const press = (ext, ret) => (ext && !ret ? ['on', 'off'] : ret && !ext ? ['off', 'on'] : ['hold', 'hold']);
    cylEj.setPressure(...(Q[A.EJECTOR] ? ['on', 'off'] : ['off', 'off']));
    cylD1.setPressure(...press(!!Q[A.D1_EXTEND], !!Q[A.D1_RETRACT]));
    cylD2.setPressure(...press(!!Q[A.D2_EXTEND], !!Q[A.D2_RETRACT]));
    const reedAddr = [[A.EJ_RET, A.EJ_EXT], [A.D1_RET, A.D1_EXT], [A.D2_RET, A.D2_EXT]];
    [cylEj, cylD1, cylD2].forEach((c, i) => c.reeds.forEach((r, j) => lightLed(r, !!I[reedAddr[i][j]])));

    // pushbutton box: START (NO) pressed = true; STOP and E-STOP are NC, pressed = false; RESET (NO)
    const pressed = {start: I[A.START] === true, stop: I[A.STOP] === false, estop: I[A.ESTOP] === false, reset: I[A.RESET] === true};
    for (const [k, b] of Object.entries(buttons)) b.plunger.position.z = pressed[k] ? -b.depth : 0;
    for (const [col, addr] of [['green', A.LAMP_RUN], ['red', A.LAMP_FAULT], ['amber', A.LAMP_FULL]]) setBase(lampMeshes[col], LAMPS[col][Q[addr] ? 'on' : 'off']);

    // parts
    for (const k of [1, 2, 3]) chuteSlots[k].length = 0;
    let magIdx = 0;
    const seen = new Set();
    for (const p of parts) {
      const w = p.where;
      const chuteK = w === 'falling' ? p.chute : w.startsWith('chute') ? Number(w.slice(5)) : 0;
      if (chuteK) chuteSlots[chuteK].push(p);
      if (w === 'magazine') {
        if (magIdx >= P.magazine) {
          magIdx++;
          continue;
        }
      }
      const m = getPart(p);
      seen.add(p.id);
      m.visible = true;
      let subs;
      m.rotation.set(0, 0, 0);
      if (w === 'magazine') {
        const z = G.magazine.z * (1 - (magIdx === 0 ? cp.ejector : 0));
        m.position.set(G.magazine.x, HB + partH / 2 + magIdx * partH, z);
        magIdx++;
        subs = PART_SUBS.magazine;
      } else if (w === 'belt') {
        m.position.set(p.x, HB + partH / 2, p.y);
        subs = PART_SUBS.belt;
      } else if (w === 'falling') {
        const tf = p.y * (P.fallMs / P.beltWidth);
        const slot = chuteSlots[chuteK].length - 1;
        const dx = chuteK === 1 ? P.div1X : P.div2X;
        const zt = CH.slot0 + CH.pitch * (slot % CH.perLayer);
        const zPush = G.face0 + P.cyl.stroke + HALF;
        const tPush = P.cyl.strokeTime * 500;
        const z = tf < tPush ? (zPush * tf) / tPush : zPush + (zt - zPush) * clamp01((tf - tPush) / (P.fallMs - tPush));
        const face = G.face0 + P.cyl.stroke * (chuteK === 1 ? cp.d1 : cp.d2);
        const zz = Math.max(z, face + HALF);
        const tilt = G.chute.slope * clamp01((zz - CH.flatTo) / 14);
        m.position.set(p.x + (dx - p.x) * smooth(tf / P.fallMs), surfaceZ(zz) + (partH / 2) * Math.cos(tilt), zz);
        m.rotation.x = tilt;
        subs = PART_SUBS.falling;
      } else {
        // resting in a chute: index among that chute's parts, in arrival (id) order
        const slot = chuteSlots[chuteK].length - 1;
        const col = slot % CH.perLayer;
        const layer = Math.floor(slot / CH.perLayer);
        const lift = partH / 2 + layer * partH;
        if (chuteK === 3) {
          const s = CH.slot0X + CH.pitch * col - L;
          m.position.set(L + s + SIN * lift, HB - 3 - s * TAN + COS * lift, 0);
          m.rotation.z = -G.chute.slope;
        } else {
          const dx = chuteK === 1 ? P.div1X : P.div2X;
          const s = CH.slot0 + CH.pitch * col - CH.flatTo;
          m.position.set(dx, HB - 3 - s * TAN + COS * lift, CH.flatTo + s + SIN * lift);
          m.rotation.x = G.chute.slope;
        }
        subs = PART_SUBS.chute;
      }
      m.userData.subs = subs;
      applyIso(m);
    }
    for (const [id, m] of partMeshes) {
      if (!seen.has(id) && m.visible) {
        m.visible = false;
        if (m.userData.ghost) applyIso(m);
      }
    }
  }

  const station = {
    update,
    isolate(name) {
      if (name !== null && !SUBS.includes(name)) throw new Error(`unknown subsystem ${name}`);
      iso = name;
      allIso();
    },
    setCutaway(b) {
      for (const c of Object.values(cylinders)) c.setCut(!!b);
      allIso();
    },
    anchors,
    root,
    cylinders,
    subsystems: SUBS,
  };
  allIso();
  return station;
}
