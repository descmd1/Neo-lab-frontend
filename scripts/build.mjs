// Build entry point (FE-03.1 / DEF-021).
//   node scripts/build.mjs http   → PRODUCTION build in ./out      (real API; no mock code or demo data)
//   node scripts/build.mjs mock   → DEMO build in ./out-demo       (in-browser mock backend, for demos and E2E)
// NEXT_PUBLIC_API_MODE is set here explicitly, so a stray .env.local can't turn a production build into a demo build.
import { spawnSync } from 'node:child_process';
import { existsSync, renameSync, rmSync } from 'node:fs';

const mode = process.argv[2];
if (mode !== 'http' && mode !== 'mock') {
  console.error('Usage: node scripts/build.mjs <http|mock>');
  process.exit(2);
}
const env = { ...process.env, NEXT_PUBLIC_API_MODE: mode };
if (mode === 'http' && !env.NEXT_PUBLIC_API_URL) console.warn('⚠ NEXT_PUBLIC_API_URL is not set: the production build will call the API on its own origin.');

// Windows needs a shell to resolve npx. All arguments are fixed strings from this file.
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed (exit ${r.status})`);
};

const KEEP = 'out.production-kept';
console.log(`\n▶ ${mode === 'http' ? 'PRODUCTION (http)' : 'DEMO (mock)'} build`);
// A .next cache from a build in the other mode breaks prerendering, so always start clean.
rmSync('.next', { recursive: true, force: true });
// Next always exports to ./out. A demo build must not destroy an existing production ./out.
if (mode === 'mock' && existsSync('out')) {
  rmSync(KEEP, { recursive: true, force: true });
  renameSync('out', KEEP);
} else {
  rmSync('out', { recursive: true, force: true });
}

let ok = true;
try {
  run('npx', ['next', 'build']);
  run('node', ['scripts/postbuild.mjs']); // SW precache list + 5 MB budget
  if (mode === 'mock') {
    rmSync('out-demo', { recursive: true, force: true });
    renameSync('out', 'out-demo');
  }
  run('node', ['scripts/check-bundle.mjs', mode === 'mock' ? 'out-demo' : 'out', `--mode=${mode}`]);
} catch (e) {
  console.error(`\n✖ ${e.message}`);
  ok = false;
} finally {
  if (mode === 'mock' && existsSync(KEEP)) {
    rmSync('out', { recursive: true, force: true });
    renameSync(KEEP, 'out');
  }
}
process.exit(ok ? 0 : 1);
