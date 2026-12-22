# PLC Sorting Station — Teaching Simulator (Design)

Date: 2026-12-10
Status: pending user approval (builder check done)
Skill: `teardown` (installed at `Mariano/.claude/skills/teardown`, referred to below as `SKILL_DIR`)

## 1. Intent and why

A teacher of **Automatización Industrial** (3rd year, Técnico Superior en Mecatrónica, ITEC Río Cuarto) needs a
classroom tool that shows **cause and effect between a PLC program and the machine it controls**. Students usually see
ladder logic on paper or on a trainer board with lights; they rarely see a rung light up at the same instant a cylinder
fires and a part drops into its chute.

The tool is one offline HTML page, projected in class or opened by students at home, built with the `teardown` skill:
a 3D sorting station in the middle, the live ladder program and I/O panels around it, all driven by the same
simulation so nothing on screen can disagree.

Success: the teacher can explain the scan cycle, contacts/coils, self-holding (enclavamiento), TON timers, CTU
counters and the emergency stop using only this page, and can pause, step and break things on purpose to ask
"what happens now?".

## 2. Goals, non-goals, anti-goals

**Goals**

- G1. A 3D sorting station that runs continuously: feeder → belt → 3 sensors → 2 pneumatic diverters → 3 chutes.
- G2. A ladder diagram (LD, IEC 61131-3 style) that **actually executes**: an interpreter runs the program every scan;
  energised contacts/coils/power flow are highlighted live.
- G3. An I/O table (address, symbol, description, live state) and the scan cycle shown as 3 phases
  (read inputs → execute program → write outputs).
- G4. Teacher controls: Start / Stop / Emergency stop pushbuttons, reset; run speed (×0.1 … ×2); pause; **step one
  scan**; force an input; inject a fault (sensor stuck at 0 / stuck at 1, cylinder blocked); choose the next part
  (metal / red plastic / black plastic / random).
- G5. A "button for every subsystem" (per the skill): each one isolates that part in 3D, moves the camera to it and
  highlights the rungs and I/O that belong to it.
