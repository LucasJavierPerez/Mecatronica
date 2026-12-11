// Builds docs/index.html (GitHub Pages) from the teardown build output.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'teardown-out/dist/plc-sort.html');
const outDir = resolve(root, 'docs');

const TITLE = 'Estación de clasificación con PLC';
const DESC = 'Simulador 3D interactivo de una estación de clasificación controlada por un PLC (ladder Siemens) para enseñar Automatización Industrial.';
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

if (!existsSync(src)) {
  console.error(`site: ${src} not found. Build it first: npm run build (or just npm run site).`);
  process.exit(1);
}
let html = readFileSync(src, 'utf8');

function replaceOnce(pattern, replacement, label) {
  const m = html.match(pattern);
  if (!m) throw new Error(`build-site: anchor not found in ${src}: ${label}`);
  html = html.replace(pattern, () => replacement);
}

replaceOnce(/<html lang="en">/, '<html lang="es">', '<html lang="en">');
replaceOnce(
  /<title>[^<]*<\/title>/,
  [
    `<title>${TITLE}</title>`,
    `<meta name="description" content="${esc(DESC)}">`,
    `<meta property="og:title" content="${esc(TITLE)}">`,
    `<meta property="og:description" content="${esc(DESC)}">`,
    `<meta property="og:type" content="website">`,
  ].join('\n'),
  '<title>…</title>',
);

mkdirSync(outDir, { recursive: true });
const out = resolve(outDir, 'index.html');
writeFileSync(out, html);
writeFileSync(resolve(outDir, '.nojekyll'), '');

const mib = Buffer.byteLength(html) / 1024 ** 2;
console.log(`site: wrote ${out} (${mib.toFixed(2)} MiB)`);
if (mib > 1.2) console.warn(`site: WARNING size ${mib.toFixed(2)} MiB exceeds 1.2 MiB`);
