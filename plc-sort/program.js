// The sorting-station ladder program, as data for the interpreter in plc.js.
// Rungs run top to bottom every scan, so the order below matters and is part
// of the design (comments say where). Comments are Spanish: they are shown to
// students above each rung.

import { ADDR } from './io.js';
import { P, D } from './params.js';

const A = ADDR;
const DB = 'DB_Seguimiento';

// Memory map. M0.x = states, M1.x = edge memories of P contacts.
export const MEM = Object.freeze({
  M_RUN: 'M0.0',
  M_FAULT: 'M0.1',
  M_FULL: 'M0.2',
  M_ESTOP: 'M0.3',
  M_ENC: 'M0.4', // one-scan pulse: "encoder edge happened in this scan"
  M_D1_CMD: 'M0.5', // pending extend order, diverter 1
  M_D2_CMD: 'M0.6', // pending extend order, diverter 2
  EDGE_ENC: 'M1.0',
  EDGE_IDENT: 'M1.1',
  EDGE_C1: 'M1.2',
  EDGE_C2: 'M1.3',
  EDGE_C3: 'M1.4',
});

// Spanish descriptions for the UI (memory bits, timers, counters).
export const MEM_DESC = Object.freeze({
  [MEM.M_RUN]: 'Marcha (memoria de autorretención)',
  [MEM.M_FAULT]: 'Falla enclavada (watchdog)',
  [MEM.M_FULL]: 'Alguna rampa llena',
  [MEM.M_ESTOP]: 'Emergencia enclavada',
  [MEM.M_ENC]: 'Pulso de un scan: flanco del encoder',
  [MEM.M_D1_CMD]: 'Orden pendiente de extender el desviador 1',
  [MEM.M_D2_CMD]: 'Orden pendiente de extender el desviador 2',
  [MEM.EDGE_ENC]: 'Memoria de flanco del encoder (I1.7)',
  [MEM.EDGE_IDENT]: 'Memoria de flanco del fin de asentamiento',
  [MEM.EDGE_C1]: 'Memoria de flanco: desviador 1 extendido',
  [MEM.EDGE_C2]: 'Memoria de flanco: desviador 2 extendido',
  [MEM.EDGE_C3]: 'Memoria de flanco: sensor de salida',
  T_gap: 'Temporizador: separación entre piezas',
  T_settle: 'Temporizador: asentamiento bajo los sensores',
  T_wd: 'Temporizador: watchdog de cilindros',
  C1: 'Contador: rampa 1 (metálicas)',
  C2: 'Contador: rampa 2 (rojas)',
  C3: 'Contador: rampa 3 (negras)',
});

// Numbers quoted in the Spanish comments come from P so a retuned station never leaves a stale comment.
const secEs = (ms) => `${ms / 1000}`.replace('.', ',') + ' s';
const cellFormula = (x) => `(${x} - ${P.identX}) / ${P.encoderPitch}`;

const { M_RUN, M_FAULT, M_FULL, M_ESTOP, M_ENC, M_D1_CMD, M_D2_CMD } = MEM;
const no = (addr) => ({ no: addr });
const nc = (addr) => ({ nc: addr });
const s = (...n) => ({ s: n });
const p = (...n) => ({ p: n });
const rung = (id, comment, net, ...out) => ({ id, comment, net, out });

