# PLC Sorting Station Simulator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One offline HTML page (published on GitHub Pages) where a 3D PLC-controlled sorting station runs from a live-executing Siemens-style ladder program, for teaching Automatización Industrial.

**Architecture:** Pure, deterministic core (`params` → `plc` interpreter + `program` ladder + `plant` physics → `sim` coupling at a fixed 10 ms scan) with node:test unit tests; a three.js/teardown-kit front end (`stage`, `station`, `console`, `film`, `live`) that only reads sim state. Built into a single HTML with the teardown skill's `build.mjs`, copied to `docs/index.html` for Pages.

**Tech Stack:** Node 24 (ESM, `node:test`), three.js 0.186 and esbuild via the teardown skill's `node_modules`, Playwright (skill's `capture.mjs`) for review stills, GitHub Pages.

**Spec:** `docs/specs/2026-12-10-plc-sorting-station-design.md`

## Global Constraints

- Repo root = `/Users/lucasjavierperez/Documents/Itec/Mecatronica/Mariano`, remote `https://github.com/LucasJavierPerez/Mecatronica.git` (public, empty). Default branch `main`; implementation on `feat/plc-sort`.
- Conventional Commits. **No `Co-Authored-By` or AI attribution** in commits or PRs (user rule overrides harness).
- `SKILL_DIR` = `.claude/skills/teardown` (committed, without `node_modules`). Build: `node .claude/skills/teardown/sims/build.mjs ./plc-sort` → `teardown-out/dist/plc-sort.html`.
- Machine code imports the kit as `teardown-kit/<file>.js`; `three` resolves from the skill's `node_modules`.
- Core modules (`params.js`, `io.js`, `plc.js`, `program.js`, `plant.js`, `sim.js`) import no three.js, no DOM, no `Math.random`, no `Date`.
- UI copy in neutral Spanish; code, identifiers, comments in English. Siemens notation I0.x / Q0.x / M / T / C, `DB_Seguimiento`.
- Layout 1600×900 CSS, scaled to window; light studio background; one accent = energised element; default-view text ≥ 14 px, full Ladder mode text ≥ 22 px.
- Offline single file, target ≤ ~1 MB; 60 fps on integrated GPU via quality `TIERS`; `warmComposer` before first frame.
- Scan time 10 ms. All numbers from spec §4 live only in `params.js`.

## Review Focus

1. Frame hitches / hidden tab (dt of 500 ms+) → the sim advances in whole 10 ms scans, capped, with no part skipping a sensor or the encoder (test in Task 5).
2. START pressed while E-stop is latched or FAULT is active → nothing runs until E-stop released + RESET (test in Task 3).
3. Forces and injected faults left on, then RESET → FAULT clears only once the cause is removed; active forces stay visibly listed (test in Task 5).
4. Step mode toggled while running at ×2 → "Paso" advances exactly one scan (t += 10 ms), never more (test in Task 5).
5. Opening the page on a phone in portrait → layout scales, "girá el teléfono" hint appears, nothing overflows (check in Task 9 capture at 390×844).

---

### Task 0: Repository and tooling

**Files:**
- Create: `.gitignore` (`node_modules/`, `teardown-out/`, `.playwright-mcp/`, `.DS_Store`)
- Create: `package.json` (`"type": "module"`, scripts below)
- Create: `README.md` (Spanish, 10–15 lines: qué es, cómo abrir la página, cómo compilar)
- Existing: `docs/specs/…`, `docs/superpowers/plans/…`, `.claude/skills/teardown/`

Scripts: `"test": "node --test plc-sort/test/"`, `"build": "node .claude/skills/teardown/sims/build.mjs ./plc-sort"`, `"site": "npm run build && node scripts/build-site.mjs"`, `"setup": "cd .claude/skills/teardown && npm install && npx playwright install chromium"`.

