// Generic Siemens-style ladder (LD) interpreter. No DOM, no three.js, no clock.
//
// Rung: { id, comment, net, out }
//   net : { s:[...] } series | { p:[...] } parallel | { no:addr } | { nc:addr }
//         | { pos:addr, mem:addr }  (rising-edge P contact)
//         | { neg:addr, mem:addr }  (falling-edge N contact)
//   out : [{coil}|{set}|{reset}|{ton,pt}|{ctu,pv,r}|{call:'shift',db,len}|{write:{db,index,fields}}]
//
// Addresses: I*/Q*/M* bits, timer/counter names (read their q), and register
// cells "DB_Seguimiento.<present|metal|red>[i]". Unknown/unset bits read false.
//
// Keys (stable, deterministic): root net "<rid>.net", its children "<rid>.n<i>",
// deeper nodes "<parentKey>.n<i>"; outputs "<rid>.o<i>".

const DB_NAME = 'DB_Seguimiento';
const FIELDS = ['present', 'metal', 'red'];
const DB_ADDR = /^(\w+)\.(present|metal|red)\[(\d+)\]$/;

function assignKeys(rung) {
  const walk = (node, key) => {
    node.key = key;
    const kids = node.s || node.p;
    if (kids) kids.forEach((k, i) => walk(k, `${key === `${rung.id}.net` ? rung.id : key}.n${i}`));
  };
  walk(rung.net, `${rung.id}.net`);
  rung.out.forEach((o, i) => { o.key = `${rung.id}.o${i}`; });
}

export function createPlc(program, opts = {}) {
  const prog = structuredClone(program);
  prog.forEach(assignKeys);
  const outs = prog.flatMap((r) => r.out);
  const shiftLen = outs.find((o) => o.call === 'shift' && o.len)?.len;
  const regLen = opts.regLen ?? shiftLen ?? 16;
  const plc = { I: {}, Q: {}, M: {}, T: {}, C: {}, DB: {}, program: prog };
  plc.DB[DB_NAME] = Object.fromEntries(FIELDS.map((f) => [f, new Array(regLen).fill(false)]));
  for (const o of outs) {
    if (o.ton) plc.T[o.ton] = { in: false, et: 0, q: false, pt: o.pt };
    if (o.ctu) {
      // prevEn is an ordinary field so it survives structuredClone.
      plc.C[o.ctu] = { cv: 0, q: false, pv: o.pv, prevEn: false };
    }
  }
  return plc;
}

export function read(plc, addr) {
  if (plc.T[addr]) return plc.T[addr].q;
  if (plc.C[addr]) return plc.C[addr].q;
  const m = DB_ADDR.exec(addr);
  if (m) return !!plc.DB[m[1]]?.[m[2]]?.[Number(m[3])];
  switch (addr[0]) {
    case 'I': return !!plc.I[addr];
    case 'Q': return !!plc.Q[addr];
    case 'M': return !!plc.M[addr];
    default: return false;
  }
}

function writeBit(plc, addr, v) {
  const img = addr[0] === 'Q' ? plc.Q : addr[0] === 'M' ? plc.M : null;
  if (!img) throw new Error(`Address ${addr} is not writable`);
  img[addr] = v;
}

// Every node is evaluated on every scan (no short-circuit) so the trace is
// complete and P-contact memory bits keep tracking their operand.
function power(plc, node, inFlow, tr) {
  let out;
  if (node.s) {
    out = inFlow;
    for (const k of node.s) out = power(plc, k, out, tr);
  } else if (node.p) {
    out = false;
    for (const k of node.p) out = power(plc, k, inFlow, tr) || out;
  } else if ('no' in node) {
    out = inFlow && read(plc, node.no);
  } else if ('nc' in node) {
    out = inFlow && !read(plc, node.nc);
  } else if ('pos' in node) {
    // S7 P-contact: edge memory follows the operand every scan, whatever the
    // upstream flow is; passes power only on the 0 -> 1 transition.
    const now = read(plc, node.pos);
    const edge = now && !read(plc, node.mem);
    writeBit(plc, node.mem, now);
    out = inFlow && edge;
  } else if ('neg' in node) {
    // S7 N-contact: same memory discipline as P, passes power on the 1 -> 0 transition.
    const now = read(plc, node.neg);
    const edge = !now && read(plc, node.mem);
    writeBit(plc, node.mem, now);
    out = inFlow && edge;
  } else {
    throw new Error(`Unknown net node at ${node.key}`);
  }
  tr[node.key] = out;
  return out;
}

function shift(plc, dbName) {
  const db = plc.DB[dbName];
  for (const f of FIELDS) {
    db[f].pop();
    db[f].unshift(false);
  }
}

function act(plc, o, flow, dtMs) {
  if (o.coil) writeBit(plc, o.coil, flow);
  else if (o.set) { if (flow) writeBit(plc, o.set, true); }
  else if (o.reset) { if (flow) writeBit(plc, o.reset, false); }
  else if (o.ton) {
    const t = plc.T[o.ton];
    t.in = flow;
    t.et = flow ? Math.min(t.pt, t.et + dtMs) : 0;
    t.q = flow && t.et >= t.pt;
  } else if (o.ctu) {
    const c = plc.C[o.ctu];
    if (read(plc, o.r)) c.cv = 0; // reset dominates counting
    else if (flow && !c.prevEn) c.cv += 1;
    c.prevEn = flow;
    c.q = c.cv >= c.pv;
  } else if (o.call === 'shift') {
    if (flow) shift(plc, o.db ?? DB_NAME);
  } else if (o.write) {
    if (!flow) return;
    const { db, index, fields } = o.write;
    const reg = plc.DB[db];
    for (const [f, src] of Object.entries(fields)) {
      if (index < reg[f].length) reg[f][index] = src === true ? true : read(plc, src);
    }
  } else {
    throw new Error(`Unknown output at ${o.key}`);
  }
}

export function scan(plc, inputs, dtMs) {
  plc.I = { ...inputs };
  const trace = {};
  for (const rung of plc.program) {
    const tr = (trace[rung.id] = {});
    const flow = power(plc, rung.net, true, tr);
    for (const o of rung.out) {
      act(plc, o, flow, dtMs);
      tr[o.key] = flow;
    }
  }
  return { Q: { ...plc.Q }, trace };
}
