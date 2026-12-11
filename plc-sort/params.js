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
  settleMs: 50,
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
// Everything the station draws is derived from here and from P, so a collision is fixed with one number.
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
  chute: { w: 56, wall: 3, wallH: 12, slope: (12 * Math.PI) / 180, start: 30, flatTo: 50, pitch: 44, perLayer: 6, slot0: 54, slot0X: 370, plate: 3 },
  sensorGantryX: P.identX,
  sensorGantryZ: 70,
  panel: { x: -95, z: 95, w: 170, h: 120, d: 60, postH: 150, tilt: (25 * Math.PI) / 180 },
});