- G6. An auto tour when nobody touches the page (skill's live pattern), handing control over on any input.
- G7. All UI copy in **neutral Spanish** (audience is Argentine students). Code, identifiers and comments in English.

**Non-goals (v1)**

- Editing the ladder program in the page (students writing their own logic).
- Connecting to a real PLC, exporting to TIA Portal / CODESYS, or code generation.
- GRAFCET/SFC view, structured text, FBD.
- Robot arm, analog control, PID, networks/fieldbus.
- The 60 fps video with procedural score. The skill supports it; it is a possible phase 2, not part of v1.

**Anti-goals (would be a failure even if it runs)**

- A ladder that would not work on a real PLC (wrong self-holding, races between rungs, outputs that depend on rung
  order in an undocumented way). The logic must be correct and teachable as-is.
- Any panel, LED or rung highlight that disagrees with the 3D motion at any frame.
- Needing internet, an install, or a dedicated GPU. School laptops and projectors are the target.
- Wrong or anglicised terminology in the Spanish UI.

## 3. Constraints

- One self-contained HTML file built by `node "$SKILL_DIR/sims/build.mjs" <machine-dir>` (three.js and fonts
  inlined), opens from `file://`, ideally under ~1 MB.
- Fixed 1600×900 CSS layout scaled to the window (skill convention); must stay legible on a projector: light studio
  background, key text ≥ 14 px at 1600 wide, ladder readable from the back of a classroom when the ladder panel is
  maximised.
- Layout (my call): the default view is 3D on the left (~60%) and on the right the rungs of the selected subsystem
  (4–5 rungs at a time, readable size), the I/O table and the scan strip. A **"Ladder" full mode** maximises the
  program for projection (text ≥ 22 px at 1600 wide); the full I/O table is its own mode too. The skill's 34 px label
  rule targets phone-viewed video and does not apply to the projected page.
- Must hold 60 fps on an integrated GPU (use the skill's quality `TIERS`).
- Follow `SKILL_DIR/SKILL.md`: real numbers from one source, one input drives everything, the part doing the work opens
  up, no keyframed motion, warm shaders, review via captured stills.

## 4. The machine (reference and real numbers)

Reference: the classic didactic **sorting station** found in technical-school automation labs (modular production
system type). No brand name or logo appears on the page. Per skill rule 1, the builder first gathers reference
photos/drawings of generic didactic sorting stations (sensor brackets, aluminium profile frame, diverter paddles,
chutes) and models against them.

| Item | Value | Notes |
|---|---|---|
| Workpiece | cylinder Ø40 × 25 mm | 3 kinds: aluminium (metal), red plastic, black plastic |
| Belt | 350 mm useful length, 0.10 m/s | 24 VDC gear motor, on/off (Q) |
| Feeder | gravity magazine (8 parts) + ejector cylinder Ø16, stroke 50 mm | single-acting, spring return, 5/2 → 3/2 valve |
| Diverters | 2 × double-acting cylinder Ø16, stroke 50 mm, 6 bar | F = p·A = 0.6 MPa × π·8² mm² ≈ 121 N extend |
| Cylinder speed | ~0.25 m/s → ≈ 0.2 s full stroke | reed switches at both ends (Ix) |
| S1 presence | capacitive, M18, Sn 8 mm, PNP NO | at belt entry; detects any part |
| S2 metal | inductive, M12, Sn 4 mm, PNP NO | detects aluminium only |
| S3 colour | diffuse optical, PNP NO | red reflects → 1, black → 0 |
| Chutes | 1 = metal, 2 = red, 3 = black (end of belt) | 5 parts each before "full" alarm |
| PLC | 24 VDC I/O, scan time 10 ms (simulated) | Siemens notation I0.x / Q0.x / M / T / C (user decision) |

Sorting rule: metal → diverter 1; non-metal red → diverter 2; otherwise ride to the end → chute 3.

Positions along the belt (from entry, mm): **identification zone at 60** — S1, S2 and S3 are all aimed at the same
spot (as on real stations), so a part's class is read in one place; diverter 1 at 200, diverter 2 at 280, exit sensor
and belt end at 350. Register cells follow from these distances and the 20 mm encoder pitch (diverter 1 = (200 − 60) / 20 = cell 7);
the page shows that derivation.

Builder may adjust any number to fix a collision (skill rule 7) but must keep the table and the timers consistent.

## 5. The program (I/O and rungs)

**Inputs**: I0.0 START (NO), I0.1 STOP (NC), I0.2 E-STOP (NC, latched mushroom), I0.3 RESET, I0.4 S1 presence,
I0.5 S2 metal, I0.6 S3 red, I0.7 magazine not empty, I1.0/I1.1 ejector retracted/extended, I1.2/I1.3 diverter 1
retracted/extended, I1.4/I1.5 diverter 2 retracted/extended, I1.6 part at belt end (exit sensor), I1.7 belt encoder pulse.

**Outputs**: Q0.0 belt motor, Q0.1 ejector valve, Q0.2 diverter 1 extend, Q0.3 diverter 1 retract, Q0.4 diverter 2
extend, Q0.5 diverter 2 retract, Q0.6 green lamp RUN, Q0.7 red lamp FAULT/E-STOP, Q1.0 amber lamp CHUTE FULL.

**Rungs (≈ 10–12)**, each with a one-line Spanish comment shown above it:

1. Run self-holding: (START or M_run) and STOP and E-STOP and not FAULT → M_run.
2. Belt motor: M_run and not chute-full → Q0.0.
3. Feeder: M_run and magazine and belt entry clear and ejector retracted and TON spacing done → Q0.1 (pulse), giving
   a fixed gap between parts.
4. Classification memory: on S1 rising edge, after a short settle TON (50 ms) so the part is fully under all three
   sensors, write present/metal/red into cell 0 of the tracking register.
5–6. Tracking (my call, replaces per-part timers): a belt **encoder** (inductive sensor on a toothed wheel, I1.7, one
   pulse per 20 mm) clocks a shift register held in a data block — `DB_Seguimiento` with three `Array[0..15] of Bool`
   (Presente, Metal, Rojo) — through an FC call box "Desplazar" on each encoder rising edge. Cell n = 60 + 20·n mm.
   Diverter 1 (200 mm) reads cell 7, diverter 2 (280 mm) reads cell 11, exit (350 mm) ≈ cell 14. Extend when the cell
   holds the matching class; retract on the extended reed. Tracking survives belt stops and E-stop by construction.
7–9. Counters: CTU per chute (on the relevant reed or exit sensor), preset 5 → chute-full bit; RESET clears.
10. Lamps: RUN, FAULT (E-STOP or injected fault detected by a watchdog TON, e.g. cylinder not reaching its end
    within 1 s), CHUTE FULL.

The interpreter evaluates rungs top to bottom once per scan on an input image copied at the start of the scan and
writes the output image at the end — exactly what the page teaches as the scan cycle.

**Process behaviour (my calls, from the builder check)**

- E-stop: all outputs drop. Belt stops; the double-acting diverters (two solenoids) stay where they are; the ejector
  retracts by spring. Parts stay on the belt and the FIFO is kept. After releasing the mushroom, RESET then START
  resumes and the parts already on the belt are still sorted correctly.
- FAULT (watchdog: cylinder not at its end within 1 s): latched; stops the run; RESET clears it only once the cause
  is gone.
- Chute full (counter = 5): belt stops, amber lamp. The operator clicks "Vaciar rampa" on the 3D chute (parts
  disappear), then RESET clears the counter, then START. Realistic and gives a reason to explain CTU reset.
- Injected sensor faults are **not** prevented: a stuck S1 makes the FIFO lose or invent parts, so parts end up in the
  wrong chute. That is the lesson ("¿por qué se clasificó mal?"); the FIFO queue panel shows the desync next to the
  real parts on the belt.

## 6. How it is built (architecture)

Machine folder: `Mariano/plc-sort/` (outside `SKILL_DIR`, imports the kit as `teardown-kit/...`), split by job as in
the skill's examples:

| File | Job |
|---|---|
| `plc.js` | Ladder program as data (rungs of contacts/coils/timers/counters/edges) + interpreter `scan(state, inputs, dt)`. Pure, no three.js. |
| `plant.js` | Station physics: parts on the belt, cylinder strokes, sensor states as functions of part positions. `step(plant, outputs, dt)`. Pure. |
| `sim.js` | Couples them at the fixed 10 ms scan: inputs ← plant (+ forces/faults) → `scan` → outputs → plant. Deterministic from a seed and an event list (button presses, part choices, faults). |
| `station.js` | 3D geometry from code: frame, belt with moving texture, magazine, cylinders with rods, sensors with LED, chutes, parts, pneumatic tubes. `update(simState)` poses it. |
| `stage.js` | Studio, lights, shadows, post (skill pattern). |
| `console.js` | 1600×900 overlay: ladder panel (live power flow), I/O table, scan-cycle strip, counters/timers, pushbutton panel, fault menu, subsystem buttons, callouts with leaders. `update(simState)`. |
| `film.js` | `SCRIPT` for the auto tour (operator presses start, a mixed batch runs, a fault is injected, E-stop, reset). Simulated once at load into typed arrays; `render(t)` reads them. |
| `live.js` | Real-time page: runs `sim.js` live from user events; with no input plays `film.js` as auto tour with cursor; 25 s idle hands back. |
| `main.js` | Entry: `runLive()`. |

One input drives everything: the sim state at time t (live: advanced in real time from user events; tour: read from
the precomputed trace). 3D, ladder highlights, I/O LEDs and counters all read that one state.

Step mode: pauses real time; "Paso" advances exactly one scan and animates the three scan phases on the strip and the
ladder (rung-by-rung evaluation cursor) at a readable pace.

## 7. Subsystem buttons (each isolates 3D + highlights rungs + I/O)

1. Arranque y paro (self-holding, E-stop) — pushbutton box, rung 1, lamps.
2. Alimentador — magazine + ejector, rung 3.
3. Sensores — S1/S2/S3 close-up with detection cones; shows why aluminium trips S2 and red trips S3.
4. Memoria de clasificación — the FIFO/shift register as a visible queue mapped to parts on the belt.
5. Desviadores — cylinders with cutaway (piston, rod, chambers), valve symbol, pressure/force readout, timers.
6. Contadores y rampas — chutes, CTU values, chute-full alarm.
7. Ciclo de scan — camera pulls back, ladder maximised, step mode suggested.

## 8. Approaches considered

- **A. PLC-controlled sorting station (chosen by the user).** The machine exists to show the program; every PLC
  concept maps to something visible. Strongest cause-and-effect.
- B. Manufacturing cell with robot arm. More spectacular, but the robot has its own controller, so the PLC only
  coordinates; less PLC content per minute of class.
- C. PLC trainer board (pushbuttons + lamps). Teaches ladder but has no machine, which throws away what the skill is
  good at.

## 9. Decided by the user

- Audience: a teacher of Automatización Industrial, as a teaching tool.
- Focus: the PLC.
- Machine: approach A.
- PLC notation: **Siemens** (I0.0 / Q0.0 / M / T / C, S7-1200 style LD symbols). Keep addresses in one table so they
  can be remapped later.

## 10. Calls I made (open to correction)

- Spanish UI, English code.
- Live page first; video and score deferred to phase 2.
- Ladder is fixed (not editable) in v1.
- Typical course contents assumed (no access to the ITEC syllabus): sensors, actuators, scan cycle, LD, TON/TOF,
  CTU, sequences, safety interlocks.
- Deliverable lives in `Mariano/plc-sort/`, built HTML in `Mariano/teardown-out/dist/plc-sort.html`.

## 11. Left to the builder

- Exact LD representation of the FIFO, and rung layout/count, as long as the logic is correct and visible.
- Visual style within the skill's taste rules (light studio, green = energised, as in TIA Portal; red = fault or emergency only).
- Camera views, callout placement, quality tiers, tour timing.
- Collision fixes via the parameter block.
- Test strategy for `plc.js`/`plant.js`/`sim.js` (they are pure and should have unit tests: self-holding, E-stop,
  each class sorted to the right chute, FIFO with 3 parts on the belt, counters + reset, each fault).
