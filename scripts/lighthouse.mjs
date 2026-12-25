// FE-20.1 (Batch 6): Lighthouse on the static PRODUCTION build (no demo code), mobile, simulated 3G and CPU slowdown.
//   node scripts/lighthouse.mjs [dir=out]          → lighthouse-report/ (HTML + JSON per page, summary.json, summary.md)
// Exit 1 if any page's Largest Contentful Paint is 2.5 s or more, or its Total Blocking Time is 200 ms or more.
// Revised acceptance criteria, approved 25 Dec 2026 in place of the plan's "LCP and TTI < 3 s": TTI on simulated 3G is
// bounded by downloading the framework runtime (docs/remediation-evidence/batch-6/lighthouse.md), so it is still
// measured and reported, but as a diagnostic, not a release blocker.
//
// - Throttling: Lighthouse's simulated "regular 3G" preset (300 ms RTT, 700 Kbps down, 4x CPU slowdown); stricter
//   than its default "slow 4G" (150 ms, 1.6 Mbps). Simulated, not a real network: real 3G and devices stay external.
// - Served with gzip, as a production host serves it (scripts/serve-static.mjs, used by the E2E tests, doesn't compress).
// - Browser: Playwright's Chromium, or CHROME_PATH (e.g. installed Edge locally).
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

const DIR = process.argv[2] ?? 'out';
const OUT = process.env.LH_PRESET && process.env.LH_PRESET !== '3g' ? `lighthouse-report-${process.env.LH_PRESET}` : 'lighthouse-report';
const PAGES = ['/welcome/', '/login/', '/'];
const LCP_LIMIT_MS = 2500;
const TBT_LIMIT_MS = 200;
// LH_PRESET=slow4g: Lighthouse's own default mobile preset, for comparison only (the criteria apply to 3G).
const PRESETS = {
  '3g': { label: 'simulated regular 3G: 300 ms RTT, 700 Kbps, 4x CPU', throttling: { rttMs: 300, throughputKbps: 700, requestLatencyMs: 300 * 3.75, downloadThroughputKbps: 700 * 0.9, uploadThroughputKbps: 700 * 0.9, cpuSlowdownMultiplier: 4 } },
  slow4g: { label: 'simulated slow 4G (Lighthouse default): 150 ms RTT, 1.6 Mbps, 4x CPU', throttling: { rttMs: 150, throughputKbps: 1638.4, requestLatencyMs: 150 * 3.75, downloadThroughputKbps: 1638.4 * 0.9, uploadThroughputKbps: 750 * 0.9, cpuSlowdownMultiplier: 4 } },
};
const PRESET = PRESETS[process.env.LH_PRESET ?? '3g'];
if (!PRESET) { console.error('LH_PRESET must be 3g or slow4g'); process.exit(2); }
const THROTTLING = PRESET.throttling;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain', '.ico': 'image/x-icon' };

if (!existsSync(join(DIR, 'index.html'))) { console.error(`No build in ./${DIR}: run "npm run build" first.`); process.exit(2); }

const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = normalize(join(DIR, url));
  if (!file.startsWith(normalize(DIR))) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  const found = existsSync(file);
  if (!found) file = join(DIR, '404.html');
  let body = readFileSync(file);
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache' };
  if (/gzip/.test(req.headers['accept-encoding'] ?? '') && /text|javascript|json|svg|manifest/.test(type)) { body = gzipSync(body); headers['Content-Encoding'] = 'gzip'; }
  res.writeHead(found ? 200 : 404, headers).end(body);
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

async function chromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  try { return (await import('@playwright/test')).chromium.executablePath(); } catch { return undefined; }
}

const chrome = await chromeLauncher.launch({ chromePath: await chromePath(), chromeFlags: ['--headless=new', '--no-sandbox', '--disable-gpu'] });
mkdirSync(OUT, { recursive: true });
const rows = [];
try {
  for (const path of PAGES) {
    const result = await lighthouse(`http://localhost:${port}${path}`, { port: chrome.port, output: ['html', 'json'], logLevel: 'error', onlyCategories: ['performance'] }, {
      extends: 'lighthouse:default',
      settings: { formFactor: 'mobile', screenEmulation: { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false }, throttlingMethod: 'simulate', throttling: THROTTLING },
    });
    const a = result.lhr.audits;
    const ms = (id) => Math.round(a[id].numericValue);
    const row = { page: path, score: Math.round(result.lhr.categories.performance.score * 100), fcp: ms('first-contentful-paint'), lcp: ms('largest-contentful-paint'), tti: ms('interactive'), speedIndex: ms('speed-index'), tbt: ms('total-blocking-time'), bytes: a['total-byte-weight'].numericValue };
    row.pass = row.lcp < LCP_LIMIT_MS && row.tbt < TBT_LIMIT_MS;
    rows.push(row);
    const name = path === '/' ? 'root' : path.replace(/\//g, '');
    writeFileSync(join(OUT, `${name}.report.html`), result.report[0]);
    writeFileSync(join(OUT, `${name}.report.json`), result.report[1]);
  }
} finally {
  await chrome.kill();
  server.close();
}

const meta = { lighthouse: (await import('lighthouse/package.json', { with: { type: 'json' } })).default.version, build: DIR, throttling: PRESET.label, servedWith: 'gzip', limits: { lcpMs: LCP_LIMIT_MS, tbtMs: TBT_LIMIT_MS }, ttiDiagnosticOnly: true, at: new Date().toISOString() };
writeFileSync(join(OUT, 'summary.json'), JSON.stringify({ ...meta, pages: rows }, null, 2));
const md = [
  `Lighthouse ${meta.lighthouse}, ${meta.throttling}, production build served with gzip. Limits: LCP < ${LCP_LIMIT_MS} ms and TBT < ${TBT_LIMIT_MS} ms (TTI reported, not a limit).`, '',
  '| Page | Score | FCP | LCP | TTI (diagnostic) | Speed index | TBT | Bytes | Pass |', '|---|---:|---:|---:|---:|---:|---:|---:|---|',
  ...rows.map((r) => `| ${r.page} | ${r.score} | ${r.fcp} ms | ${r.lcp} ms | ${r.tti} ms | ${r.speedIndex} ms | ${r.tbt} ms | ${Math.round(r.bytes / 1024)} KB | ${r.pass ? 'yes' : '**no**'} |`),
].join('\n');
writeFileSync(join(OUT, 'summary.md'), md + '\n');
console.log(md);
process.exit(rows.every((r) => r.pass) ? 0 : 1);