- [ ] **Step 1:** `git init -b main`, add remote origin, create the three files.
- [ ] **Step 2:** `npm run setup` → expect `node_modules` in the skill dir, Chromium installed.
- [ ] **Step 3:** Smoke: `node .claude/skills/teardown/sims/build.mjs cessna-live` → expect `teardown-out/dist/cessna-live.html` printed with size. Delete nothing; `teardown-out/` is ignored.
- [ ] **Step 4:** Commit `chore: bootstrap repo with teardown skill, spec and plan`, `git push -u origin main`.
- [ ] **Step 5:** `git switch -c feat/plc-sort`.

### Task 1: Parameters and I/O table

**Files:**
- Create: `plc-sort/params.js`, `plc-sort/io.js`
- Test: `plc-sort/test/params.test.mjs`

**Interfaces:**
- Produces: `export const P` (frozen) with spec §4 values in mm, s, MPa: `part {d:40,h:25}`, `belt {length:350, speed:100 /*mm/s*/}`, `identX:60`, `div1X:200`, `div2X:280`, `exitX:350`, `encoderPitch:20`, `cyl {bore:16, stroke:50, pressure:0.6, strokeTime:0.2}`, `magazine:8`, `chuteFull:5`, `scanMs:10`, `settleMs:50`, `feedGapMs:1500`, `watchdogMs:1000`, `regLen:16`.
- Produces: `export const D` derived: `cellOf(xMm) -> int`, `div1Cell`, `div2Cell`, `exitCell`, `cylForceN`, `encoderPeriodMs`.
- Produces: `io.js` → `export const INPUTS`, `export const OUTPUTS`: arrays of `{addr, sym, desc}`; `export const ADDR` map sym→addr. Exact list = spec §5 (I0.0 START … I1.7 ENCODER; Q0.0 BELT … Q1.0 LAMP_FULL). `desc` in Spanish.

- [ ] **Step 1: Failing tests** in `params.test.mjs`:
  - `D.cylForceN` ≈ 120.6 (±0.5); `D.div1Cell === 7`; `D.div2Cell === 11`; `D.exitCell === 14`; `D.encoderPeriodMs === 200`.
  - Every `INPUTS`/`OUTPUTS` addr matches `/^[IQ]\d\.\d$/`, no duplicate addr or sym; `INPUTS.length === 16`, `OUTPUTS.length === 9`.
- [ ] **Step 2:** `npm test` → FAIL (modules missing).
- [ ] **Step 3:** Implement both files.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(plc-sort): add parameters and Siemens I/O table`.

### Task 2: Ladder interpreter

**Files:**
- Create: `plc-sort/plc.js`
- Test: `plc-sort/test/plc.test.mjs`

**Interfaces:**
- Consumes: nothing (generic).
- Produces:
  - Rung data model: `{id, comment, net, out}` where `net` is a tree of `{s:[...]}` (series), `{p:[...]}` (parallel), `{no:addr}`, `{nc:addr}`, `{pos:addr, mem:addr}` (rising edge, P contact); `out` is an array of `{coil:addr}`, `{set:addr}`, `{reset:addr}`, `{ton:'T1', pt:ms}`, `{ctu:'C1', pv:int, r:addr}`, `{call:'shift', db:'DB_Seguimiento', len:int}`, `{write:{db, index, fields:{present:addr|true, metal:addr, red:addr}}}`. Every node gets a stable `key` assigned by `createPlc`.
  - `createPlc(program) -> PlcState` with `{I:{}, Q:{}, M:{}, T:{[name]:{in,et,q,pt}}, C:{[name]:{cv,q,pv}}, DB:{DB_Seguimiento:{present:bool[], metal:bool[], red:bool[]}}, program}`. Timer/counter bits readable as addresses `'T1'`, `'C1'`.
  - `scan(plc, inputs: Record<addr,bool>, dtMs) -> {Q, trace}`: copies `inputs` into the input image first, evaluates rungs top to bottom (a coil written in rung n is visible to rung n+1 in the same scan), writes `Q` at the end. `trace[rungId] = Record<key, boolean>` power flow per node.
  - `read(plc, addr) -> bool`.

- [ ] **Step 1: Failing tests** (`plc.test.mjs`), one per behaviour:
  - `no/nc series`: `I0.0 & !I0.1 → Q0.0`; truth table of 4 cases.
  - `parallel self-holding`: `(I0.0 | Q0.0) & I0.1 → Q0.0`; press/release START keeps Q0.0; open STOP drops it.
  - `input image`: changing the inputs object after `scan` starts has no effect (pass a copy-on-read check: mutate input in a rung-evaluation hook is not possible → assert `plc.I` equals the passed snapshot).
  - `rising edge`: `pos I0.0 → set M0.0` fires once over 5 scans of I0.0=1.
  - `set/reset`: set wins if reset rung is earlier; reset wins if later (documents rung order).
  - `TON`: pt 50 ms, scans of 10 ms → q false at 40 ms, true at 50 ms; drops immediately when input drops.
  - `CTU`: 5 rising edges → `C1` true, `cv===5`; reset input → cv 0.
  - `shift`: write `present/metal` at cell 0, call shift once → cell 1 holds them, cell 0 false; shifting 16 times empties the register.
  - `trace`: for the self-holding rung with START pressed, trace marks the START contact and coil true, the Q0.0 branch false on first scan.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3:** Implement `plc.js`. Evaluation: recursive `power(node, inFlow)`; series passes flow left to right; parallel ORs branches; outputs act on the rung's final flow (TON/CTU/shift/write receive it as their enable).
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(plc-sort): add ladder interpreter with scan cycle and power-flow trace`.

