// What is going on and what to do next, in plain Spanish, from the state of the PLC and the injected faults.
// Pure: {level, title, cause, steps: [{text, done, on}], next, jam}. `on` / `next` name the console control to use
// (start, reset, estop, chutes, faults); jam is the diverter (1 | 2) that did not reach its reed, or 0.
import {ADDR as A} from './io.js';
import {MEM} from './program.js';
import {P} from './params.js';

const secs = (ms) => (ms / 1000).toString().replace('.', ',');
const STUCK = {
  'S1:stuck0': 'S1 no ve ninguna pieza: nadie las identifica y todas siguen hasta la rampa 3.',
  'S1:stuck1': 'S1 cree que siempre hay una pieza en la entrada: el alimentador no manda otra.',
  'S2:stuck0': 'S2 no reconoce el metal: las piezas metálicas terminan en la rampa 3.',
  'S2:stuck1': 'S2 ve metal en todas las piezas: todas terminan en la rampa 1.',
  'S3:stuck0': 'S3 no reconoce el rojo: las piezas rojas terminan en la rampa 3.',
  'S3:stuck1': 'S3 ve rojo en todas las piezas: las negras terminan en la rampa 2.',
};

export function diagnose({I = {}, M = {}, C = {}, faults = {}, buttons = {}, chutes = [0, 0, 0]}) {
  const out = (level, title, cause, steps = [], jam = 0) => ({level, title, cause, steps, jam, next: steps.find((s) => !s.done)?.on ?? null});
  const reset = {text: 'Apretá RESET', on: 'reset', done: false};
  const start = {text: 'Apretá MARCHA', on: 'start', done: false};

  if (M[MEM.M_ESTOP]) {
    return out('alarm', 'Parada de emergencia', 'Las salidas a los motores y cilindros están apagadas. Soltar el hongo no alcanza: hay que rearmar.',
      [{text: 'Soltá el hongo', on: 'estop', done: !buttons.estop}, reset, start]);
  }
  if (M[MEM.M_FAULT]) {
    const jam = M[MEM.M_D1_CMD] && !I[A.D1_EXT] ? 1 : M[MEM.M_D2_CMD] && !I[A.D2_EXT] ? 2 : 0;
    if (jam) {
      const [q, r] = jam === 1 ? [A.D1_EXTEND, A.D1_EXT] : [A.D2_EXTEND, A.D2_EXT];
      return out('alarm', `Desviador ${jam} trabado`, `${q} dio la orden, pero ${r} no confirmó la carrera en ${secs(P.watchdogMs)} s.`,
        [{text: `Destrabá el desviador ${jam} con Quitar fallas`, on: 'faults', done: !faults[`d${jam}Blocked`]}, reset, start], jam);
    }
    return out('alarm', 'Falla memorizada', 'La causa ya no está, pero M_FAULT sigue en 1 hasta el RESET.',
      [{text: 'Causa resuelta', on: 'faults', done: true}, reset, start]);
  }
  if (M[MEM.M_FULL]) {
    const n = ['C1', 'C2', 'C3'].filter((c) => C[c]?.q).map((c) => c[1]).join(' y ');
    return out('alarm', `Rampa ${n} llena`, 'RESET pone los tres contadores en cero: por eso conviene vaciar las tres rampas.',
      [{text: 'Vaciá las rampas', on: 'chutes', done: chutes.every((c) => c === 0)}, reset, start]);
  }
  const stuck = ['S1', 'S2', 'S3'].find((k) => faults[k]);
  if (stuck) {
    return out('note', `${stuck} trabado en ${faults[stuck] === 'stuck1' ? 1 : 0}`, `${STUCK[`${stuck}:${faults[stuck]}`]} El PLC no se entera.`, M[MEM.M_RUN] ? [] : [start]);
  }
  const blocked = faults.d1Blocked ? 1 : faults.d2Blocked ? 2 : 0;
  if (blocked) {
    return out('note', `Desviador ${blocked} trabado`, `Todavía no se nota: va a fallar cuando le llegue una pieza ${blocked === 1 ? 'metálica' : 'roja'}.`, M[MEM.M_RUN] ? [] : [start]);
  }
  if (M[MEM.M_RUN]) return out('run', 'En marcha', 'La estación clasifica piezas. Probá provocar una falla.');
  return out('stop', 'Detenida', 'La estación espera la orden de marcha.', [start]);
}
