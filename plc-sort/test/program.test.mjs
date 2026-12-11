import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlc, scan, read } from '../plc.js';
import { PROGRAM, SUBSYSTEM_RUNGS, MEM } from '../program.js';
import { ADDR } from '../io.js';
import { P, D } from '../params.js';

const A = ADDR;
// Quiescent field: STOP/E-STOP closed (NC wired -> 1), all cylinders retracted.
const REST = { [A.STOP]: true, [A.ESTOP]: true, [A.EJ_RET]: true, [A.D1_RET]: true, [A.D2_RET]: true, [A.MAG_NOT_EMPTY]: true };

function station() {
  const plc = createPlc(PROGRAM);
  const inp = { ...REST };
  const run = (n = 1, patch = {}) => {
    Object.assign(inp, patch);
    for (let i = 0; i < n; i++) scan(plc, inp, P.scanMs);
  };
  const pulse = (key, scans = 2) => { run(scans, { [key]: true }); run(2, { [key]: false }); };
  const edges = (n) => { for (let i = 0; i < n; i++) pulse(A.ENCODER, 1); };
  const q = (a) => read(plc, a);
  return { plc, inp, run, pulse, edges, q };
}
const started = () => { const st = station(); st.run(2); st.pulse(A.START); return st; };
// Place a part in cell 0 and sensors back to zero.
const identify = (st, { metal, red }) => {
  st.run(1, { [A.S1_PRESENT]: true, [A.S2_METAL]: metal, [A.S3_RED]: red });
  st.run(P.settleMs / P.scanMs + 1);
  st.run(1, { [A.S1_PRESENT]: false, [A.S2_METAL]: false, [A.S3_RED]: false });
};

test('START with STOP and E-STOP closed runs belt and lamp; STOP opened stops them', () => {
  const st = station();
  st.run(2);
  assert.equal(st.q(A.BELT), false);
  st.pulse(A.START);
  assert.equal(st.q(A.BELT), true);
  assert.equal(st.q(A.LAMP_RUN), true);
  st.run(5);
  assert.equal(st.q(A.BELT), true, 'self-held');
  st.run(1, { [A.STOP]: false });
  assert.equal(st.q(A.BELT), false);
  assert.equal(st.q(A.LAMP_RUN), false);
});

test('E-STOP latched: START does nothing until released and RESET, then START', () => {
  const st = station();
  st.run(1, { [A.ESTOP]: false });
  for (let i = 0; i < 100; i++) { st.pulse(A.START, 1); }
  assert.equal(st.q(A.BELT), false);
  assert.equal(st.q(A.LAMP_FAULT), true);
  st.run(1, { [A.ESTOP]: true });
  assert.equal(st.q(A.LAMP_FAULT), true, 'still latched after release');
  st.pulse(A.START);
  assert.equal(st.q(A.BELT), false, 'START alone does nothing');
  st.pulse(A.RESET);
  assert.equal(st.q(A.LAMP_FAULT), false);
  assert.equal(st.q(A.BELT), false);
  st.pulse(A.START);
  assert.equal(st.q(A.BELT), true);
});

test('E-STOP while running drops belt and ejector command', () => {
  const st = started();
  st.run(160, {}); // feeder gap elapses
  assert.equal(st.q(A.EJECTOR), true);
  st.run(1, { [A.ESTOP]: false });
  assert.equal(st.q(A.BELT), false);
  assert.equal(st.q(A.EJECTOR), false);
});

