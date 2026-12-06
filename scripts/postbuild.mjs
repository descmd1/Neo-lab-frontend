// Runs after `next build` (static export to ./out):
//  1. injects the precache list + version into out/sw.js
//  2. enforces the PRD's bundle budget (< 5 MB total app download) — exits 1 if over (FE-03 CI gate)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const OUT = 'out';
const BUDGET_BYTES = 5 * 1024 * 1024;

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

// RSC payloads (`<route>/index.txt`) ARE precached: Next.js fetches them for in-app navigation, and
// without them a screen never opened online can't be reached offline (DEF-024). They're build
// artifacts with no business data. Other .txt files (none today) stay out.
const files = walk(OUT).filter((f) => !f.endsWith('.map') && !f.endsWith('sw.js') && (!f.endsWith('.txt') || f.endsWith('index.txt')));
const hash = createHash('sha256');
let total = 0;
let gz = 0;
const urls = [];
const byType = {};
for (const f of files) {
  const buf = readFileSync(f);
  hash.update(f).update(buf);
  total += buf.length;
  gz += gzipSync(buf).length;
  const ext = f.split('.').pop();
  byType[ext] = (byType[ext] ?? 0) + buf.length;
  let url = '/' + relative(OUT, f).split(sep).join('/');
  if (url.endsWith('/index.html')) url = url.slice(0, -'index.html'.length);
  if (url === '/404.html' || url.startsWith('/404/')) continue;
  urls.push(url);
}
const version = hash.digest('hex').slice(0, 12);
const swPath = join(OUT, 'sw.js');
const sw = readFileSync(swPath, 'utf8')
  .replace('__VERSION__', version)
  .replace("const PRECACHE = self.__PRECACHE || [];", `const PRECACHE = ${JSON.stringify(urls.sort())};`);
writeFileSync(swPath, sw);

const mb = (n) => (n / 1024 / 1024).toFixed(2) + ' MB';
console.log(`\nPWA build ${version}`);
console.log(`  precached files: ${urls.length}`);
console.log(`  total size:      ${mb(total)} (gzip ${mb(gz)})  budget ${mb(BUDGET_BYTES)}`);
for (const [ext, n] of Object.entries(byType).sort((a, b) => b[1] - a[1])) console.log(`    .${ext.padEnd(12)} ${(n / 1024).toFixed(1)} KB`);
if (total > BUDGET_BYTES) {
  console.error(`\n✖ Bundle budget exceeded: ${mb(total)} > ${mb(BUDGET_BYTES)}`);
  process.exit(1);
}
console.log('✔ within budget\n');
