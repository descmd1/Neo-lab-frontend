import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * FE-06.2 / FE-13.2 (Batch 5, DEF-020): the app never opens a native browser dialog. Destructive actions use the
 * shared ConfirmSheet (src/components/ui.tsx). This static check covers screens the browser tests don't visit;
 * e2e/dialogs.demo.spec.ts checks the two destructive flows in a browser.
 */
const ROOT = join(__dirname, '..');
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}
const NATIVE = /\b(?:window\.|globalThis\.)?(?:confirm|alert|prompt)\s*\(/;
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('no native browser dialogs (DEF-020)', () => {
  it.each(files(join(ROOT, 'src')).map((f) => [relative(ROOT, f).replace(/\\/g, '/'), f] as const))('%s', (_n, f) => {
    const hits = code(readFileSync(f, 'utf8')).split('\n').filter((l) => NATIVE.test(l) && !/\bon[A-Z]\w*\s*\(|\b\w+Confirm\w*\s*\(|ConfirmSheet/.test(l));
    expect(hits).toEqual([]);
  });

  it('would catch the two calls the audit found (negative control)', () => {
    expect(NATIVE.test(code("if (!window.confirm(`Delete ${product.name}?`)) return;"))).toBe(true);
    expect(NATIVE.test(code("return typeof window !== 'undefined' && window.confirm('Stop this count?');"))).toBe(true);
  });
});