### Task 3: The ladder program

**Files:**
- Create: `plc-sort/program.js`
- Test: `plc-sort/test/program.test.mjs`

**Interfaces:**
- Consumes: `ADDR` (io.js), `P`, `D` (params.js), rung model (plc.js).
- Produces: `export const PROGRAM` (rungs with Spanish `comment`) and `export const SUBSYSTEM_RUNGS = {arranque:[ids], alimentador:[…], sensores:[…], memoria:[…], desviadores:[…], contadores:[…], scan:'all'}`; memory symbols `export const MEM` (M_RUN, M_FAULT, M_FULL, edge memories).

Rungs per spec §5: run self-holding (blocked by E-stop and M_FAULT); belt = M_RUN & !M_FULL; feeder with `feedGapMs` TON, magazine, entry clear, ejector retracted; settle TON `settleMs` on S1 → write cell 0 (present, metal=S2, red=S3); encoder P edge → shift; diverter 1 set on encoder-edge & present[div1Cell] & metal[div1Cell], reset on I1.3; diverter 2 same with red[div2Cell] & !metal; retract outputs drive back until retracted reed; CTU per chute (pv `chuteFull`, reset I0.3) → M_FULL; watchdog TON `watchdogMs` on (extend output & !extended reed) or (ejector out & !extended) → set M_FAULT, reset by I0.3 only when E-stop closed and watchdog not timing; lamps. Register reads use a contact form `{no:'DB_Seguimiento.metal[7]'}`; extend `read` accordingly in Task 2's interpreter if not already supported (add a test there).

- [ ] **Step 1: Failing tests** driving `scan` with hand-built input sequences (no plant):
  - START pulse with STOP and E-STOP closed → Q0.0 and Q0.6 on; STOP opened → both off.
  - E-STOP open → START does nothing for 100 scans; Q0.7 on. Close E-STOP, START alone does nothing until RESET then START (Review Focus 2).
  - S1 rising with S2=1 held 50 ms → `present[0] && metal[0]`; after 7 encoder edges → Q0.2 set on that edge; I1.3 → Q0.2 reset.
  - Red part (S2=0,S3=1) after 11 edges → Q0.4; black part → neither diverter in 15 edges.
  - 5 chute-1 counts → M_FULL, Q0.0 off with M_RUN on, Q1.0 on; RESET → cleared.
  - Q0.2 on with I1.3 never true for 1000 ms → M_FAULT, Q0.7 on, M_RUN off; RESET with fault cause still present → stays; cause gone + RESET → cleared.
  - Every rung has a non-empty Spanish `comment`; every id in `SUBSYSTEM_RUNGS` exists.
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** Implement. **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `feat(plc-sort): add sorting station ladder program`.

### Task 4: Plant physics

**Files:**
- Create: `plc-sort/plant.js`
- Test: `plc-sort/test/plant.test.mjs`

