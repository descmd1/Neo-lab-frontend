import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import { MockServer } from '@/lib/api/mock/server';

/**
 * Batch 6 stability (15 Dec 2026, `full-suite:167`): after the demo tool "Start from an empty shop", the old demo
 * shop came back (18 products, sequence 1: a fresh demo seed), so the catalogue showed "Already added". Cause:
 * `startEmpty()` deleted the database, reopened it and only then wrote the empty shop, outside the write lock; a
 * load that read the database in that gap found no state and seeded the demo shop. Starting an empty shop is now
 * one locked transaction, so no load can see a shop with no state.
 */

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('demo backend: "Start from an empty shop" while the shop is being read', () => {
  it('the shop stays empty when the database is read while it is being emptied (a page loading, another tab)', { timeout: 120_000 }, async () => {
    const reseeded: number[] = [];
    for (let i = 0; i < 24; i++) {
      const name = `empty-shop-race-${i}-${Math.random()}`;
      const tab = new MockServer(name);
      await tab.pull(null, 'owner'); // the seeded demo shop
      const emptying = tab.startEmpty();
      // A reader with nothing cached reads the database itself, at a different moment of the reset each time.
      for (let k = 0; k < i; k++) await tick();
      await new MockServer(name).pull(null, 'owner').catch(() => null);
      await emptying;
      const stored = await new MockServer(name).pull(null, 'owner'); // what the database holds now
      if (stored.products.length) reseeded.push(i);
    }
    expect(reseeded).toEqual([]);
  });
});