test('S1 with S2 held for settleMs writes cell 0; 7 edges set Q0.2 on that edge; I1.3 resets it', () => {
  const st = started();
  const settleScans = P.settleMs / P.scanMs;
  st.run(1, { [A.S1_PRESENT]: true, [A.S2_METAL]: true });
  st.run(settleScans - 3);
  assert.equal(st.q(`DB_Seguimiento.present[0]`), false, 'not before settle');
  st.run(5);
  assert.equal(st.q('DB_Seguimiento.present[0]'), true);
  assert.equal(st.q('DB_Seguimiento.metal[0]'), true);
  assert.equal(st.q('DB_Seguimiento.red[0]'), false);
  st.run(1, { [A.S1_PRESENT]: false, [A.S2_METAL]: false });
  st.edges(D.div1Cell - 1);
  assert.equal(st.q(A.D1_EXTEND), false);
  st.pulse(A.ENCODER, 1);
  assert.equal(st.q(A.D1_EXTEND), true);
  assert.equal(st.q(A.D1_RETRACT), false);
  st.run(1, { [A.D1_RET]: false });
  st.run(1, { [A.D1_EXT]: true });
  assert.equal(st.q(A.D1_EXTEND), false);
  st.run(1, { [A.D1_EXT]: false });
  assert.equal(st.q(A.D1_RETRACT), true, 'drives back until the retracted reed');
  st.run(1, { [A.D1_RET]: true });
  assert.equal(st.q(A.D1_RETRACT), false);
});

test('red part reaches diverter 2 at its cell; black part triggers neither', () => {
  const st = started();
  identify(st, { metal: false, red: true });
  st.edges(D.div2Cell - 1);
  assert.equal(st.q(A.D2_EXTEND), false);
  assert.equal(st.q(A.D1_EXTEND), false);
  st.pulse(A.ENCODER, 1);
  assert.equal(st.q(A.D2_EXTEND), true);
  assert.equal(st.q(A.D1_EXTEND), false);

  const b = started();
  identify(b, { metal: false, red: false });
  b.edges(15);
  assert.equal(b.q(A.D1_EXTEND), false);
  assert.equal(b.q(A.D2_EXTEND), false);
});

test('metal part (also reads red) goes to diverter 1 only', () => {
  const st = started();
  identify(st, { metal: true, red: true });
  st.edges(D.div2Cell);
  assert.equal(st.q(A.D2_EXTEND), false);
});

test('5 chute-1 counts: M_FULL drops M_RUN and the belt, amber lamp; RESET clears but needs START', () => {
  const st = started();
  for (let i = 0; i < P.chuteFull; i++) st.pulse(A.D1_EXT);
  assert.equal(st.q(MEM.M_FULL), true);
  assert.equal(st.q(MEM.M_RUN), false);
  assert.equal(st.q(A.BELT), false);
  assert.equal(st.q(A.LAMP_FULL), true);
  st.pulse(A.START);
  assert.equal(st.q(MEM.M_RUN), false, 'START while full does nothing');
  st.pulse(A.RESET);
  assert.equal(st.q(A.LAMP_FULL), false);
  assert.equal(st.q(A.BELT), false, 'RESET alone does not restart the line');
  st.pulse(A.START);
  assert.equal(st.q(A.BELT), true);
});

test('chute counters: C2 counts the red reed, C3 counts the exit sensor on the falling edge; each fills M_FULL', () => {
  for (const [reed, counter] of [[A.D2_EXT, 'C2']]) {
    const st = started();
    for (let i = 0; i < P.chuteFull; i++) {
      assert.equal(st.q(MEM.M_FULL), false);
      st.pulse(reed);
    }
    assert.equal(st.plc.C[counter].cv, P.chuteFull);
    assert.equal(st.q(MEM.M_FULL), true);
  }
  const st = started();
  for (let i = 0; i < P.chuteFull; i++) {
    st.run(3, { [A.EXIT]: true });
    assert.equal(st.plc.C.C3.cv, i, 'the rising edge does not count');
    assert.equal(st.q(MEM.M_FULL), false);
    st.run(1, { [A.EXIT]: false });
    assert.equal(st.plc.C.C3.cv, i + 1, 'the part left the sensor: counted');
  }
  assert.equal(st.q(MEM.M_FULL), true);
});

