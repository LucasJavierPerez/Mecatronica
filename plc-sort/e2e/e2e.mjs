// End-to-end check of the live page: node plc-sort/e2e/e2e.mjs [path-to-html]
// Tour -> first click takes over (fresh live sim) -> MARCHA -> parts reach chutes; PARADA DE EMERGENCIA -> FAULT lamp lit
// and I0.2 off; Paso x2 -> scan counter +2; then, on a second page, 3 s of quiet hands control back to the tour.
// WebGL runs on SwiftShader (software), so ?tier=2 is used and the sim is polled rather than trusted to run at 1x.
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const file = path.resolve(process.argv[2] ?? path.join(ROOT, 'teardown-out/dist/plc-sort.html'));
const {chromium} = createRequire(path.join(ROOT, '.claude/skills/teardown/node_modules/x.js'))('playwright');

const fail = (msg) => {
  console.error(`e2e FAIL: ${msg}`);
  process.exit(1);
};
const browser = await chromium.launch({args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--hide-scrollbars']});
const page = await browser.newPage({viewport: {width: 1600, height: 900}, deviceScaleFactor: 1});
page.setDefaultTimeout(120000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`file://${file}?tier=2&idle=600000`); // idle return off: the sim runs slower than real time here
await page.waitForFunction(() => typeof window.seek === 'function' && document.querySelector('.plc'));
// nobody has touched the page: the tour plays, with its chip, and the live sim has not started
const chipText = (pg) => pg.$eval('.tchip', (e) => e.textContent);
await page.waitForFunction(() => document.querySelector('.tchip')?.textContent.includes('RECORRIDO AUTOMÁTICO'));
if (!(await page.evaluate(() => typeof window.DURATION === 'number' && window.DURATION > 50))) fail('window.DURATION missing');
if ((await page.evaluate(() => window.LIVE.t)) !== 0) fail('live sim advanced during the tour');

const chutes = () => page.$$eval('.rt .row[data-c] b', (els) => els.map((e) => Number(e.textContent.split('/')[0])));
const scanCount = async () => Number(await page.$eval('.scan .sc b', (e) => e.textContent));

// the first click is the takeover: a fresh live sim, and this click's own press lands on it
await page.click('button[data-b="start"]');
if (!(await chipText(page)).includes('RETOMAR')) fail(`chip after takeover: ${await chipText(page)}`);
await page.waitForFunction(() => window.LIVE.Q['Q0.0'] === true);
await page.waitForTimeout(15000);
// software GL can run well under real time: allow extra time for two chutes to be non-zero
const deadline = Date.now() + 120000;
while ((await chutes()).filter((n) => n > 0).length < 2 && Date.now() < deadline) await page.waitForTimeout(1000);
const counts = await chutes();
if (counts.filter((n) => n > 0).length < 2) fail(`chute counters ${counts}`);
console.log('chute counters', counts);

await page.click('button[data-b="estop"]');
await page.waitForFunction(() => window.LIVE.Q['Q0.7'] === true);
const lamp = await page.evaluate(() => ({fault: window.LIVE.Q['Q0.7'], i02: window.LIVE.inputs['I0.2']}));
if (lamp.fault !== true || lamp.i02 !== false) fail(`FAULT/I0.2 ${JSON.stringify(lamp)}`);
// the console shows it: the Q0.7 chip is lit and the I0.2 chip is not
const chipOn = (addr) => page.evaluate((a) => document.querySelector(`.chip[data-addr="${a}"]`)?.classList.contains('on'), addr);
if (!(await chipOn('Q0.7'))) fail('Q0.7 (FAULT) chip not lit');
if (await chipOn('I0.2')) fail('I0.2 chip still lit');
console.log('E-stop: Q0.7 on, I0.2 off');

await page.click('button.step');
const s1 = await scanCount();
await page.waitForTimeout(100);
await page.click('button.step');
const s2 = await scanCount();
await page.waitForTimeout(100);
const s3 = await scanCount();
if (s2 - s1 !== 1 || s3 !== s2) fail(`scan counter ${s1} -> ${s2} -> ${s3}`);
const before = await scanCount();
await page.click('button.step');
await page.click('button.step');
const after = await scanCount();
if (after - before !== 2) fail(`two Paso clicks moved the counter ${before} -> ${after}`);
console.log(`Paso: ${before} -> ${after}`);

// idle return: take over with the chip, stay quiet, the tour comes back by itself
const idle = await browser.newPage({viewport: {width: 1600, height: 900}, deviceScaleFactor: 1});
idle.setDefaultTimeout(120000);
idle.on('pageerror', (e) => errors.push(e.message));
await idle.goto(`file://${file}?tier=2&idle=3000`);
await idle.waitForFunction(() => document.querySelector('.tchip')?.textContent.includes('RECORRIDO AUTOMÁTICO'));
await idle.click('.tchip');
if (!(await chipText(idle)).includes('RETOMAR')) fail('chip click did not take over');
await idle.click('button[data-b="start"]');
await idle.waitForFunction(() => window.LIVE.plc.M['M0.0'] === true);
await idle.click('button.pause'); // paused: the idle return must not fire
await idle.waitForTimeout(4500);
if (!(await chipText(idle)).includes('RETOMAR')) fail('the tour came back while the sim was paused');
await idle.click('button.pause'); // resume
const scansBefore = await idle.evaluate(() => window.LIVE.scans);
await idle.waitForFunction(() => document.querySelector('.tchip')?.textContent.includes('RECORRIDO AUTOMÁTICO'));
console.log('idle: tour is back after quiet hands (and not while paused)');
// the teacher's session survives the tour: taking over again resumes the same sim, MARCHA still latched
await idle.click('.tchip');
const resumed = await idle.evaluate(() => ({scans: window.LIVE.scans, run: window.LIVE.plc.M['M0.0']}));
if (resumed.scans < scansBefore || resumed.run !== true) fail(`live session lost across the tour: ${JSON.stringify(resumed)} vs ${scansBefore} scans`);
console.log('takeover resumes the live session');

// a jammed diverter: the state panel names it, and following the marked control each time brings the line back
const jam = await browser.newPage({viewport: {width: 1366, height: 768}, deviceScaleFactor: 1});
jam.setDefaultTimeout(60000);
jam.on('pageerror', (e) => errors.push(e.message));
await jam.goto(`file://${file}?notour&tier=2&idle=600000`);
await jam.click('.faults [data-f="d1Blocked:true"]');
await jam.click('button[data-b="start"]');
await jam.waitForFunction(() => document.querySelector('.state').dataset.level === 'alarm');
const title = await jam.$eval('.state .st', (e) => e.textContent);
if (title !== 'Desviador 1 trabado') fail(`state panel says "${title}"`);
const followed = [];
for (let i = 0; i < 3; i++) {
  await jam.waitForFunction((prev) => {
    const b = document.querySelector('.plc button.next');
    return b && b.textContent !== prev;
  }, followed.at(-1) ?? null);
  if (i === 1) await jam.waitForFunction(() => !window.LIVE.plc.M['M0.5']); // the freed stroke ends before RESET
  followed.push(await jam.$eval('.plc button.next', (e) => e.textContent));
  await jam.click('.plc button.next');
}
await jam.waitForFunction(() => document.querySelector('.state').dataset.level === 'run');
console.log(`fault recovery: ${followed.join(' -> ')}`);

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
await browser.close();
console.log('e2e OK');
