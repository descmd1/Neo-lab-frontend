import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * FE-19.1 (Batch 5, DEF-018): no accounting or stock-keeping jargon in what people read (PRD: plain words).
 * Scans the user-facing text of the screens, components and the words the activity log and demo CSV produce:
 * JSX text and string literals that read like words (code-like strings such as ids, class names and paths are
 * skipped, and comments are removed first).
 */

const ROOT = join(__dirname, '..');
const BANNED: Array<[RegExp, string]> = [
  [/\bbatch(es)?\b/i, 'say "delivery" or "the oldest stock"'],
  [/cost of goods/i, 'say "cost of what you sold"'],
  [/\bcogs\b/i, 'say "cost of what you sold"'],
  [/\bfefo\b|\bfifo\b/i, 'say "oldest stock first"'],
  [/gross margin/i, 'say "profit on goods sold"'],
  [/\bsku\b/i, 'say "code"'],
  [/write-?offs?\b/i, 'say "thrown away"'],
  [/shrinkage|\bledger\b|accrual/i, 'plain words only'],
];

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p, ext) : ext.test(n) ? [p] : [];
  });
}
const SOURCES = [
  ...files(join(ROOT, 'src', 'app'), /\.tsx$/),
  ...files(join(ROOT, 'src', 'components'), /\.tsx$/),
  join(ROOT, 'src', 'lib', 'activity', 'entries.ts'),
  join(ROOT, 'src', 'lib', 'activity', 'feed.ts'),
  join(ROOT, 'src', 'lib', 'activity', 'local.ts'),
  join(ROOT, 'src', 'lib', 'api', 'mock', 'server.ts'), // demo CSV headers and messages
];

/** The user-facing text of a source file: JSX text and word-like string literals, comments removed. */
export function userText(src: string): string[] {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const out: string[] = [];
  for (const m of code.matchAll(/>([^<>{}]+)</g)) if (/[a-z]{2}/i.test(m[1])) out.push(m[1].trim());
  for (const m of code.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`\n]*)`/g)) {
    const s = m[1] ?? m[2] ?? m[3] ?? '';
    if (!/[a-z]{2}/i.test(s)) continue;
    if (/^[a-z0-9_./:@#?=&-]*$/.test(s)) continue; // ids, keys, paths, test ids
    if (/^(?:[a-z0-9:[\]/.%()_-]+\s+)*[a-z0-9:[\]/.%()_-]+$/.test(s) && /[-:]/.test(s)) continue; // class names
    out.push(s);
  }
  return out;
}

describe('no jargon in user-facing words (FE-19.1, DEF-018)', () => {
  it.each(SOURCES.map((f) => [relative(ROOT, f).replace(/\\/g, '/'), f] as const))('%s', (_name, file) => {
    const found: string[] = [];
    for (const text of userText(readFileSync(file, 'utf8'))) {
      for (const [re, hint] of BANNED) if (re.test(text)) found.push(`"${text}" (${hint})`);
    }
    expect(found).toEqual([]);
  });

  it('catches the audit\'s three findings (negative control)', () => {
    const before = `<Stat label={within < 0 ? 'Expired' : 'Batches'} />
      <p className="mt-1 text-xs text-ink-faint">What you throw away comes off the earliest batch.</p>
      const rows = [['Cost of goods sold', money(x)]];`;
    const hits = userText(before).filter((t) => BANNED.some(([re]) => re.test(t)));
    expect(hits).toEqual(['What you throw away comes off the earliest batch.', 'Batches', 'Cost of goods sold']);
  });

  it('skips code: identifiers, class names, test ids and comments', () => {
    const code = `// FEFO: sell the earliest batch first
      const b = batch.id; expiringBatches(); <li data-testid="batch-row" className="text-ink-faint px-2" />
      /* COGS */ const k = 'batchId';`;
    expect(userText(code).filter((t) => BANNED.some(([re]) => re.test(t)))).toEqual([]);
  });
});
