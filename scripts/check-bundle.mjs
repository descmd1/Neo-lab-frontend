// Standalone budget check for CI (same rule as postbuild): fail if ./out > 5 MB.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const total = walk('out').filter((f) => !f.endsWith('.map')).reduce((t, f) => t + statSync(f).size, 0);
const limit = 5 * 1024 * 1024;
console.log(`out/ = ${(total / 1048576).toFixed(2)} MB (limit 5 MB)`);
process.exit(total > limit ? 1 : 0);