**Interfaces:**
- Consumes: `P`, `D`, `ADDR`.
- Produces:
  - `createPlant({sequence: ('metal'|'red'|'black')[]}) -> Plant` with `{t, beltPos /*mm, accumulated*/, parts:[{id, kind, where:'magazine'|'belt'|'chute1'|'chute2'|'chute3'|'falling', x, y, fallT}], cyl:{ejector, d1, d2: {pos /*0..1*/, blocked:false}}, chutes:[n1,n2,n3], buttons:{start,stop,estop,reset}}`.
  - `stepPlant(plant, Q, dtMs)`: belt moves parts at `belt.speed` when Q0.0; cylinders move at `1/strokeTime` toward their commanded end (ejector spring-returns when Q0.1 off; d1/d2 hold when both solenoids off); an extending paddle that overlaps a part pushes it off into its chute; ejector full stroke places the next magazine part at x=0; a part reaching `exitX` drops into chute 3.
  - `sense(plant, faults, forces) -> inputs` (Record<addr,bool>): S1 when any part overlaps `identX ± 10`; S2 only if that part is metal; S3 only if red; encoder true for the first half of each `encoderPitch` of `beltPos`; reeds from cylinder pos (≤0.02 / ≥0.98); I0.7 magazine not empty; I1.6 exit; buttons (STOP and E-STOP are NC: true when not pressed). `faults` = `{S1:'stuck0'|'stuck1'|null, S2:…, S3:…, d1Blocked:bool, d2Blocked:bool}`; `forces` overrides last.
  - `emptyChute(plant, i)`.

- [ ] **Step 1: Failing tests:** belt off → no motion; on 1 s → part moved 100 mm; encoder toggles 5 rising edges per 100 mm; cylinder reaches extended reed after 0.2 s ± one scan; metal part under ident zone → S1,S2 true, S3 false; red → S1,S3; black → S1 only; extended paddle at div1X moves an overlapping part to `chute1`; part past 350 → `chute3`; `stuck1` on S1 → S1 true with no part; d1Blocked → pos never exceeds 0.3.
- [ ] **Step 2–4:** fail → implement → pass.
- [ ] **Step 5:** Commit `feat(plc-sort): add station plant model`.

### Task 5: Sim coupling and recorder

**Files:**
- Create: `plc-sort/sim.js`
- Test: `plc-sort/test/sim.test.mjs`

**Interfaces:**
- Consumes: `createPlc`, `scan`, `PROGRAM`, `createPlant`, `stepPlant`, `sense`.
- Produces:
  - `createSim({sequence, seed}) -> Sim` with `{t, plc, plant, inputs, Q, trace, faults, forces, phase:'read'|'exec'|'write', scans}`.
  - `advance(sim, dtMs)`: runs `floor((acc+dt)/10)` scans, max 100 per call (carry the rest). Each scan: `inputs = sense(...)`, `scan(plc, inputs, 10)`, `stepPlant(plant, Q, 10)`.
  - `stepScan(sim)`: exactly one scan.
  - `apply(sim, event)`: `{type:'press'|'release', button}`, `{type:'force', addr, value|null}`, `{type:'fault', key, value}`, `{type:'emptyChute', i}`, `{type:'nextPart', kind}` (replaces next magazine kind; `'random'` uses `rng(seed)` from `teardown-kit/util.js` — import path resolution: copy `rng` into sim.js if node cannot resolve `teardown-kit/`; keep one implementation).
  - `record(script: {t, event}[], durationS, fps) -> Frame[]` where `Frame` is a compact snapshot `{t, parts, cyl, chutes, I, Q, M, T, C, DB, trace, scanPhase}` (plain objects, structured-cloned).
