// End-to-end check of the live page: node plc-sort/e2e/e2e.mjs [path-to-html]
// MARCHA -> parts reach chutes; PARADA DE EMERGENCIA -> FAULT lamp lit and I0.2 off; Paso x2 -> scan counter +2.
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
await page.goto(`file://${file}?tier=2`);
await page.waitForFunction(() => typeof window.seek === 'function' && document.querySelector('.plc'));
await page.waitForFunction(() => window.LIVE.t > 100); // first frame drawn: the loop is running

const chutes = () => page.$$eval('.rt .row[data-c] b', (els) => els.map((e) => Number(e.textContent.split('/')[0])));
const scanCount = async () => Number(await page.$eval('.scan .sc b', (e) => e.textContent));

await page.click('button[data-b="start"]');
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
const chipOn = (addr) => page.evaluate((a) => [...document.querySelectorAll('.chip')].find((c) => c.querySelector('b')?.textContent.trim() === a)?.classList.contains('on'), addr);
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

if (errors.length) fail(`page errors: ${errors.join(' | ')}`);
await browser.close();
console.log('e2e OK');