test('FAULT survives E-stop + RESET while a diverter order is unfinished; START cannot run during FAULT', () => {
  const st = started();
  identify(st, { metal: true, red: false });
  st.edges(D.div1Cell);
  st.run(1, { [A.D1_RET]: false }); // cylinder stuck half way, reed never arrives
  st.run(P.watchdogMs / P.scanMs + 2);
  assert.equal(st.q(MEM.M_FAULT), true);
  st.run(1, { [A.ESTOP]: false });
  st.run(5);
  st.run(1, { [A.ESTOP]: true });
  st.pulse(A.RESET);
  assert.equal(st.q(MEM.M_FAULT), true, 'cause still present: RESET must not clear the fault');
  st.pulse(A.START);
  assert.equal(st.q(MEM.M_RUN), false);
  assert.equal(st.q(A.BELT), false);
  st.run(1, { [A.D1_EXT]: true }); // the cause goes away
  st.run(1, { [A.D1_EXT]: false });
  st.pulse(A.RESET);
  assert.equal(st.q(MEM.M_FAULT), false);
  st.pulse(A.START);
  assert.equal(st.q(MEM.M_RUN), true);
});

test('stuck diverter: watchdog -> FAULT stops the run; RESET only works once the cause is gone', () => {
  const st = started();
  identify(st, { metal: true, red: false });
  st.edges(D.div1Cell);
  assert.equal(st.q(A.D1_EXTEND), true);
  st.run(P.watchdogMs / P.scanMs + 2);
  assert.equal(st.q(MEM.M_FAULT), true);
  assert.equal(st.q(A.LAMP_FAULT), true);
  assert.equal(st.q(MEM.M_RUN), false);
  assert.equal(st.q(A.BELT), false);
  st.pulse(A.RESET);
  assert.equal(st.q(MEM.M_FAULT), true, 'cause still present');
  st.run(1, { [A.D1_EXT]: true }); // cylinder reaches its reed, command reset
  st.pulse(A.RESET);
  assert.equal(st.q(MEM.M_FAULT), false);
  assert.equal(st.q(A.LAMP_FAULT), false);
});

test('feeder: fires after feedGapMs with clear entry, resets at the extended reed', () => {
  const st = started();
  st.run(P.feedGapMs / P.scanMs - 5);
  assert.equal(st.q(A.EJECTOR), false);
  st.run(10);
  assert.equal(st.q(A.EJECTOR), true);
  st.run(1, { [A.EJ_RET]: false });
  st.run(1, { [A.EJ_EXT]: true });
  assert.equal(st.q(A.EJECTOR), false);
});

test('feeder blocked by S1 or empty magazine', () => {
  for (const patch of [{ [A.S1_PRESENT]: true }, { [A.MAG_NOT_EMPTY]: false }]) {
    const st = started();
    st.run(200, patch);
    assert.equal(st.q(A.EJECTOR), false);
  }
});

test('rung comments, ids and subsystem map', () => {
  const ids = new Set(PROGRAM.map((r) => r.id));
  assert.equal(ids.size, PROGRAM.length, 'unique ids');
  for (const r of PROGRAM) {
    assert.ok(typeof r.comment === 'string' && r.comment.length > 10, r.id);
    assert.ok(/[áéíóúñ]|\b(el|la|los|de|con|si|en|y|o|mientras|cada)\b/.test(r.comment), `${r.id} looks Spanish`);
  }
  assert.deepEqual(Object.keys(SUBSYSTEM_RUNGS),
    ['arranque', 'alimentador', 'sensores', 'memoria', 'desviadores', 'contadores', 'scan']);
  assert.equal(SUBSYSTEM_RUNGS.scan, 'all');
  for (const [k, list] of Object.entries(SUBSYSTEM_RUNGS)) {
    if (k === 'scan') continue;
    assert.ok(list.length > 0);
    for (const id of list) assert.ok(ids.has(id), `${k}: ${id}`);
  }
});

test('the Memoria subsystem lists the identification write and both diverter set rungs', () => {
  for (const id of ['track_shift', 'ident_write', 'd1_set', 'd2_set']) assert.ok(SUBSYSTEM_RUNGS.memoria.includes(id), id);
});
