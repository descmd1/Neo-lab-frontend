import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpApiClient } from '@/lib/api/http-client';
import { ApiError } from '@/lib/api/contract';

/**
 * Sign in with Google (backend D-091): POST /auth/google with the ID token, then GET /me; a 404 means no
 * account uses that Google email, and POST /auth/google/register creates the business.
 */
const BASE = 'http://backend.test';
const TOKENS = {
  accessToken: 'test-access', accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
  refreshToken: 'test-refresh', refreshTokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString(), deviceId: 'dev-1',
};
const ME = {
  user: { id: 'u1', displayName: 'Ngozi Okafor', email: 'ngozi@example.test', phone: null, role: 'owner', mustChangePassword: false },
  business: { id: 'b1', name: 'Ngozi Stores', currency: 'NGN', timezone: 'Africa/Lagos' },
  permissions: ['cost.view'],
};

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; }, clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k),
  };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('HttpApiClient: Sign in with Google', () => {
  const realFetch = globalThis.fetch;
  let calls: Array<{ method: string; url: string; body: Record<string, unknown> | null }>;
  let googleAnswer: Response;

  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    calls = [];
    googleAnswer = json(TOKENS);
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const url = String(input);
      calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null });
      if (url.endsWith('/me')) return json(ME);
      if (url.endsWith('/auth/google/register')) return json({ ...TOKENS, business: ME.business }, 201);
      return googleAnswer;
    }) as typeof fetch;
  });
  afterEach(() => { globalThis.fetch = realFetch; vi.unstubAllGlobals(); });

  it('sends the ID token to POST /auth/google, then loads the account', async () => {
    const s = await new HttpApiClient(BASE).googleSignIn('google-id-token');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([`POST ${BASE}/auth/google`, `GET ${BASE}/me`]);
    expect(calls[0]!.body).toMatchObject({ idToken: 'google-id-token' });
    expect(s.user).toMatchObject({ name: 'Ngozi Okafor', role: 'owner', mustChangePassword: false });
    expect(s.business.name).toBe('Ngozi Stores');
  });

  it('a 404 (no account uses this Google email) reaches the screen as ApiError 404', async () => {
    googleAnswer = json({ code: 'not_found', message: 'No account uses this Google email yet.', requestId: 'r1' }, 404);
    await expect(new HttpApiClient(BASE).googleSignIn('google-id-token')).rejects.toSatisfy(
      (e: unknown) => e instanceof ApiError && e.status === 404,
    );
  });

  it('registering sends the token with the business details only (no name, email or password)', async () => {
    await new HttpApiClient(BASE).googleRegister({ idToken: 'google-id-token', businessName: 'Ngozi Stores', currency: 'NGN', timezone: 'Africa/Lagos' });
    const body = calls[0]!.body!;
    expect(calls[0]!.url).toBe(`${BASE}/auth/google/register`);
    expect(body).toMatchObject({ idToken: 'google-id-token', businessName: 'Ngozi Stores', currency: 'NGN', timezone: 'Africa/Lagos' });
    expect(Object.keys(body).filter((k) => ['ownerName', 'email', 'password'].includes(k))).toEqual([]);
  });
});
