import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpApiClient } from '@/lib/api/http-client';
import type { Session } from '@/lib/api/contract';
import { setSession } from '@/lib/auth/session';

/**
 * Push subscriptions against the backend's contract (readiness report §2.0). POST /push/subscriptions has a strict
 * schema: endpoint, keys, expirationTime?, userAgent?. The client used to add deviceId and kinds, which the backend
 * refuses. Removal is DELETE /push/subscriptions/:id; the client used to send DELETE /push/subscriptions with a body.
 */
const BASE = 'http://backend.test';
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/test-endpoint';
const SUB_ID = '6f1c2b0a-1d2e-4c3b-9a8f-0e1d2c3b4a59';
const session = {
  accessToken: 'test-access-token', expiresAt: Date.now() + 3_600_000, refreshToken: 'test-refresh-token',
  user: { id: 'u1', name: 'Owner', role: 'owner' }, business: { id: 'b1', name: 'Test shop', currency: 'NGN', timezone: 'Africa/Lagos' },
  timezone: 'Africa/Lagos', permissions: ['cost.view'],
} as unknown as Session;

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; }, clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k),
  };
}

describe('HttpApiClient push subscriptions follow the backend contract', () => {
  const realFetch = globalThis.fetch;
  let calls: Array<{ method: string; url: string; body: string | null }>;

  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    calls = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ method, url: String(input), body: typeof init?.body === 'string' ? init.body : null });
      if (method === 'POST') return new Response(JSON.stringify({ id: SUB_ID, status: 'active' }), { status: 201, headers: { 'Content-Type': 'application/json' } });
      return new Response(null, { status: 204 });
    }) as typeof fetch;
    setSession(session);
  });
  afterEach(() => { globalThis.fetch = realFetch; setSession(null); vi.unstubAllGlobals(); });

  const subscribe = (client: HttpApiClient) =>
    client.subscribePush({ endpoint: ENDPOINT, keys: { p256dh: 'BPx-p256dh', auth: 'auth-secret' }, deviceId: 'device-1', kinds: ['low_stock'] });

  it('registration sends only the browser subscription: endpoint and keys (no deviceId, no kinds)', async () => {
    await subscribe(new HttpApiClient(BASE));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url).toBe(`${BASE}/push/subscriptions`);
    expect(JSON.parse(calls[0]!.body!)).toEqual({ endpoint: ENDPOINT, keys: { p256dh: 'BPx-p256dh', auth: 'auth-secret' } });
  });

  it('removal is DELETE /push/subscriptions/:id with the id the registration returned, and no body', async () => {
    const client = new HttpApiClient(BASE);
    await subscribe(client);
    await client.unsubscribePush({ endpoint: ENDPOINT });
    expect(calls[1]).toEqual({ method: 'DELETE', url: `${BASE}/push/subscriptions/${SUB_ID}`, body: null });
  });

  it('the id survives a new client (a page reload), and is forgotten once removed', async () => {
    await subscribe(new HttpApiClient(BASE));
    const later = new HttpApiClient(BASE);
    await later.unsubscribePush({ endpoint: ENDPOINT });
    await later.unsubscribePush({ endpoint: ENDPOINT });
    expect(calls.map((c) => c.method)).toEqual(['POST', 'DELETE']);
  });

  it('an endpoint this browser never registered with the backend is not sent anywhere', async () => {
    await new HttpApiClient(BASE).unsubscribePush({ endpoint: ENDPOINT });
    expect(calls).toEqual([]);
  });
});
