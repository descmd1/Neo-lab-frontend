import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HttpApiClient } from '@/lib/api/http-client';
import type { PullResponse, Session } from '@/lib/api/contract';
import { setSession } from '@/lib/auth/session';

/**
 * The real backend's delta pull (D-058). Found by the first real-backend run of the core workflow (25 Dec 2026): the
 * client sent `?cursor=<event sequence>`, which the backend's strict query schema refuses ("Unrecognized key:
 * \"cursor\""), so every pull after the first failed. The backend takes `?since=<changeCursor>` only.
 */
const BASE = 'http://backend.test';
const session = {
  accessToken: 'test-access-token', expiresAt: Date.now() + 3_600_000, refreshToken: 'test-refresh-token',
  user: { id: 'u1', name: 'Owner', role: 'owner' }, business: { id: 'b1', name: 'Test shop', currency: 'NGN', timezone: 'Africa/Lagos' },
  timezone: 'Africa/Lagos', permissions: ['cost.view'],
} as unknown as Session;

const body = (extra: Record<string, unknown>) => ({
  cursor: '17', serverTime: new Date().toISOString(), full: true,
  products: [], stock: [], batches: [], conflicts: [], suppliers: [], purchaseOrders: [], users: [], ...extra,
});

describe('HttpApiClient.pull: the backend\'s change cursor (D-058)', () => {
  const realFetch = globalThis.fetch;
  let urls: string[];
  let reply: Record<string, unknown>;

  beforeEach(() => {
    urls = [];
    reply = body({ changeCursor: '42' });
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    setSession(session);
  });
  afterEach(() => { globalThis.fetch = realFetch; setSession(null); });

  it('first pull: no query; the stored cursor is the tagged changeCursor, not the event sequence', async () => {
    const res: PullResponse = await new HttpApiClient(BASE).pull(null);
    expect(urls).toEqual([`${BASE}/sync/pull`]);
    expect(res.cursor).toBe('change:42');
    expect(res).not.toHaveProperty('changeCursor');
  });

  it('later pull: sends that changeCursor as `since`, and never a `cursor` key', async () => {
    const client = new HttpApiClient(BASE);
    const first = await client.pull(null);
    reply = body({ full: false, changeCursor: '57' });
    const second = await client.pull(first.cursor);
    expect(urls[1]).toBe(`${BASE}/sync/pull?since=42`);
    expect(urls.join(' ')).not.toContain('cursor=');
    expect(second.cursor).toBe('change:57');
  });

  it('a cursor stored by the earlier client (the event sequence) is not sent: the pull is a full one', async () => {
    await new HttpApiClient(BASE).pull('17');
    expect(urls).toEqual([`${BASE}/sync/pull`]);
  });

  it('a response without a changeCursor leaves no cursor, so the next pull is a full one', async () => {
    reply = body({});
    const res = await new HttpApiClient(BASE).pull(null);
    expect(res.cursor).toBe('');
  });
});
