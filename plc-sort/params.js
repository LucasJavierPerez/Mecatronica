// Single source of truth for the sorting-station numbers (spec section 4).
// Units: mm, s, MPa unless the name says otherwise. No DOM, no three.js.

const deepFreeze = (o) => {
  for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v);
  return Object.freeze(o);
};

export const P = deepFreeze({
  part: { d: 40, h: 25 },
  paddleWidth: 30, // diverter paddle width along the belt (mm)
  beltWidth: 60, // lateral push distance across the belt (mm)
  fallMs: 300, // time a pushed part takes to drop into its chute
  belt: { length: 350, speed: 100 }, // speed in mm/s
  identX: 60,
  div1X: 200,
  div2X: 280,
  exitX: 350,
  encoderPitch: 20,
  cyl: { bore: 16, stroke: 50, pressure: 0.6, strokeTime: 0.2 },
  magazine: 8,
  chuteFull: 5,
  scanMs: 10,
  settleMs: 300, // S1 high from x = 30 mm: after 300 ms the part is centred on the sensors (x = identX)
  feedGapMs: 1500,
  watchdogMs: 1000,
  regLen: 16,
});

// Register cell holding a part at belt position x (cell 0 = identification zone).
const cellOf = (x) => Math.round((x - P.identX) / P.encoderPitch);

export const D = deepFreeze({
  cellOf,
  div1Cell: cellOf(P.div1X),
  div2Cell: cellOf(P.div2X),
  // (350 - 60) / 20 = 14.5: the exit sensor sees the part in cell 14, so floor.
  exitCell: Math.floor((P.exitX - P.identX) / P.encoderPitch),
  cylForceN: P.cyl.pressure * Math.PI * (P.cyl.bore / 2) ** 2, // MPa * mm^2 = N
  encoderPeriodMs: (P.encoderPitch / P.belt.speed) * 1000,
});

// Geometry of the 3D station (mm, scene x = belt direction, z = across the belt, y up; sim y maps to scene z).
// The belt is the strip z in [-30, 30]; the ejector/diverter cylinders and the magazine sit on -z, the chutes on +z.
// Everything that positions or sizes a mechanism, sensor, gantry, tube or chute comes from here and from P, so a
// collision is fixed with one number. Purely decorative sizes live in the frozen DEC block at the top of station.js.
const beltTop = 110; // belt surface above the floor
const rollerR = (P.encoderPitch * 8) / (2 * Math.PI); // 8 encoder slots per drum turn: one slot = one 20 mm pitch
export const G = deepFreeze({
  beltTop,
  beltThick: 6,
  profile: 20, // aluminium section 20 x 20
  railZ: 40, // rail centre offset from the belt axis
  railDrop: 6, // rail top below the belt surface
  railX: [-10, 360],
  legX: [0, 340],
  rollerR,
  encoderSlots: 8,
  encoderZ: 55,
  magazine: { x: P.part.d / 2, z: -P.cyl.stroke, postR: 3, clear: 3.5, height: 215 },
  // paddle and ejector pusher plates: thickness along z, height, gap above the belt
  paddle: { t: 5, h: 22, lift: 1, w: P.paddleWidth },
  pusher: { t: 4, h: 20, lift: 1, w: 24 },
  cyl: { r: 11, capR: 12, cap: 6, len: 90, rodR: 4, rodExp: 10, pistonT: 10, pistonLead: 8 },
  face0: -P.beltWidth / 2 - 15, // diverter paddle face when retracted (paddle touches a part at half stroke)
  braceZ: -170, // cross member behind the cylinders (valve island sits on it)
  valve: { x0: 100, pitch: 20, w: 100, d: 30, h: 30 },
  chute: { w: 56, wall: 3, wallH: 12, slope: (12 * Math.PI) / 180, start: 30, flatTo: 50, pitch: 44, perLayer: 6, slot0: 54, slot0X: 370, plate: 3, step: 3 },
  sensorGantryX: P.identX,
  sensorGantryZ: 70,
  feet: { w: 30, t: 4 },
  motor: { shaftR: 4, shaftLen: 60, shaftZ: -22, r: 26, len: 55, z: -80, boxW: 30, boxH: 14, boxD: 26, boxRise: 30, ledRise: 39, ledDz: 8 },
  encoder: { shaftR: 4, shaftLen: 30, shaftZ: 45, blockW: 26, blockT: 5, discT: 2, hubR: 5, hubT: 6, slotDepth: 10, slotEdge: 2, slotMargin: 4 },
  magPlate: { w: 52, t: 6, d: 46, railT: 5, railLen: 24, railBack: 10, stopH: 12, stopT: 3, stopGap: 6 },
  // sensor gantry: crossbar top above the belt, sensor face height, hanging pair offset, body/tip radii and lengths
  gantry: { top: 95, faceY: 40, pitch: 8, r: 6, tipR: 6.4, tipLen: 8, plugR: 1.6, plugLen: 8, sideR: 9, sideTipR: 9.4, sideTipLen: 8, sideAxisY: 12, gap: 4 },
  // translucent detection beams (S1/S2/S3/exit): radius where the beam meets the belt, the same across the belt for S1
  beam: { reach: 14 },
  // tracking-register markers above the belt: cone radius, height, gap between the cone tip and the part top
  mark: { r: 10, h: 16, lift: 4 },
  exitSensor: { inset: 5, offZ: 14, upright: 30, r: 7, tipR: 7.4, tipLen: 6, axisY: 12, gap: 4 },
  tube: { r: 1.8, lifts: [44, 46, 52, 58, 64], portY: 8, startZ: 6, portAbove: 4.5 },
  panel: {
    x: -95, z: 95, w: 170, h: 120, d: 60, postH: 150, tilt: (25 * Math.PI) / 180,
    footW: 40, footT: 4, housingDrop: 10, housingZ: 14,
    // pushbutton layout on the face (mm from its centre) and button radii; plunger travel when pressed
    btn: { y: -14, r: 11, travel: 3, start: -66, stop: -26, reset: 14, estop: 58, estopR: 17, estopTravel: 6, lampR: 8, lampY: 34, lampX: [-50, 0, 50] },
  },
});

// Callout labels with leader lines over the 3D view (layout px of the 1600 x 900 console grid).
export const CALLOUT = deepFreeze({
  region: { x0: 278, x1: 1262, y0: 108, y1: 606 }, // where labels may sit: inside the free area, clear of the top chip and caption
  charW: 8.6, padX: 16, h: 26, // label box estimate from its text length (14 px bold)
  dists: [44, 78, 120], // gaps between anchor and label tried in turn
  turns: [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1, Math.PI], // direction turns (rad) tried at each gap, around the outward direction
  gap: 6, // clearance kept between labels, and from labels to anchors and station parts (px)
  scanStep: 8, // grid step (px) of the fallback scan of the free region for a spot clear of every station part
  maxLeader: 260, // longest leader (px) the fallback scan accepts
  heroTol: 0.03, // how close to the hero camera the view must be for the labels to show
});
