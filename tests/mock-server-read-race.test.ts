import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import type { Mutation, ProductWithUnits } from '@/lib/api/contract';
import { MockServer } from '@/lib/api/mock/server';
import { DEMO_USERS } from '@/lib/api/mock/seed';

/**
 * Batch 6 stability (14 Dec 2026, `catalogue:9` and `activity:165`): a change was synced, but the shop's activity
 * never listed it. Cause: the demo backend's reads reloaded its state without the write lock, so a read that
 * overlapped a write could put the state from before the write back in memory, marked fresh, after the write had
 * saved. The write was in IndexedDB; this tab hid it until the next write. Reads now reload under a shared lock.
 */

const owner = DEMO_USERS.find((u) => u.role === 'owner')!;
const names = new Map(DEMO_USERS.map((u) => [u.id, u.name]));
const tick = () => new Promise((r) => setTimeout(r, 0));

async function writeWithReadsInFlight(server: MockServer, mutationId: string, mut: Mutation) {
  const write = server.applyMutation(mutationId, mut, 'owner', owner.id);
  // Reads while the write runs, as the sync loop's pull and the Activity screen make them.
  const reads: Promise<unknown>[] = [];
  for (let k = 0; k < 6; k++) { reads.push(server.activity({ limit: 1 }, true, names), server.pull(null, 'owner')); await tick(); }
  await write;
  await Promise.all(reads);
}

// Each test seeds the demo shop and runs 20-30 writes with reads in flight: ~4-5 s alone, more under load, so an
// explicit limit instead of Vitest's 5 s default (15 Dec 2026: timed out in the full suite with no assertion failing).
describe('demo backend: a read that overlaps a write never hides the write afterwards', () => {
  it('product edits: every one is listed by GET /activity as soon as its write has resolved', { timeout: 60_000 }, async () => {
    const server = new MockServer(`read-race-${Math.random()}`);
    const products = (await server.pull(null, 'owner')).products;
    const hidden: string[] = [];
    for (let i = 0; i < 30; i++) {
      const id = `edit-${i}`;
      await writeWithReadsInFlight(server, id, { kind: 'product.update', productId: products[i % products.length].id, patch: { isFavourite: i % 2 === 0 } });
      const page = await server.activity({ type: 'product.update', limit: 200 }, true, names);
      if (!page.entries.some((e) => e.id === id)) hidden.push(id);
    }
    expect(hidden).toEqual([]);
  });

  it('a bulk add from the catalogue: listed by GET /activity, and its products returned by the next pull', { timeout: 60_000 }, async () => {
    const server = new MockServer(`read-race-${Math.random()}`);
    const [template] = (await server.pull(null, 'owner')).products;
    const hidden: string[] = [];
    for (let i = 0; i < 20; i++) {
      const id = `bulk-${i}`;
      const products = [0, 1, 2].map((n) => {
        const pid = `p-${i}-${n}`;
        return { ...template, id: pid, name: `Item ${i}-${n}`, units: template.units.map((u) => ({ ...u, id: `${pid}-${u.id}` })) } as ProductWithUnits;
      });
      await writeWithReadsInFlight(server, id, { kind: 'products.createMany', products });
      const page = await server.activity({ type: 'products.createMany', limit: 200 }, true, names);
      const pulled = new Set((await server.pull(null, 'owner')).products.map((p) => p.id));
      if (!page.entries.some((e) => e.id === id) || !products.every((p) => pulled.has(p.id))) hidden.push(id);
    }
    expect(hidden).toEqual([]);
  });
});
