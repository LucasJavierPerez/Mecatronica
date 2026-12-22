// Which rung just acted: the one the overview shows under the 3D. Pure observation of the scan trace, never an input
// to the program. A rung "fires" when its net starts conducting; its trace is kept from that scan, because most of
// these rungs conduct for a single 10 ms scan and nobody could see them otherwise.
const HOLD_MS = 800; // a less important rung waits this long before it replaces the one on show

// rank: who wins when several fire close together. until: memory bit that keeps an alarm on show while it is set.
export const SPOTS = Object.freeze({
  estop_set: {rank: 5, until: 'M0.3', text: 'Se apretó la emergencia: I0.2 cayó a 0 y se memoriza M_ESTOP.'},
  fault_set: {rank: 5, until: 'M0.1', text: 'Venció el watchdog: un cilindro no llegó a tiempo y se memoriza la falla.'},
  full: {rank: 4, until: 'M0.2', text: 'Un contador llegó a su valor preestablecido: hay una rampa llena.'},
  run: {rank: 3, text: 'MARCHA: M_RUN se sostiene a sí misma aunque se suelte el pulsador.'},
  d1_set: {rank: 2, text: 'La pieza metálica llegó a la celda del desviador 1: se ordena extender.'},
  d2_set: {rank: 2, text: 'La pieza roja llegó a la celda del desviador 2: se ordena extender.'},
  count_c1: {rank: 2, text: 'El desviador 1 completó su carrera: C1 suma uno.'},
  count_c2: {rank: 2, text: 'El desviador 2 completó su carrera: C2 suma uno.'},
  count_c3: {rank: 2, text: 'Una pieza salió por el extremo de la cinta: C3 suma uno.'},
  ident_write: {rank: 1, text: 'Los sensores ya leyeron la pieza: su clase se guarda en la celda 0.'},
  feed_set: {rank: 1, text: 'Se cumplen todas las condiciones: el expulsor manda otra pieza a la cinta.'},
});
const IDS = Object.keys(SPOTS);

// spot: {id, t, trace} on show, or null. prev / next: traces of the last scan and of this one. M: memory bits.
export function nextSpot(spot, prev, next, M, t) {
  let hit = null;
  for (const id of IDS) {
    const key = `${id}.net`;
    if (next[id]?.[key] && !prev[id]?.[key] && (!hit || SPOTS[id].rank > SPOTS[hit].rank)) hit = id;
  }
  if (!hit) return spot;
  if (spot) {
    const cur = SPOTS[spot.id];
    if (cur.until && M[cur.until] && SPOTS[hit].rank < cur.rank) return spot;
    if (SPOTS[hit].rank < cur.rank && t - spot.t < HOLD_MS) return spot;
  }
  return {id: hit, t, trace: next[hit]};
}
