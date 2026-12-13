import { beforeEach, describe, expect, it } from 'vitest';
import { dismissTip, isTipDismissed, onTipsChange } from '@/lib/tips/tips';

/** FE-19.2 (Batch 5, DEF-014): first-run tips, dismissed once per person on this phone. */

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

beforeEach(() => { (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage(); });

describe('first-run tips (FE-19.2)', () => {
  it('a tip shows until the person dismisses it, then stays dismissed (it is kept, not just in memory)', () => {
    expect(isTipDismissed('amaka', 'sell')).toBe(false);
    dismissTip('amaka', 'sell');
    expect(isTipDismissed('amaka', 'sell')).toBe(true);
    expect(JSON.parse(globalThis.localStorage.getItem('afroinv.tips.amaka')!)).toEqual(['sell']);
    dismissTip('amaka', 'sell'); // twice is the same
    expect(JSON.parse(globalThis.localStorage.getItem('afroinv.tips.amaka')!)).toEqual(['sell']);
  });

  it('is per person and per tip: someone else on the same phone still sees it, and other tips still show', () => {
    dismissTip('amaka', 'sell');
    expect(isTipDismissed('ngozi', 'sell')).toBe(false);
    expect(isTipDismissed('amaka', 'count')).toBe(false);
  });

  it('tells the screen to update when a tip is dismissed', () => {
    let n = 0;
    const off = onTipsChange(() => { n += 1; });
    dismissTip('amaka', 'delivery');
    off();
    dismissTip('amaka', 'products');
    expect(n).toBe(1);
  });

  it('a damaged or missing store shows tips again rather than failing', () => {
    globalThis.localStorage.setItem('afroinv.tips.amaka', 'not json');
    expect(isTipDismissed('amaka', 'sell')).toBe(false);
    (globalThis as { localStorage?: unknown }).localStorage = undefined;
    expect(() => dismissTip('amaka', 'sell')).not.toThrow();
    expect(isTipDismissed('amaka', 'sell')).toBe(false);
  });
});
