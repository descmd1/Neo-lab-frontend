import 'fake-indexeddb/auto'; // must load before Dexie
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { MockApiClient, MockServer } from '@/lib/api/mock/server';
import { DEMO_PASSWORD } from '@/lib/api/mock/auth';
import { DEMO_USERS } from '@/lib/api/mock/seed';
import { setNetworkSim } from '@/lib/api/mock/network';

/**
 * Batch 6 stability (24 Dec 2026: `account:100`, `full-suite:66`, `full-suite:91`, `smoke:31`). The demo shop
 * (about 2,500 stock events) used to be written by the first sync after sign-in. A page left in that moment abandoned
 * the write; the next page wrote it all again, and every other demo-backend call on that page waited behind it
 * (measured under four-worker load: 3–10 s). Signing in now completes only once the shop's data is stored, so the
 * first sync only reads.
 */

let n = 0;
const owner = DEMO_USERS.find((u) => u.role === 'owner')!;

/** What the demo backend's database holds, read directly (no sync, no MockServer cache). */
async function stored(name: string): Promise<{ hasState: boolean; events: number }> {
  if (!(await Dexie.exists(name))) return { hasState: false, events: 0 };
  const raw = new Dexie(name);
  await raw.open();
  try {
    const hasState = !!(await raw.table('meta').get('state'));
    const events = raw.tables.some((t) => t.name === 'events') ? await raw.table('events').count() : 0;
    return { hasState, events };
  } finally {
    raw.close();
  }
}

describe('demo backend: the shop exists before sign-in completes', () => {
  beforeEach(() => setNetworkSim({ offline: false, latencyMs: 0, failRate: 0, serverClockOffsetMs: 0 }));

  it('signing in stores the demo shop before returning, without any sync', async () => {
    const name = `sign-in-ready-${Date.now()}-${++n}`;
    const client = new MockApiClient({ getSession: () => null }, new MockServer(name));
    expect((await stored(name)).hasState).toBe(false);

    const session = await client.login(owner.phone!, DEMO_PASSWORD);
    expect(session.user.id).toBe(owner.id);

    const after = await stored(name);
    expect(after.hasState).toBe(true);
    expect(after.events).toBeGreaterThan(0);
  });

  it('a new page (another MockServer on the same database) reads the stored shop and does not write it again', async () => {
    const name = `sign-in-ready-${Date.now()}-${++n}`;
    await new MockApiClient({ getSession: () => null }, new MockServer(name)).login(owner.phone!, DEMO_PASSWORD);
    const before = await stored(name);

    const res = await new MockServer(name).pull(null, 'owner');
    expect(res.products.length).toBeGreaterThan(0);
    expect(res.cursor).toBe('1'); // the seeded shop, not a second seed
    expect((await stored(name)).events).toBe(before.events);
  });

  it('signing in again (or a second tab signing in at the same time) keeps the existing shop', async () => {
    const name = `sign-in-ready-${Date.now()}-${++n}`;
    const server = new MockServer(name);
    const client = new MockApiClient({ getSession: () => null }, server);
    await client.login(owner.phone!, DEMO_PASSWORD);
    const first = await stored(name);
    await Promise.all([
      client.login(owner.phone!, DEMO_PASSWORD),
      new MockApiClient({ getSession: () => null }, new MockServer(name)).login(owner.phone!, DEMO_PASSWORD),
    ]);
    expect(await stored(name)).toEqual(first);
  });
});