export const PROGRAM = [
  rung('estop_set',
    'Emergencia: el pulsador está cableado NC, así que en reposo I0.2 = 1 y al pulsarlo (o si se corta el cable) I0.2 = 0. Para detectar ese 0 se usa un contacto NC del programa, que conduce cuando I0.2 = 0, y se enclava M_ESTOP.',
    nc(A.ESTOP), { set: M_ESTOP }),
  rung('estop_reset',
    'Solo RESET libera la emergencia, y únicamente con el hongo ya rearmado (I0.2 = 1). Soltar el hongo solo no rearma nada.',
    s(no(A.RESET), no(A.ESTOP)), { reset: M_ESTOP }),

  rung('watchdog',
    `Vigilancia: si una orden de extender está activa y el reed de extendido no llega en ${secEs(P.watchdogMs)} (cilindro trabado), el temporizador T_wd vence. Un solo T_wd vigila los tres cilindros (desviador 1, desviador 2 y expulsor): alcanza con que uno esté trabado.`,
    p(
      s(no(A.D1_EXTEND), nc(A.D1_EXT)),
      s(no(A.D2_EXTEND), nc(A.D2_EXT)),
      s(no(A.EJECTOR), nc(A.EJ_EXT)),
    ),
    { ton: 'T_wd', pt: P.watchdogMs }),
  rung('fault_set',
    'Falla: al vencer el watchdog se enclava M_FAULT. Detiene la marcha y anula la orden del expulsor (rama feed_reset), pero no las de los desviadores: así la pieza que está en camino igual se clasifica y el watchdog sigue midiendo.',
    no('T_wd'), { set: M_FAULT }),
  rung('fault_reset',
    'RESET borra la falla solo si el hongo está rearmado, el watchdog no vence y ningún desviador tiene una orden sin terminar (orden pendiente y reed de extendido sin llegar). Sin esa última condición, apretar la emergencia (que apaga Q0.2 y Q0.4 y reinicia el watchdog) dejaría borrar una falla cuya causa sigue ahí. El expulsor no hace falta: su orden se cancela con la falla.',
    s(
      no(A.RESET), no(A.ESTOP), nc('T_wd'),
      p(nc(M_D1_CMD), no(A.D1_EXT)),
      p(nc(M_D2_CMD), no(A.D2_EXT)),
    ),
    { reset: M_FAULT }),

  rung('run',
    'Marcha con autorretención: (START o M_RUN) y STOP y hongo. STOP e I0.2 están cableados NC (valen 1 en reposo), por eso aquí van como contactos NA: conducen mientras no se pulsan. Contrasta con la emergencia, que busca el 0 con un contacto NC. Lo bloquean M_ESTOP, M_FAULT y M_FULL: con una rampa llena la marcha se pierde y hay que vaciarla, dar RESET y volver a dar START.',
    s(p(no(A.START), no(M_RUN)), no(A.STOP), no(A.ESTOP), nc(M_ESTOP), nc(M_FAULT), nc(M_FULL)),
    { coil: M_RUN }),

  rung('count_c1',
    'Rampa 1: cuenta cada flanco ascendente del reed de extendido del desviador 1, es decir, cada carrera del desviador (normalmente una pieza metálica). Cuenta carreras, no piezas: si el desviador extiende sin empujar nada, igual suma. RESET pone el contador a cero.',
    { pos: A.D1_EXT, mem: MEM.EDGE_C1 }, { ctu: 'C1', pv: P.chuteFull, r: A.RESET }),
  rung('count_c2',
    'Rampa 2: igual, cuenta las carreras del desviador 2 por el flanco de su reed de extendido (normalmente una pieza roja cada una).',
    { pos: A.D2_EXT, mem: MEM.EDGE_C2 }, { ctu: 'C2', pv: P.chuteFull, r: A.RESET }),
  rung('count_c3',
    'Rampa 3: cuenta con el sensor de salida las piezas que terminan de caer por el extremo de la cinta (normalmente las negras). Cuenta en el flanco descendente (contacto N): la pieza se cuenta cuando termina de pasar, no cuando recién la ve.',
    { neg: A.EXIT, mem: MEM.EDGE_C3 }, { ctu: 'C3', pv: P.chuteFull, r: A.RESET }),
  rung('full',
    `Rampa llena: si cualquiera de los tres contadores llegó al valor preestablecido (${P.chuteFull} piezas), M_FULL = 1. C1 y C2 cuentan carreras de su desviador y C3 piezas que salen por el extremo de la cinta.`,
    p(no('C1'), no('C2'), no('C3')), { coil: M_FULL }),

  rung('belt',
    'Cinta: gira mientras haya marcha y ninguna rampa llena.',
    s(no(M_RUN), nc(M_FULL)), { coil: A.BELT }),

  rung('feed_gap',
    `Separación: el temporizador T_gap (${secEs(P.feedGapMs)}) cuenta con la marcha activa, el expulsor retraído y sin orden de expulsar. Fija la distancia entre piezas.`,
    s(no(M_RUN), nc(A.EJECTOR), no(A.EJ_RET)), { ton: 'T_gap', pt: P.feedGapMs }),
  rung('feed_set',
    'Alimentador: se ordena expulsar cuando hay marcha, rampas libres, separación cumplida, almacén con piezas, expulsor retraído y la entrada de la cinta libre (S1 = 0). Ojo: si S1 queda pegado en 1, el alimentador deja de expulsar. ¿Por qué no entra ninguna pieza?',
    s(no(M_RUN), nc(M_FULL), no('T_gap'), no(A.MAG_NOT_EMPTY), no(A.EJ_RET), nc(A.S1_PRESENT)),
    { set: A.EJECTOR }),
  rung('feed_reset',
    'La orden del expulsor se borra al llegar al reed de extendido, o si se pierde la marcha (falla, parada o emergencia). El resorte lo devuelve.',
    p(no(A.EJ_EXT), nc(M_RUN)), { reset: A.EJECTOR }),

  rung('track_shift',
    `Seguimiento: en cada flanco ascendente del encoder (I1.7, un pulso cada ${P.encoderPitch} mm) se desplaza el registro DB_Seguimiento una celda. M_ENC dura un solo scan y avisa a los desviadores, que van más abajo para leer el registro ya desplazado.`,
    { pos: A.ENCODER, mem: MEM.EDGE_ENC },
    { call: 'shift', db: DB, len: P.regLen }, { coil: M_ENC }),

  rung('ident_settle',
    `Identificación: con S1 activo corre ${P.settleMs} ms (T_settle): la pieza avanza hasta quedar centrada bajo S1, S2 y S3 antes de leer.`,
    no(A.S1_PRESENT), { ton: 'T_settle', pt: P.settleMs }),
  rung('ident_write',
    'Al cumplirse T_settle (flanco) se escribe la clase de la pieza en la celda 0: presente, metálica (S2) y roja (S3). Va después del desplazamiento para que la celda 0 quede intacta en este scan.',
    { pos: 'T_settle', mem: MEM.EDGE_IDENT },
    { write: { db: DB, index: 0, fields: { present: true, metal: A.S2_METAL, red: A.S3_RED } } }),

  rung('d1_set',
    `Desviador 1: en el pulso del encoder, si la celda ${D.div1Cell} tiene una pieza metálica, se enclava la ORDEN de extender (M_D1_CMD). Lee la celda ${D.div1Cell} = ${cellFormula(P.div1X)}. La orden es una memoria, distinta de la salida física Q0.2.`,
    s(no(M_ENC), no(`${DB}.present[${D.div1Cell}]`), no(`${DB}.metal[${D.div1Cell}]`)),
    { set: M_D1_CMD }),
  rung('d1_reset',
    'La orden pendiente se borra solo al llegar al reed de extendido (I1.3). La emergencia NO la borra: así, tras rearmar, el desviador termina su carrera y la pieza se clasifica bien.',
    no(A.D1_EXT), { reset: M_D1_CMD }),
  rung('d1_out',
    'Salida Q0.2 = orden pendiente y no emergencia. En emergencia la salida cae y el cilindro se queda donde está, pero la orden sigue pendiente. El watchdog vigila Q0.2, por eso no vence con la salida apagada.',
    s(no(M_D1_CMD), nc(M_ESTOP)), { coil: A.D1_EXTEND }),
  rung('d1_retract',
    'Retroceso del desviador 1: Q0.3 empuja hacia atrás mientras no haya orden pendiente, no esté en el reed de retraído y no haya emergencia.',
    s(nc(M_D1_CMD), nc(A.D1_RET), nc(M_ESTOP)), { coil: A.D1_RETRACT }),

  rung('d2_set',
    `Desviador 2: en el pulso del encoder, si la celda ${D.div2Cell} tiene una pieza roja y no metálica, se enclava la orden de extender (M_D2_CMD). Lee la celda ${D.div2Cell} = ${cellFormula(P.div2X)}.`,
    s(no(M_ENC), no(`${DB}.present[${D.div2Cell}]`), no(`${DB}.red[${D.div2Cell}]`), nc(`${DB}.metal[${D.div2Cell}]`)),
    { set: M_D2_CMD }),
  rung('d2_reset',
    'La orden pendiente se borra solo al llegar al reed de extendido (I1.5), nunca por la emergencia.',
    no(A.D2_EXT), { reset: M_D2_CMD }),
  rung('d2_out',
    'Salida Q0.4 = orden pendiente y no emergencia, igual que el desviador 1.',
    s(no(M_D2_CMD), nc(M_ESTOP)), { coil: A.D2_EXTEND }),
  rung('d2_retract',
    'Retroceso del desviador 2, igual que el 1 con M_D2_CMD e I1.4.',
    s(nc(M_D2_CMD), nc(A.D2_RET), nc(M_ESTOP)), { coil: A.D2_RETRACT }),

  rung('lamp_run', 'Lámpara verde: en marcha.', no(M_RUN), { coil: A.LAMP_RUN }),
  rung('lamp_fault', 'Lámpara roja: falla o emergencia.', p(no(M_FAULT), no(M_ESTOP)), { coil: A.LAMP_FAULT }),
  rung('lamp_full', 'Lámpara ámbar: alguna rampa llena.', no(M_FULL), { coil: A.LAMP_FULL }),
];

export const SUBSYSTEM_RUNGS = Object.freeze({
  arranque: ['estop_set', 'estop_reset', 'watchdog', 'fault_set', 'fault_reset', 'run', 'belt', 'lamp_run', 'lamp_fault'],
  alimentador: ['feed_gap', 'feed_set', 'feed_reset'],
  sensores: ['ident_settle', 'ident_write'],
  memoria: ['track_shift', 'ident_write', 'd1_set', 'd2_set'],
  desviadores: ['d1_set', 'd1_reset', 'd1_out', 'd1_retract', 'd2_set', 'd2_reset', 'd2_out', 'd2_retract'],
  contadores: ['count_c1', 'count_c2', 'count_c3', 'full', 'lamp_full'],
  scan: 'all',
});