- [ ] **Step 1: Failing tests:**
  - sequence `[metal, red, black]` + START → after 20 s chutes = [1,1,1].
  - 9 mixed parts → [3,3,3], no FAULT.
  - E-stop at 4 s (parts on belt), release at 6 s, RESET, START → final chutes still correct per kind.
  - 6 metal parts → stops at chute1 = 5 with Q1.0; `emptyChute(0)` + RESET + START → finishes 6th.
  - S1 `stuck0` → at least one part lands in chute3 that should be in chute1/2 (missort is the documented lesson).
  - `d1Blocked` → M_FAULT within 1.1 s of the extend command; RESET with fault still on → stays; clear fault + RESET → clears (Review Focus 3); forces remain in `sim.forces`.
  - `advance(sim, 500)` ≡ 50 × `advance(sim, 10)` (deep-equal state) (Review Focus 1).
  - `stepScan` → `sim.t` increases by exactly 10 regardless of prior speed (Review Focus 4).
  - `record` twice with same script/seed → identical JSON.
- [ ] **Step 2–4:** fail → implement → pass.
- [ ] **Step 5:** Commit `feat(plc-sort): couple PLC and plant at fixed scan with recorder`.

### Task 6: 3D station

**Files:**
- Create: `plc-sort/stage.js`, `plc-sort/station.js`, `plc-sort/main.js` (temporary: stage + station + `advance` loop, autostarted batch)
- Reference: `.claude/skills/teardown/sims/cessna-shared/stage.js`, `gear.js`

**Interfaces:**
- Produces: `createStage({canvas}) -> {renderer, scene, camera, composer, frame(cam), setTier(i)}`; `createStation(scene) -> {update(frameOrSim), isolate(subsystem|null), setCutaway(bool), anchors: Record<name, Vector3>}` (anchors feed callout leaders and camera views).

- [ ] **Step 1:** Gather 3–5 reference images of generic didactic sorting stations (aluminium profile frame, belt, sensor brackets, paddle diverters, chutes). Note proportions in a comment block at the top of `station.js`. No brand names.
- [ ] **Step 2:** Build geometry from `P` only (no magic numbers): frame, belt with scrolling texture driven by `beltPos`, magazine + ejector, 3 sensors with LED (lit from `I`), 2 cylinders with rods and paddles (pose from `cyl.pos`), chutes with stacked parts, pneumatic tubes, encoder wheel rotating with `beltPos`. Cylinder cutaway (piston, chambers coloured by pressure) for subsystem 5.
- [ ] **Step 3:** `npm run build` → HTML printed; capture `node .claude/skills/teardown/sims/capture.mjs ./plc-sort --size 1600x900 --still 6 --out teardown-out/t6.png` (if `capture.mjs` needs a film entry, use `--stills` on the live build per its usage) and read the still: parts on belt, paddles touching parts at the right cell, nothing interpenetrating.
- [ ] **Step 4:** Fix collisions via `P` and repeat Step 3 until clean.
- [ ] **Step 5:** Commit `feat(plc-sort): add 3D station and studio`.

### Task 7: Console overlay

**Files:**
- Create: `plc-sort/console.js`, `plc-sort/style.css`

**Interfaces:**
- Consumes: `INPUTS`, `OUTPUTS`, `PROGRAM`, `SUBSYSTEM_RUNGS`, `Frame`/`Sim`.
- Produces: `createConsole(app) -> {update(state), setMode('default'|'ladder'|'io'), setSubsystem(name|null), on(event, fn)}`; emits `'button'`, `'speed'`, `'pause'`, `'step'`, `'force'`, `'fault'`, `'nextPart'`, `'subsystem'`, `'mode'`, `'emptyChute'`.

Panels: ladder (SVG, Siemens LD glyphs: `-| |-`, `-|/|-`, `-|P|-`, `-( )-`, `-(S)-`, `-(R)-`, TON/CTU/FC boxes with PT/ET, PV/CV; energised = accent, rung comment above), I/O table (addr, símbolo, descripción, LED; forced rows marked "F"), scan strip (Leer entradas → Ejecutar programa → Escribir salidas, phase lit), tracking register (16 cells × Presente/Metal/Rojo aligned under the belt view, cells 7 and 11 marked), counters/timers, pushbutton box (MARCHA, PARO, PARADA DE EMERGENCIA, RESET), fault menu, part chooser, speed slider ×0.1–×2, pausa, paso, 7 subsystem buttons with spec §7 Spanish names, mode tabs (Vista, Ladder, E/S).

