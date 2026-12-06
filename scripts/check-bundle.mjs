// Bundle guard (FE-03 budget + FE-03.1 / DEF-021 isolation). Exits 1 on failure.
//   node scripts/check-bundle.mjs <dir> --mode=http   production: under 5 MB, NO mock code/data, NO dev tooling
//   node scripts/check-bundle.mjs <dir> --mode=mock   demo: under 5 MB, NO dev tooling, and the mock markers
//                                                     MUST be found (proves the guard's markers are real, not vacuous)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const dir = process.argv[2] ?? 'out';
const mode = (process.argv.find((a) => a.startsWith('--mode=')) ?? '--mode=http').slice(7);
const LIMIT = 5 * 1024 * 1024;

/** Strings that only exist in the mock server / demo seed. */
const MOCK_MARKERS = ['Mama Ngozi Foods', 'afroinv-mock-server', 'Mile 12 Market', 'Demo tools (mock backend only)'];
/** Strings that would only appear if dev/test tooling leaked into the app. */
const DEV_MARKERS = ['@playwright/test', 'playwright-core', 'fake-indexeddb', 'vitest', 'lighthouse', 'eslint-config-next'];

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(dir).filter((f) => !f.endsWith('.map'));
const total = files.reduce((t, f) => t + statSync(f).size, 0);
const textFiles = files.filter((f) => /\.(js|html|txt|json|css|webmanifest)$/.test(f));
const hits = (markers) => markers.flatMap((m) => textFiles.filter((f) => readFileSync(f, 'utf8').includes(m)).map((f) => `${m}  →  ${relative(dir, f)}`));

let failed = false;
console.log(`\nBundle guard: ${dir} (mode=${mode})`);
console.log(`  size: ${(total / 1048576).toFixed(2)} MB (limit 5 MB) ${total > LIMIT ? '✖' : '✔'}`);
if (total > LIMIT) failed = true;

const dev = hits(DEV_MARKERS);
console.log(`  dev/test tooling markers: ${dev.length ? '✖ FOUND' : '✔ none'}`);
dev.forEach((h) => console.log('    ' + h));
if (dev.length) failed = true;

const mock = hits(MOCK_MARKERS);
if (mode === 'http') {
  console.log(`  mock code / demo data markers: ${mock.length ? '✖ FOUND' : '✔ none'} (checked ${MOCK_MARKERS.length} markers in ${textFiles.length} files)`);
  mock.forEach((h) => console.log('    ' + h));
  if (mock.length) failed = true;
} else {
  const found = new Set(mock.map((h) => h.split('  →  ')[0]));
  const missing = MOCK_MARKERS.filter((m) => !found.has(m));
  console.log(`  control: mock markers present in demo build: ${missing.length ? `✖ missing ${missing.join(', ')}` : `✔ all ${MOCK_MARKERS.length} found`}`);
  if (missing.length) failed = true;
}
process.exit(failed ? 1 : 0);
