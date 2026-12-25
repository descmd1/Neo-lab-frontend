import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it, vi } from 'vitest';
import { MockServer } from '@/lib/api/mock/server';

/**
 * Batch 6 stability (25 Dec 2026, `alerts:82`): when a page opened, a screen's own read and the sync's pull each read
 * and projected every stored event of the demo shop (about 2,500), at the same time. Under load the second full read
 * held up the demo backend's other calls (turning notifications on took up to 7.5 s). Concurrent callers now share
 * one read; after another tab writes, the next read reads the stored state again (once) and sees the change.
 */

let n = 0;
type EventsTable = { events: { toArray: () => Promise<unknown[]> } };
const eventsTable = (s: MockServer) => (s as unknown as { db: EventsTable }).db.events;

describe('demo backend: callers that need the stored state at the same time share one read', () => {
  it('a new page (empty cache) with several reads at once reads the stored events once, and all get the same data', async () => {
    const name = `shared-read-${Date.now()}-${++n}`;
    await new MockServer(name).ensureState();
    const page = new MockServer(name); // a newly opened page: nothing cached
    const reads = vi.spyOn(eventsTable(page), 'toArray');
    const [a, b, c] = await Promise.all([page.pull(null, 'owner'), page.pull(null, 'owner'), page.pull(null, 'manager')]);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(a.products.length).toBeGreaterThan(0);
    expect(b).toEqual({ ...a, serverTime: b.serverTime });
    expect(c.products.map((p) => p.id)).toEqual(a.products.map((p) => p.id));
  });

  it('after another tab writes, this page reads the stored state again, once for all callers, and sees the change', async () => {
    const name = `shared-read-${Date.now()}-${++n}`;
    const page = new MockServer(name);
    await page.ensureState();
    const before = await page.pull(null, 'owner'); // this page has read and cached the shop
    const product = before.products[0]!;
    const renamed = `${product.name} (renamed in another tab)`;

    // Another tab: an independent instance on the same database writes the change and announces it.
    await new MockServer(name).applyMutation(`m-${n}`, { kind: 'product.update', productId: product.id, patch: { name: renamed } }, 'owner');
    // The announcement reaches this page asynchronously and marks its cached state out of date.
    await expect.poll(() => (page as unknown as { stale: boolean }).stale).toBe(true);

    const reads = vi.spyOn(eventsTable(page), 'toArray');
    const [a, b] = await Promise.all([page.pull(null, 'owner'), page.pull(null, 'manager')]);
    expect(reads).toHaveBeenCalledTimes(1); // read again from the database, once for both callers
    expect(a.products.find((p) => p.id === product.id)?.name).toBe(renamed);
    expect(b.products.find((p) => p.id === product.id)?.name).toBe(renamed);
  });
});