- [ ] **Step 1:** Implement; `update` reads only the given state.
- [ ] **Step 2:** Build + still at t=6 s and in Ladder mode; read: text ≥14 px default, ≥22 px Ladder mode, nothing clipped, labels don't cover parts.
- [ ] **Step 3:** Commit `feat(plc-sort): add ladder, I/O and control console`.

### Task 8: Live page interaction

**Files:**
- Create: `plc-sort/live.js`; Modify: `plc-sort/main.js` → `import {runLive} from './live.js'; runLive();`
- Reference: `.claude/skills/teardown/sims/cessna-shared/live.js` (tiers, scaling, idle handover, orbit/zoom)

**Interfaces:**
- Consumes: `createSim`, `advance`, `stepScan`, `apply`, `createStage`, `createStation`, `createConsole`.
- Produces: `runLive()`.

Wire every console event to `apply`/sim controls; pause stops `advance`; Paso calls `stepScan` and animates the three phases on the strip and a rung cursor over ~1.2 s; subsystem button → `station.isolate`, camera to its view, `console.setSubsystem`; orbit drag + wheel zoom; quality TIERS auto-downgrade when frame time > 20 ms for 2 s; `warmComposer` before first frame; window scaling + portrait hint.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Build; drive with Playwright (script in `plc-sort/test/e2e.mjs`, run with `node plc-sort/test/e2e.mjs`): open `file://…/plc-sort.html`, click MARCHA, wait 15 s, assert three chute counters are non-zero; click PARADA DE EMERGENCIA → lamp text/state FAULT visible; click Paso twice → displayed scan counter +2. Expected: script prints `e2e OK`.
- [ ] **Step 3:** Commit `feat(plc-sort): add interactive live page`.

### Task 9: Auto tour

**Files:**
- Create: `plc-sort/film.js`; Modify: `plc-sort/live.js`

**Interfaces:**
- Produces: `SCRIPT` (operator moves: views, subsystem, mode, events), `DURATION`, `tourFrames = record(...)` at load, `tourAt(t) -> {frame, cam, subsystem, mode, cursor}`.

Tour (~60 s): MARCHA → mixed batch → Sensores → Memoria de clasificación (register cells shifting) → Desviadores cutaway → falla cilindro bloqueado → FAULT → RESET → PARADA DE EMERGENCIA → reset → Ladder mode on the self-holding rung. With no input the page plays it with the cursor; any input hands control over (live sim continues from a fresh `createSim`); 25 s idle returns to tour.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Capture beat stills (`--stills beats` or a still every 5 s) plus one at 390×844 portrait; review against SKILL.md checklist (mechanism, composition, type, 3D, timing) and Review Focus 5. Fix and repeat until a full pass finds nothing.
- [ ] **Step 3:** `npm test` still PASS; commit `feat(plc-sort): add self-running tour`.

### Task 10: Share page and delivery

**Files:**
- Create: `scripts/build-site.mjs`, `docs/index.html` (generated, committed)
- Modify: `README.md` (link to the Pages URL)

**Interfaces:**
- Consumes: `teardown-out/dist/plc-sort.html`.

`build-site.mjs`: copy to `docs/index.html`, set `<html lang="es">`, `<title>Estación de clasificación con PLC</title>`, add `<meta name="description">` and Open Graph title/description (Spanish). Print the final size; warn if > 1.2 MB.

- [ ] **Step 1:** `npm run site` → `docs/index.html` written, size printed.
- [ ] **Step 2:** `npm test` → PASS; `node plc-sort/test/e2e.mjs` against `docs/index.html` → `e2e OK`.
- [ ] **Step 3:** Commit `feat(site): publish simulator page`; push `feat/plc-sort`; open PR to `main` (body in English, no AI attribution).
- [ ] **Step 4:** With user OK: merge PR, enable Pages (`gh api -X POST repos/LucasJavierPerez/Mecatronica/pages -f 'source[branch]=main' -f 'source[path]=/docs'`), wait for the build, open `https://lucasjavierperez.github.io/Mecatronica/` and confirm it loads (Playwright snapshot shows the console).
