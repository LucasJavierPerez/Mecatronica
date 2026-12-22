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
import {MEM} from './program.js';
import {COL} from './stage.js';

const V3 = THREE.Vector3;
const HALF = P.part.d / 2;
const HB = G.beltTop;
const L = P.belt.length;
const ACCENT = COL.accent; // one accent colour for the whole page: the energised element
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
const TAN = Math.tan(G.chute.slope);
const SIN = Math.sin(G.chute.slope);
const COS = Math.cos(G.chute.slope);
const COILS = [A.EJECTOR, A.D1_EXTEND, A.D1_RETRACT, A.D2_EXTEND, A.D2_RETRACT]; // order of the valve-island coil LEDs
const SUBS = ['arranque', 'alimentador', 'sensores', 'memoria', 'desviadores', 'contadores', 'scan'];
// which subsystems each part state belongs to when one is isolated
const PART_SUBS = {
  magazine: ['alimentador'],
  belt: ['alimentador', 'sensores', 'memoria', 'desviadores'],
  falling: ['desviadores', 'contadores'],
  chute: ['contadores'],
};

// Purely decorative sizes (mm): details that do not position or size any mechanism. Mechanism, sensor, gantry,
// tube and chute dimensions are in G (params.js).
const DEC = Object.freeze({
  led: 2.4, ledS: 2, ledM: 2.2, ledL: 3, ledSeg: 14, ledRows: 10,
  tieY: 30, // lower stretcher height
   drumInset: 2, returnT: 2,
  beltTexW: 128, beltTexH: 64, ribW: 14, edgeW: 6, aniso: 8,
  forkBackW: 12, forkBackH: 14, forkBackD: 10, forkBackX: -10, forkJawW: 16, forkJawH: 12, forkJawT: 1.5, forkJawX: -2, forkJawZ: 3.25, forkLedY: 9,
  postSeg: 12, magLedDx: 5, magLedDy: 12, magLedDz: 4,
  magTopBar: 5, magTopBarPad: 6,
  cylSeg: 36, pistonSeg: 28, rodSeg: 16, pistonGap: 1, chamberInset: 1.5, chamberSeg: 28, chamberMin: 0.01,
  reedW: 8, reedH: 5, reedD: 12, reedLedLift: 6.2, nipple: {r: 2.6, h: 5, seg: 10, lift: 2},
  saddleW: 24, saddleD: 20, saddleRear: 18, saddleFront: 26,
  braceOverhang: 5,
  valveShell: 10, valveCap: 4, valveCapInset: 6, valveGap: 1, coilW: 14, coilH: 12, coilLift: 6, coilDrop: 4, coilLedLift: 8.4, coilLedZ: 3, ports: {r: 2.6, h: 6, y: 8, z: 3},
  tubeSeg: 64, tubeRadial: 8, tubeBeforeLift: 4, tubeAfterLift: 12, tubeEndPad: 8, tubeNear: 10,
  chuteLenPad: 28, chutePostFrac: [0.35, 0.97], chutePostInset: 8, chuteStep: 3,
  sensorSeg: 20, sensorSegS: 8, sensorLedLift: 18, sensorLedZ: 6.2, sideSeg: 24, sideLedDz: 8, exitLedDz: 4, exitLedLift: 8.5, sideLedLift: 11,
  sensorAnchorLift: 10,
  beamSeg: 24, markSeg: 16,
  housingR: 8, lampT: 6, lampLift: 3, labelLift: 0.05, labelScale: 6,
  btnCollar: 3, btnCollarT: 4, btnCollarZ: 2, btnCap: 6, btnCapZ: 7, estopRing: 5, estopStemR: 5, estopStemH: 10, estopStemZ: 8, estopDomeZ: 12, estopDomeFlat: 0.55, btnSeg: 28, btnSegBig: 32, labelBelow: 31, lampLabelBelow: 13,
  partChamfer: 1.5, partRing: 6, partRingStep: 1, partRingDepth: 1.2, partSeg: 40,
  surfaceBlend: 6, tiltBlend: 14, anchorBack: 30, anchorPaddle: 10, anchorChute: 20, anchorSlot: 90, anchorPanel: 20, anchorMag: 80, anchorBeltSide: 8,
  fontBtn: 5.2, fontEstop: 4.4, fontLamp: 4.2,
});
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
  beamOff: new THREE.MeshBasicMaterial({color: '#4f86b0', transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide}),
  jam: std(COL.alarm, {emissive: COL.alarm, emissiveIntensity: 0.45, roughness: 0.5}),
  beamOn: new THREE.MeshBasicMaterial({color: ACCENT, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide}),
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
  const cyl = (r, len, axis, x, y, z, mat, sub, parent, seg = DEC.cylSeg) => {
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
  const led = (x, y, z, sub, parent, r = DEC.led) => {
    const m = put(new THREE.SphereGeometry(r, DEC.ledSeg, DEC.ledRows), MAT.ledOff, sub, parent, false);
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
      box(G.feet.w, G.feet.t, G.feet.w, lx, G.feet.t / 2, sz * G.railZ, MAT.dark, 'base');
    }
    bar('x', (G.legX[0] + G.legX[1]) / 2, DEC.tieY, sz * G.railZ, G.legX[1] - G.legX[0]);
  }
  for (const lx of G.legX) bar('z', lx, DEC.tieY, 0, 2 * G.railZ - G.profile);

  // belt: a slab with a scrolling rib texture, drums at both ends, a darker return run underneath
  const beltTex = (() => {
    const c = document.createElement('canvas');
    c.width = DEC.beltTexW;
    c.height = DEC.beltTexH;
    const g = c.getContext('2d');
    g.fillStyle = '#6c727a';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#4d5259';
    g.fillRect(0, 0, DEC.ribW, c.height);
    g.fillStyle = '#868d95';
    g.fillRect(DEC.ribW, 0, DEC.edgeW, c.height);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(L / P.encoderPitch, 1);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = DEC.aniso;
    return t;
  })();
  const BELT_SUBS = ['base', 'alimentador', 'sensores', 'memoria', 'desviadores']; // solid wherever the parts ride on it
  const beltTopMat = std('#ffffff', {roughness: 0.85});
  beltTopMat.map = beltTex;
  const slab = put(new THREE.BoxGeometry(L, G.beltThick, P.beltWidth), [MAT.belt, MAT.belt, beltTopMat, MAT.beltBack, MAT.belt, MAT.belt], 'base');
  slab.position.set(L / 2, HB - G.beltThick / 2, 0);
  slab.userData.base = slab.material;
  slab.userData.subs = BELT_SUBS;
  const drumR = G.rollerR - G.beltThick;
  const drumY = HB - G.rollerR;
  for (const dx of [G.rollerR, L - G.rollerR]) cyl(drumR, P.beltWidth - DEC.drumInset, 'z', dx, drumY, 0, MAT.beltBack, 'base').userData.subs = BELT_SUBS;
  box(L - 2 * G.rollerR, DEC.returnT, P.beltWidth - DEC.drumInset, L / 2, drumY - drumR + DEC.returnT / 2, 0, MAT.beltBack, 'base');

  // motor at the exit drum (-z side); lit when Q0.0
  const mX = L - G.rollerR;
  const MT = G.motor;
  cyl(MT.shaftR, MT.shaftLen, 'z', mX, drumY, MT.shaftZ, MAT.steel, 'base');
  cyl(MT.r, MT.len, 'z', mX, drumY, MT.z, MAT.aluDark, 'base');
  box(MT.boxW, MT.boxH, MT.boxD, mX, drumY + MT.boxRise, MT.z, MAT.dark, 'base');
  const motorLed = led(mX, drumY + MT.ledRise, MT.z + MT.ledDz, 'base', root, DEC.ledL);

  // ------------------------------------------------------------------------------------ encoder (feed-end drum)
  const encSub = 'memoria';
  const encX = G.rollerR;
  const encZ = G.encoderZ + G.encoder.discT / 2;
  const EN = G.encoder;
  cyl(EN.shaftR, EN.shaftLen, 'z', encX, drumY, EN.shaftZ, MAT.steel, encSub);
  box(EN.blockW, EN.blockW, EN.blockT, encX, drumY, G.railZ + G.profile / 2 + EN.blockT / 2, MAT.aluDark, encSub);
  const disc = new THREE.Group();
  disc.position.set(encX, drumY, encZ);
  root.add(disc);
  {
    const R = G.rollerR;
    const shape = new THREE.Shape();
    shape.absarc(0, 0, R, 0, Math.PI * 2, false);
    const sw = (0.5 * (2 * Math.PI) / G.encoderSlots) * (R - EN.slotMargin);
    for (let k = 0; k < G.encoderSlots; k++) {
      const a = (k * 2 * Math.PI) / G.encoderSlots + Math.PI / G.encoderSlots / 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const r0 = R - EN.slotDepth;
      const r1 = R - EN.slotEdge;
      const pts = [[r0, -sw / 2], [r1, -sw / 2], [r1, sw / 2], [r0, sw / 2]].map(([u, v]) => new THREE.Vector2(u * c - v * s, u * s + v * c));
      shape.holes.push(new THREE.Path(pts));
    }
    const geo = new THREE.ExtrudeGeometry(shape, {depth: EN.discT, bevelEnabled: false});
    geo.translate(0, 0, -EN.discT / 2);
    put(geo, MAT.dark, encSub, disc);
    cyl(EN.hubR, EN.hubT, 'z', 0, 0, 0, MAT.steel, encSub, disc);
  }
  // fork sensor straddling the disc rim at -x
  const fork = new THREE.Group();
  fork.position.set(encX - G.rollerR, drumY, encZ);
  root.add(fork);
  box(DEC.forkBackW, DEC.forkBackH, DEC.forkBackD, DEC.forkBackX, 0, 0, MAT.cap, encSub, fork);
  box(DEC.forkJawW, DEC.forkJawH, DEC.forkJawT, DEC.forkJawX, 0, -DEC.forkJawZ, MAT.cap, encSub, fork);
  box(DEC.forkJawW, DEC.forkJawH, DEC.forkJawT, DEC.forkJawX, 0, DEC.forkJawZ, MAT.cap, encSub, fork);
  const encLed = led(DEC.forkBackX, DEC.forkLedY, 0, encSub, fork, DEC.ledM);

  // ------------------------------------------------------------------------------------------------- magazine
  const MG = G.magazine;
  const aliSub = 'alimentador';
  const MPL = G.magPlate;
  const postX = HALF + MG.clear;
  box(MPL.w, MPL.t, MPL.d, MG.x, HB - MPL.t / 2, MG.z, MAT.plate, aliSub);
  for (const sx of [-1, 1]) {
    cyl(MG.postR, MG.height, 'y', MG.x + sx * postX, HB + MG.height / 2, MG.z, MAT.alu, aliSub, root, DEC.postSeg);
  }
  box(2 * postX + DEC.magTopBarPad, MPL.railT, MPL.railT, MG.x, HB + MG.height, MG.z - MPL.railBack, MAT.alu, aliSub);
  box(MPL.railT, MPL.railT, MPL.railLen, MG.x - postX, HB + MG.height, MG.z - MPL.railBack, MAT.alu, aliSub);
  box(MPL.railT, MPL.railT, MPL.railLen, MG.x + postX, HB + MG.height, MG.z - MPL.railBack, MAT.alu, aliSub);
  // the stop keeps the next part from sliding off before the pusher moves it
  box(2 * postX, MPL.stopH, MPL.stopT, MG.x, HB + MPL.stopH / 2, MG.z - HALF - G.pusher.t - MPL.stopGap, MAT.aluDark, aliSub);
  // magazine-not-empty sensor (I0.7) on the right post
  const magLed = led(MG.x + postX + DEC.magLedDx, HB + DEC.magLedDy, MG.z + DEC.magLedDz, aliSub, root);

  // ------------------------------------------------------------------------------------------ cylinders
  // A cylinder along z. Its front cap is at z = zc; the plate (pusher/paddle) back face is rodExp ahead of it at rest.
  const CY = G.cyl;
  function buildCylinder({x, zc, axisY, plate, sub, double}) {
    const first = meshes.length;
    const grp = new THREE.Group();
    grp.position.set(x, axisY, 0);
    root.add(grp);
    const zr = zc - CY.len + CY.cap; // inner face of the rear cap
    const zf = zc - CY.cap; // inner face of the front cap
    const bodyLen = zf - zr;
    const mid = (zr + zf) / 2;
    const full = cyl(CY.r, bodyLen, 'z', 0, 0, mid, MAT.alu, sub, grp);
    const halfGeo = new THREE.CylinderGeometry(CY.r, CY.r, bodyLen, DEC.cylSeg, 1, true, -Math.PI / 2, Math.PI);
    const half = put(halfGeo, MAT.barrelCut, sub, grp);
    half.rotation.x = Math.PI / 2;
    half.position.set(0, 0, mid);
    half.visible = false;
    cyl(CY.capR, CY.cap, 'z', 0, 0, zc - CY.cap / 2, MAT.aluDark, sub, grp);
    cyl(CY.capR, CY.cap, 'z', 0, 0, zc - CY.len + CY.cap / 2, MAT.aluDark, sub, grp);
    // moving assembly: piston, rod, plate; offset by stroke * pos
    const mover = new THREE.Group();
    grp.add(mover);
    const zp = zr + CY.pistonLead;
    const rodBack = zp;
    const plateBack = zc + CY.rodExp;
    cyl(CY.r - DEC.pistonGap, CY.pistonT, 'z', 0, 0, zp, MAT.steel, sub, mover, DEC.pistonSeg);
    cyl(CY.rodR, plateBack - rodBack, 'z', 0, 0, (plateBack + rodBack) / 2, MAT.steel, sub, mover, DEC.rodSeg);
    box(plate.w, plate.h, plate.t, 0, plate.lift + plate.h / 2 - (axisY - HB), plateBack + plate.t / 2, MAT.aluDark, sub, mover);
    // chambers (visible only in the cutaway): rear and front, resized with the piston
    const chGeo = new THREE.CylinderGeometry(CY.r - DEC.chamberInset, CY.r - DEC.chamberInset, 1, DEC.chamberSeg, 1, false, -Math.PI / 2, Math.PI);
    const rear = put(chGeo, MAT.chamberOff, sub, grp, false);
    const front = put(chGeo, MAT.chamberOff, sub, grp, false);
    for (const c of [rear, front]) {
      c.rotation.x = Math.PI / 2;
      c.visible = false;
    }
    // reed switches (retracted / extended): a block on top of the barrel with an LED
    const reeds = [zp, zp + P.cyl.stroke].map((z) => {
      box(DEC.reedW, DEC.reedH, DEC.reedD, 0, CY.r + DEC.reedH / 2, z, MAT.dark, sub, grp);
      return led(0, CY.r + DEC.reedLedLift, z, sub, grp, DEC.ledS);
    });
    // port nipples
    const NP = DEC.nipple;
    cyl(NP.r, NP.h, 'y', 0, CY.capR + NP.lift, zc - CY.len + CY.cap / 2, MAT.dark, sub, grp, NP.seg);
    if (double) cyl(NP.r, NP.h, 'y', 0, CY.capR + NP.lift, zc - CY.cap / 2, MAT.dark, sub, grp, NP.seg);
    // saddles down to the outrigger
    const outTop = HB - G.railDrop;
    const hs = axisY - CY.r - outTop;
    for (const z of [zc - CY.len + DEC.saddleRear, zc - DEC.saddleFront]) box(DEC.saddleW, hs, DEC.saddleD, 0, outTop + hs / 2 - axisY, z, MAT.aluDark, sub, grp);
    let cut = false;
    // jammed (the PLC latched the fault because of this cylinder): barrel, caps and paddle turn alarm red
    const shell = meshes.slice(first).filter((m) => m.userData.base === MAT.alu || m.userData.base === MAT.aluDark).map((m) => [m, m.userData.base]);
    let jam = false;
    return {
      setJam(on) {
        if (on === jam) return;
        jam = on;
        for (const [m, mat] of shell) setBase(m, on ? MAT.jam : mat);
      },
      grp,
      reeds,
      setPos(p) {
        mover.position.z = P.cyl.stroke * p;
        const pz = zp + P.cyl.stroke * p;
        const rl = pz - CY.pistonT / 2 - zr;
        const fl = zf - (pz + CY.pistonT / 2);
        rear.scale.y = Math.max(rl, DEC.chamberMin);
        rear.position.set(0, 0, zr + rl / 2);
        front.scale.y = Math.max(fl, DEC.chamberMin);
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
  bar('x', (MG.x + P.div2X) / 2 + DEC.braceOverhang, railY, G.braceZ, P.div2X - MG.x + 2 * G.profile, 'desviadores');

  // -------------------------------------------------------------------------------------------- valve island
  const V = G.valve;
  const vTop = HB - G.railDrop;
  const coilLeds = [];
  const slices = [[0, 0], [1, 2], [3, 4]];
  const vSub = ['alimentador', 'desviadores', 'desviadores'];
  slices.forEach(([a, b], i) => {
    const x0 = V.x0 + a * V.pitch - V.pitch / 2;
    const x1 = V.x0 + b * V.pitch + V.pitch / 2;
    box(x1 - x0 - DEC.valveGap, V.h - DEC.valveShell, V.d, (x0 + x1) / 2, vTop + (V.h - DEC.valveShell) / 2, G.braceZ, MAT.dark, vSub[i]);
    box(x1 - x0 - DEC.valveGap, DEC.valveCap, V.d - DEC.valveCapInset, (x0 + x1) / 2, vTop + V.h - DEC.valveShell + DEC.valveCap / 2, G.braceZ, MAT.alu, vSub[i]);
  });
  const coilSubs = ['alimentador', 'desviadores', 'desviadores', 'desviadores', 'desviadores'];
  for (let k = 0; k < 5; k++) {
    const cx = V.x0 + k * V.pitch;
    box(DEC.coilW, DEC.coilH, DEC.coilW, cx, vTop + V.h - DEC.coilDrop + DEC.coilLift, G.braceZ, MAT.cap, coilSubs[k]);
    coilLeds.push(led(cx, vTop + V.h + DEC.coilLedLift, G.braceZ + DEC.coilLedZ, coilSubs[k], root));
    // front port nipple
    cyl(DEC.ports.r, DEC.ports.h, 'z', cx, vTop + G.tube.portY, G.braceZ + V.d / 2 + DEC.ports.z, MAT.alu, coilSubs[k], root, DEC.nipple.seg);
  }
  // tubes: port k -> cylinder port. [port index, cylinder x, target z, target y, lift, sub]
  const portTop = (axisY) => axisY + CY.capR + G.tube.portAbove;
  const tubes = [
    [0, MG.x, zcEj - CY.len + CY.cap / 2, portTop(axisEj), G.tube.lifts[0], 'alimentador'],
    [1, P.div1X, zcDiv - CY.len + CY.cap / 2, portTop(axisDiv), G.tube.lifts[1], 'desviadores'],
    [2, P.div1X, zcDiv - CY.cap / 2, portTop(axisDiv), G.tube.lifts[2], 'desviadores'],
    [3, P.div2X, zcDiv - CY.len + CY.cap / 2, portTop(axisDiv), G.tube.lifts[3], 'desviadores'],
    [4, P.div2X, zcDiv - CY.cap / 2, portTop(axisDiv), G.tube.lifts[4], 'desviadores'],
  ];
  for (const [k, cx, tz, ty, lift, sub] of tubes) {
    const px = V.x0 + k * V.pitch;
    const a = new V3(px, vTop + G.tube.portY, G.braceZ + V.d / 2 + G.tube.startZ);
    const yh = HB + lift;
    const pad = tz > a.z ? -DEC.tubeEndPad : DEC.tubeEndPad;
    const pts = [a, new V3(px, a.y, a.z + DEC.tubeBeforeLift), new V3(px, yh, a.z + DEC.tubeAfterLift), new V3((px + cx) / 2, yh, (a.z + tz) / 2), new V3(cx, yh, tz + pad), new V3(cx, ty + DEC.tubeNear, tz), new V3(cx, ty, tz)];
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), DEC.tubeSeg, G.tube.r, DEC.tubeRadial, false);
    put(geo, MAT.tube, sub, root, false);
  }

  // ----------------------------------------------------------------------------------------------- chutes
  const CH = G.chute;
  const chuteLen = CH.perLayer * CH.pitch + DEC.chuteLenPad;
  function buildChute(k, sub) {
    const grp = new THREE.Group();
    grp.userData.chute = k; // picked by the live page's raycast: click = empty this chute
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
      box(CH.w, CH.plate, flat, 0, HB - CH.step - CH.plate / 2, CH.start + flat / 2, MAT.plate, sub, grp);
      for (const s of [-1, 1]) box(CH.wall, CH.wallH, flat, s * (CH.w / 2 - CH.wall / 2), HB - CH.step + CH.wallH / 2, CH.start + flat / 2, MAT.plate, sub, grp);
    }
    const slope = new THREE.Group();
    slope.position.set(0, HB - CH.step, hinge);
    slope.rotation.x = G.chute.slope;
    grp.add(slope);
    box(CH.w, CH.plate, chuteLen, 0, -CH.plate / 2, chuteLen / 2, MAT.plate, sub, slope);
    for (const s of [-1, 1]) box(CH.wall, CH.wallH, chuteLen, s * (CH.w / 2 - CH.wall / 2), CH.wallH / 2, chuteLen / 2, MAT.plate, sub, slope);
    box(CH.w, CH.wallH, CH.wall, 0, CH.wallH / 2, chuteLen - CH.wall / 2, MAT.plate, sub, slope);
    // two posts to the floor
    for (const f of DEC.chutePostFrac) {
      const zl = chuteLen * f;
      const yTop = HB - CH.step - zl * SIN - CH.plate / COS;
      for (const s of [-1, 1]) bar('y', s * (CH.w / 2 - DEC.chutePostInset), yTop / 2, hinge + zl * COS, yTop, sub, MAT.aluDark, grp);
    }
  }
  [1, 2, 3].forEach((k) => buildChute(k, 'contadores'));

  // -------------------------------------------------------------------------------------------- sensor gantry
  const senSub = 'sensores';
  const gx = G.sensorGantryX;
  const GN = G.gantry;
  const gTop = HB + GN.top;
  for (const sz of [-1, 1]) bar('y', gx, gTop / 2, sz * G.sensorGantryZ, gTop, senSub);
  bar('z', gx, gTop - G.profile / 2, 0, 2 * G.sensorGantryZ + G.profile, senSub);
  for (const sz of [-1, 1]) box(G.feet.w, G.feet.t, G.feet.w, gx, G.feet.t / 2, sz * G.sensorGantryZ, MAT.dark, senSub);
  const sensorLed = {};
  // detection beams live in their own group, shown only while the Sensores subsystem is isolated
  const beams = new THREE.Group();
  root.add(beams);
  const beamMesh = {};
  // cone from a sensor face straight down to the belt surface
  const beamDown = (addr, x, yFace, r0) => {
    const len = yFace - HB;
    const m = put(new THREE.CylinderGeometry(r0, G.beam.reach, len, DEC.beamSeg, 1, true), MAT.beamOff, senSub, beams, false);
    m.position.set(x, HB + len / 2, 0);
    beamMesh[addr] = m;
  };
  // cone from a sensor face (at z = zFace) across the belt to its centre line
  const beamAcross = (addr, x, y, zFace, r0) => {
    const m = put(new THREE.CylinderGeometry(r0, G.beam.reach, zFace, DEC.beamSeg, 1, true), MAT.beamOff, senSub, beams, false);
    m.rotation.x = Math.PI / 2; // the narrow end (the sensor face) looks out at +z
    m.position.set(x, y, zFace / 2);
    beamMesh[addr] = m;
  };
  // vertical sensors hanging from the crossbar: inductive (S2), optical (S3)
  const hang = (sx, key, tint) => {
    const yFace = HB + GN.faceY;
    const yTopS = gTop - G.profile;
    cyl(GN.r, yTopS - yFace, 'y', sx, (yTopS + yFace) / 2, 0, MAT.sensor, senSub, root, DEC.sensorSeg);
    cyl(GN.tipR, GN.tipLen, 'y', sx, yFace + GN.tipLen / 2, 0, tint, senSub, root, DEC.sensorSeg);
    cyl(GN.plugR, GN.plugLen, 'y', sx, yTopS + GN.plugLen / 2, 0, MAT.dark, senSub, root, DEC.sensorSegS);
    sensorLed[key] = led(sx, yFace + DEC.sensorLedLift, DEC.sensorLedZ, senSub, root, DEC.ledM);
  };
  hang(gx - GN.pitch, A.S2_METAL, MAT.cap);
  hang(gx + GN.pitch, A.S3_RED, MAT.redPart);
  // side sensor (S1, capacitive) on the +z upright, pointing at the belt
  {
    const zBack = G.sensorGantryZ - G.profile / 2;
    const zFace = P.beltWidth / 2 + GN.gap;
    cyl(GN.sideR, zBack - zFace, 'z', gx, HB + GN.sideAxisY, (zBack + zFace) / 2, MAT.sensor, senSub, root, DEC.sideSeg);
    cyl(GN.sideTipR, GN.sideTipLen, 'z', gx, HB + GN.sideAxisY, zFace + GN.sideTipLen / 2, MAT.cap, senSub, root, DEC.sideSeg);
    sensorLed[A.S1_PRESENT] = led(gx, HB + GN.sideAxisY + DEC.sideLedLift, zBack - DEC.sideLedDz, senSub, root);
  }
  // exit sensor, on its own upright at the belt end
  {
    const XS = G.exitSensor;
    const ex = P.exitX - XS.inset;
    const ez = G.railZ + G.profile / 2 + XS.offZ;
    const uz = ez + G.profile / 2 - XS.gap; // upright centre
    bar('y', ex, (HB + XS.upright) / 2, uz, HB + XS.upright, senSub);
    box(G.feet.w, G.feet.t, G.feet.w, ex, G.feet.t / 2, uz, MAT.dark, senSub);
    const zBack = ez - XS.gap;
    const zFace = P.beltWidth / 2 + XS.gap;
    cyl(XS.r, zBack - zFace, 'z', ex, HB + XS.axisY, (zBack + zFace) / 2, MAT.sensor, senSub, root, DEC.sensorSeg);
    cyl(XS.tipR, XS.tipLen, 'z', ex, HB + XS.axisY, zFace + XS.tipLen / 2, MAT.cap, senSub, root, DEC.sensorSeg);
    sensorLed[A.EXIT] = led(ex, HB + XS.axisY + DEC.exitLedLift, zBack - DEC.exitLedDz, senSub, root, DEC.ledM);
    beamAcross(A.EXIT, ex, HB + XS.axisY, zFace, XS.tipR);
  }
  // S1 / S2 / S3 beams: what each sensor looks at (lit when it reads 1)
  beamAcross(A.S1_PRESENT, gx, HB + GN.sideAxisY, P.beltWidth / 2 + GN.gap, GN.sideTipR);
  beamDown(A.S2_METAL, gx - GN.pitch, HB + GN.faceY, GN.tipR);
  beamDown(A.S3_RED, gx + GN.pitch, HB + GN.faceY, GN.tipR);

  // ---------------------------------------------------------------------------------------- pushbutton box
  const PN = G.panel;
  const arrSub = 'arranque';
  const panel = new THREE.Group();
  panel.position.set(PN.x, 0, PN.z);
  root.add(panel);
  bar('y', 0, PN.postH / 2, 0, PN.postH, arrSub, MAT.alu, panel);
  box(PN.footW, PN.footT, PN.footW, 0, PN.footT / 2, 0, MAT.dark, arrSub, panel);
  const housing = new THREE.Group();
  housing.position.set(0, PN.postH + PN.h / 2 - PN.housingDrop, PN.housingZ);
  housing.rotation.x = -PN.tilt;
  panel.add(housing);
  box(PN.w, PN.h, PN.d, 0, 0, 0, MAT.dark, arrSub, housing);
  // label plate
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = PN.w * DEC.labelScale;
  labelCanvas.height = PN.h * DEC.labelScale;
  const labelTex = new THREE.CanvasTexture(labelCanvas);
  labelTex.colorSpace = THREE.SRGBColorSpace;
  labelTex.anisotropy = DEC.aniso;
  const PB = PN.btn;
  const BTN = {
    start: {x: PB.start, name: 'MARCHA', r: PB.r, travel: PB.travel},
    stop: {x: PB.stop, name: 'PARO', r: PB.r, travel: PB.travel},
    reset: {x: PB.reset, name: 'RESET', r: PB.r, travel: PB.travel},
    estop: {x: PB.estop, name: 'EMERGENCIA', r: PB.estopR, travel: PB.estopTravel},
  };
  const LAMPPOS = ['green', 'red', 'amber'].map((color, i) => ({x: PB.lampX[i], y: PB.lampY, name: ['EN MARCHA', 'FALLA', 'RAMPA LLENA'][i], color}));
  const drawLabels = () => {
    const g = labelCanvas.getContext('2d');
    const s = DEC.labelScale;
    g.fillStyle = '#2b2f35';
    g.fillRect(0, 0, labelCanvas.width, labelCanvas.height);
    g.fillStyle = '#e9e7e1';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 ${DEC.fontBtn * s}px Inter, Arial, sans-serif`;
    const px = (x) => (PN.w / 2 + x) * s;
    const py = (y) => (PN.h / 2 - y) * s;
    for (const b of Object.values(BTN)) {
      g.font = `700 ${(b.name === 'EMERGENCIA' ? DEC.fontEstop : DEC.fontBtn) * s}px Inter, Arial, sans-serif`;
      g.fillText(b.name, px(b.x), py(PB.y - DEC.labelBelow));
    }
    g.font = `600 ${DEC.fontLamp * s}px Inter, Arial, sans-serif`;
    for (const l of LAMPPOS) g.fillText(l.name, px(l.x), py(l.y - DEC.lampLabelBelow));
    labelTex.needsUpdate = true;
  };
  drawLabels();
  document.fonts?.ready.then(drawLabels);
  const labelPlane = put(new THREE.PlaneGeometry(PN.w, PN.h), new THREE.MeshBasicMaterial({map: labelTex, toneMapped: false}), arrSub, housing, false);
  labelPlane.position.z = PN.d / 2 + DEC.labelLift;
  const lampMeshes = {};
  for (const l of LAMPPOS) {
    const m = cyl(PB.lampR, DEC.lampT, 'z', l.x, l.y, PN.d / 2 + DEC.lampT / 2, LAMPS[l.color].off, arrSub, housing, DEC.sideSeg);
    lampMeshes[l.color] = m;
  }
  const buttons = {};
  const mkBtn = (key, color) => {
    const b = BTN[key];
    const g = new THREE.Group();
    g.position.set(b.x, PB.y, PN.d / 2);
    g.userData.button = key; // picked by the live page's raycast
    housing.add(g);
    cyl(b.r + DEC.btnCollar, DEC.btnCollarT, 'z', 0, 0, DEC.btnCollarT / 2, MAT.aluDark, arrSub, g, DEC.btnSeg);
    const plunger = new THREE.Group();
    g.add(plunger);
    if (key === 'estop') {
      cyl(b.r + DEC.estopRing, DEC.btnCollarT, 'z', 0, 0, DEC.btnCollarT / 2, std('#e8c11c', {roughness: 0.5}), arrSub, g, DEC.btnSegBig);
      cyl(DEC.estopStemR, DEC.estopStemH, 'z', 0, 0, DEC.estopStemZ, MAT.steel, arrSub, plunger, DEC.rodSeg);
      const dome = put(new THREE.SphereGeometry(b.r, DEC.btnSeg, DEC.ledSeg, 0, Math.PI * 2, 0, Math.PI / 2), std('#c8181f', {roughness: 0.35}), arrSub, plunger);
      dome.rotation.x = Math.PI / 2;
      dome.scale.y = DEC.estopDomeFlat;
      dome.position.z = DEC.estopDomeZ;
    } else {
      cyl(b.r, DEC.btnCap, 'z', 0, 0, DEC.btnCapZ, std(color, {roughness: 0.4}), arrSub, plunger, DEC.btnSeg);
    }
    buttons[key] = {plunger, depth: b.travel};
  };
  mkBtn('start', '#2e9e4f');
  mkBtn('stop', '#c8181f');
  mkBtn('reset', '#2f6fd0');
  mkBtn('estop');

  // ------------------------------------------------------------------------------- tracking register markers
  // One small cone per register cell, hanging just above the belt at the cell's position (identX + pitch * n) and
  // coloured by the class the PLC remembers, so a sensor fault that desyncs the register shows next to the real
  // parts. Shown only while the Memoria subsystem is isolated.
  const marks = new THREE.Group();
  root.add(marks);
  const markGeo = new THREE.ConeGeometry(G.mark.r, G.mark.h, DEC.markSeg);
  markGeo.rotateX(Math.PI); // tip down
  const markMeshes = Array.from({length: P.regLen}, (_, n) => {
    const m = put(markGeo, MAT.blackPart, 'memoria', marks, false);
    m.position.set(P.identX + P.encoderPitch * n, HB + P.part.h + G.mark.lift + G.mark.h / 2, 0);
    m.visible = false;
    return m;
  });
  const markClass = (db, n) => (!db.present[n] ? null : db.metal[n] ? 'metal' : db.red[n] ? 'red' : 'black');

  // ------------------------------------------------------------------------------------------------- parts
  const partGeo = (() => {
    const r = HALF;
    const h = P.part.h;
    const c = DEC.partChamfer;
    // chamfered disc with a shallow recessed top so the face catches the light
    const prof = [[0.001, -h / 2], [r - c, -h / 2], [r, -h / 2 + c], [r, h / 2 - c], [r - c, h / 2], [r - DEC.partRing, h / 2], [r - DEC.partRing - DEC.partRingStep, h / 2 - DEC.partRingDepth], [0.001, h / 2 - DEC.partRingDepth]].map(([x, y]) => new THREE.Vector2(x, y));
    return new THREE.LatheGeometry(prof, DEC.partSeg);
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
    if (z < P.beltWidth / 2 + DEC.surfaceBlend) return HB - CH.step * smooth((z - P.beltWidth / 2) / DEC.surfaceBlend);
    return HB - CH.step - Math.max(0, z - CH.flatTo) * TAN;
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
  const sideZ = P.beltWidth / 2 + DEC.anchorBeltSide;
  const anchors = {
    sensorS1: mm(gx, HB + GN.sideAxisY, sideZ),
    sensorS2: mm(gx - GN.pitch, HB + GN.faceY + DEC.sensorAnchorLift, 0),
    sensorS3: mm(gx + GN.pitch, HB + GN.faceY + DEC.sensorAnchorLift, 0),
    sensorExit: mm(P.exitX - G.exitSensor.inset, HB + G.exitSensor.axisY, sideZ),
    encoder: mm(encX, drumY, encZ),
    ejector: mm(MG.x, axisEj, zcEj - DEC.anchorBack),
    magazine: mm(MG.x, HB + DEC.anchorMag, MG.z),
    diverter1: mm(P.div1X, axisDiv, zcDiv - DEC.anchorBack),
    diverter2: mm(P.div2X, axisDiv, zcDiv - DEC.anchorBack),
    paddle1: mm(P.div1X, axisDiv, G.face0 + DEC.anchorPaddle),
    paddle2: mm(P.div2X, axisDiv, G.face0 + DEC.anchorPaddle),
    valves: mm(V.x0 + 2 * V.pitch, vTop + V.h + DEC.coilLift, G.braceZ),
    chute1: mm(P.div1X, HB - DEC.anchorChute, CH.slot0 + DEC.anchorSlot),
    chute2: mm(P.div2X, HB - DEC.anchorChute, CH.slot0 + DEC.anchorSlot),
    chute3: mm(CH.slot0X + DEC.anchorSlot, HB - DEC.anchorChute, 0),
    panel: mm(PN.x, PN.postH + PN.h / 2, PN.z + DEC.anchorPanel),
    belt: mm(L / 2, HB, 0),
    identZone: mm(P.identX, HB, 0),
    diverter2Belt: mm(P.div2X, HB, 0),
    motor: mm(mX, drumY, MT.z),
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
    for (const [addr, m] of Object.entries(beamMesh)) setBase(m, I[addr] ? MAT.beamOn : MAT.beamOff);
    for (let k = 0; k < 5; k++) lightLed(coilLeds[k], !!Q[COILS[k]]);

    // classification register: one cone per occupied cell
    const db = (state.plc ?? state).DB?.DB_Seguimiento;
    markMeshes.forEach((m, n) => {
      const cls = db ? markClass(db, n) : null;
      m.visible = cls !== null;
      if (cls !== null && m.userData.base !== PART_MAT[cls]) setBase(m, PART_MAT[cls]);
    });

    // cylinders
    cylEj.setPos(cp.ejector);
    cylD1.setPos(cp.d1);
    cylD2.setPos(cp.d2);
    const press = (ext, ret) => (ext && !ret ? ['on', 'off'] : ret && !ext ? ['off', 'on'] : ['hold', 'hold']);
    cylEj.setPressure(...(Q[A.EJECTOR] ? ['on', 'off'] : ['off', 'off']));
    cylD1.setPressure(...press(!!Q[A.D1_EXTEND], !!Q[A.D1_RETRACT]));
    cylD2.setPressure(...press(!!Q[A.D2_EXTEND], !!Q[A.D2_RETRACT]));
    const M = (state.plc ?? state).M ?? {};
    const jam = M[MEM.M_FAULT] ? (M[MEM.M_D1_CMD] && !I[A.D1_EXT] ? 1 : M[MEM.M_D2_CMD] && !I[A.D2_EXT] ? 2 : 0) : 0;
    cylD1.setJam(jam === 1);
    cylD2.setJam(jam === 2);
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
        const tilt = G.chute.slope * clamp01((zz - CH.flatTo) / DEC.tiltBlend);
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
          m.position.set(L + s + SIN * lift, HB - CH.step - s * TAN + COS * lift, 0);
          m.rotation.z = -G.chute.slope;
        } else {
          const dx = chuteK === 1 ? P.div1X : P.div2X;
          const s = CH.slot0 + CH.pitch * col - CH.flatTo;
          m.position.set(dx, HB - CH.step - s * TAN + COS * lift, CH.flatTo + s + SIN * lift);
          m.rotation.x = G.chute.slope;
        }
        subs = PART_SUBS.chute;
      }
      m.userData.subs = subs;
      applyIso(m);
    }
    const alive = new Set(parts.map((p) => p.id));
    for (const [id, m] of partMeshes) {
      if (!alive.has(id)) {
        // the part left the simulation (chute emptied): drop its mesh; geometry and materials are shared
        root.remove(m);
        meshes.splice(meshes.indexOf(m), 1);
        partMeshes.delete(id);
      } else if (!seen.has(id) && m.visible) {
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
      beams.visible = name === 'sensores';
      marks.visible = name === 'memoria';
      allIso();
    },
    setCutaway(b) {
      for (const c of Object.values(cylinders)) c.setCut(!!b);
      allIso();
    },
    anchors,
    // world-space (m) boxes of every visible part of the station, for the callouts to keep clear of
    obstacles() {
      root.updateMatrixWorld(true);
      const out = [];
      for (const m of meshes) {
        let vis = true;
        for (let o = m; o && vis; o = o.parent) vis = o.visible;
        if (vis) out.push(new THREE.Box3().setFromObject(m));
      }
      return out;
    },
    root,
    cylinders,
    subsystems: SUBS,
  };
  beams.visible = false;
  marks.visible = false;
  allIso();
  return station;
}
