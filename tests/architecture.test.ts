import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * DEF-021 regression (FE-03.1): app code outside src/lib/api must never import the mock backend,
 * demo tools or dev/test tooling. ESLint enforces the same rule; this test keeps it in `npm test` too.
 */
const ROOT = join(__dirname, '..', 'src');
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(ROOT).filter((f) => /\.(ts|tsx)$/.test(f));
const importsOf = (src: string) => [...src.matchAll(/(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1] ?? m[2]);

describe('mock and dev-tool isolation (DEF-021)', () => {
  it('no screen, component, hook or sync module imports the mock backend', () => {
    const offenders = files
      .filter((f) => !relative(ROOT, f).startsWith(join('lib', 'api')))
      .flatMap((f) => importsOf(readFileSync(f, 'utf8')).filter((i) => /(^|\/)api\/mock(\/|$)/.test(i)).map((i) => `${relative(ROOT, f)} → ${i}`));
    expect(offenders).toEqual([]);
  });

  it('no app code imports test or build tooling', () => {
    const banned = /^(@playwright\/|playwright|lighthouse|vitest|fake-indexeddb|eslint)/;
    const offenders = files.flatMap((f) => importsOf(readFileSync(f, 'utf8')).filter((i) => banned.test(i)).map((i) => `${relative(ROOT, f)} → ${i}`));
    expect(offenders).toEqual([]);
  });

  it('the API layer loads the mock only behind the build-time mode check', () => {
    const index = readFileSync(join(ROOT, 'lib', 'api', 'index.ts'), 'utf8');
    expect(index).not.toMatch(/^import[^;]*mock/m); // no static import of the mock
    const dynamic = [...index.matchAll(/import\('\.\/mock\/[^']+'\)/g)].length;
    expect(dynamic).toBeGreaterThan(0);
    expect(index.match(/process\.env\.NEXT_PUBLIC_API_MODE === 'http'/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
