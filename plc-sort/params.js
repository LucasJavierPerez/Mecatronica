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
