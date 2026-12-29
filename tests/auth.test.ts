import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpApiClient } from '@/lib/api/http-client';
import { NetworkError, SessionExpiredError, type Session } from '@/lib/api/contract';
import { demoSession, MockApiClient, MockServer } from '@/lib/api/mock/server';
import { setApi } from '@/lib/api';
import {
  __setRefreshStoreForTests, __simulateRestartForTests, can, getAuthState, getSession, HttpOnlyCookieStore,
  LocalStorageRefreshStore, getAccessToken, markSessionExpired, setSession,
} from '@/lib/auth/session';
import { createRenewer } from '@/lib/auth/renewal';
import { LocalDb, setDb, db } from '@/lib/db/local-db';
import { getSyncStatus, pushOutbox, syncNow, cancelScheduledSync } from '@/lib/sync/engine';
import { recordSale, updateProduct } from '@/lib/sync/actions';
import { loadLocalView } from '@/lib/sync/local-stock';
import { pullChanges } from '@/lib/sync/engine';
import { setNetworkSim } from '@/lib/api/mock/network';

/**
 * Batch 0 regression tests (FE-04.1, FE-05.1): DEF-022 (no session-expiry handling),
 * DEF-023 (unbounded / uncoordinated renewal), DEF-015 frontend part (token storage).
 */

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  dump() { return [...this.m.entries()]; }
}
const ls = new MemoryStorage();
(globalThis as unknown as { localStorage: Storage }).localStorage = ls;

const base = demoSession('owner');
const session = (accessToken: string, refreshToken = 'refresh-1', ttlMs = 15 * 60_000): Session => ({ ...base, accessToken, refreshToken, expiresAt: Date.now() + ttlMs });
/** What the real backend's POST /auth/refresh returns: a new token pair (refresh tokens are single use). */
const tokens = (accessToken: string, refreshToken: string, ttlMs = 15 * 60_000) => ({
  accessToken, accessTokenExpiresAt: new Date(Date.now() + ttlMs).toISOString(), refreshToken, refreshTokenExpiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(), deviceId: 'device-1',
});

type Route = (init: RequestInit & { headers: Record<string, string> }) => Promise<Response> | Response;
let routes: Record<string, Route>;
let calls: Array<{ path: string; init: RequestInit & { headers: Record<string, string> } }>;
const json = (status: number, body: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const count = (path: string) => calls.filter((c) => c.path === path).length;

beforeEach(() => {
  cancelScheduledSync(); // no stray debounced sync from a previous test
  ls.clear();
  __setRefreshStoreForTests(new LocalStorageRefreshStore());
  setSession(null);
  routes = {};
  calls = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit & { headers: Record<string, string> }) => {
    const path = url.replace('https://api.test', '').split('?')[0];
    calls.push({ path, init });
    const r = routes[path];
    if (!r) return json(404, { code: 'not_found', message: path });
    return r(init);
  });
});
afterEach(() => vi.unstubAllGlobals());

const client = () => new HttpApiClient('https://api.test', { renewRetryDelaysMs: [0, 0] });
const authOf = (init: { headers: Record<string, string> }) => init.headers.Authorization;

describe('token renewal is single-flight and bounded (DEF-023)', () => {
  it('waits 60 seconds for a slow renewal: an answer after 59 is used, and the token is sent once', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const slow = (ms: number): Route => (init) => new Promise((resolve, reject) => {
        const t = setTimeout(() => resolve(json(200, tokens('late-token', 'refresh-2'))), ms);
        init.signal!.addEventListener('abort', () => { clearTimeout(t); reject(new Error('aborted')); });
      });
      setSession(session('old-token'));
      routes['/auth/refresh'] = slow(59_000);
      const renewed = client().refresh();
      await vi.advanceTimersByTimeAsync(59_000);
      await renewed;
      expect(count('/auth/refresh')).toBe(1);
      expect(getAccessToken()).toBe('late-token');

      // It is still bounded: with no answer at all the app gives up, and the person stays signed in.
      routes['/auth/refresh'] = slow(600_000);
      const never = new HttpApiClient('https://api.test', { renewRetryDelaysMs: [] }).refresh();
      const gaveUp = expect(never).rejects.toBeInstanceOf(NetworkError);
      await vi.advanceTimersByTimeAsync(60_000);
      await gaveUp;
      expect(getAuthState()).not.toBe('expired');
    } finally { vi.useRealTimers(); }
  });

  it('AUD-AUTH-01 five parallel requests that get 401 share exactly one renewal', async () => {
    setSession(session('old-token'));
    routes['/alerts'] = (init) => (authOf(init) === 'Bearer new-token' ? json(200, []) : json(401, { code: 'unauthorized', message: 'expired' }));
    routes['/auth/refresh'] = async () => { await new Promise((r) => setTimeout(r, 20)); return json(200, tokens('new-token', 'refresh-2')); };
    const c = client();
    const results = await Promise.all(Array.from({ length: 5 }, () => c.listAlerts()));
    expect(results).toEqual([[], [], [], [], []]);
    expect(count('/auth/refresh')).toBe(1);
    expect(getAuthState()).toBe('active');
  });

  it('AUD-AUTH-02 a server that always answers 401 gets 1 renewal + 1 retry, then the session expires (no loop)', async () => {
    setSession(session('old-token'));
    routes['/alerts'] = () => json(401, { code: 'unauthorized', message: 'nope' });
    routes['/auth/refresh'] = () => json(200, tokens('new-token', 'refresh-2'));
    const c = client();
    await expect(c.listAlerts()).rejects.toBeInstanceOf(SessionExpiredError);
    expect(count('/auth/refresh')).toBe(1);
    expect(count('/alerts')).toBe(2);
    expect(getAuthState()).toBe('expired');
    // Once expired, nothing more goes to the server until the person signs in again.
    await expect(c.listAlerts()).rejects.toBeInstanceOf(SessionExpiredError);
    expect(count('/alerts')).toBe(2);
    expect(count('/auth/refresh')).toBe(1);
  });

  it('AUD-AUTH-03 renewal hit by network errors: 3 attempts in total, then NetworkError; session kept', async () => {
    setSession(session('old-token'));
    __simulateRestartForTests(); // access token lost (memory only); renewal needed before the request
    routes['/auth/refresh'] = () => { throw new TypeError('Failed to fetch'); };
    routes['/alerts'] = () => json(200, []);
    await expect(client().listAlerts()).rejects.toBeInstanceOf(NetworkError);
    expect(count('/auth/refresh')).toBe(3);
    expect(count('/alerts')).toBe(0);
    expect(getAuthState()).toBe('unconfirmed'); // offline, NOT expired
    expect(getSession()?.user.id).toBe(base.user.id);
  });

  it('AUD-AUTH-03b default backoff between renewal attempts is 1 s then 3 s', async () => {
    const waits: number[] = [];
    const r = createRenewer(async () => { throw new NetworkError(); }, { sleep: async (ms) => { waits.push(ms); } });
    await expect(r.renew()).rejects.toBeInstanceOf(NetworkError);
    expect(waits).toEqual([1000, 3000]);
  });
});

describe('session expiry keeps data on the phone (DEF-022)', () => {
  it('AUD-AUTH-04 renewal refused (401) → session expired; outbox, products and profile untouched', async () => {
    const server = new MockServer(`auth-srv-${Date.now()}`);
    setDb(new LocalDb(`auth-dev-${Date.now()}`));
    setSession(session('old-token'));
    setApi(new MockApiClient({ getSession: () => getSession(), getRole: () => 'owner' }, server));
    setNetworkSim({ offline: false, latencyMs: 0, failRate: 0 });
    await pullChanges();
    const view = await loadLocalView();
    const garri = view.products.find((p) => p.name.startsWith('Garri'))!;
    await recordSale(garri, garri.units.find((u) => u.name === 'cup')!, 2);
    const before = { outbox: await db().outbox.count(), products: await db().products.count() };

    __simulateRestartForTests();
    routes['/auth/refresh'] = () => json(401, { code: 'refresh_invalid', message: 'Refresh token expired' });
    await expect(client().listAlerts()).rejects.toBeInstanceOf(SessionExpiredError);

    expect(getAuthState()).toBe('expired');
    expect(getSession()?.user.id).toBe(base.user.id); // profile kept
    expect(ls.getItem('afroinv.refresh')).toBeNull(); // refused credential dropped
    expect({ outbox: await db().outbox.count(), products: await db().products.count() }).toEqual(before);
    expect((await db().outbox.toArray()).every((o) => o.status === 'pending')).toBe(true);
  });

  it('AUD-AUTH-07 while expired, sync makes no server calls and leaves the outbox pending', async () => {
    const server = new MockServer(`auth-srv7-${Date.now()}`);
    setDb(new LocalDb(`auth-dev7-${Date.now()}`));
    setSession(session('t'));
    const mock = new MockApiClient({ getSession: () => getSession(), getRole: () => 'owner' }, server);
    setApi(mock);
    await pullChanges();
    const garri = (await loadLocalView()).products.find((p) => p.name.startsWith('Garri'))!;
    await recordSale(garri, garri.units[0], 1);
    markSessionExpired();
    const push = vi.spyOn(mock, 'pushEvents');
    const pull = vi.spyOn(mock, 'pull');
    await syncNow();
    expect(push).not.toHaveBeenCalled();
    expect(pull).not.toHaveBeenCalled();
    expect(getSyncStatus().phase).toBe('expired');
    expect((await db().outbox.toArray()).map((o) => o.status)).toEqual(['pending']);
  });

  it('AUD-AUTH-08 a queued product change hit by session expiry stays pending (not rejected)', async () => {
    setDb(new LocalDb(`auth-dev8-${Date.now()}`));
    setSession(session('t'));
    const server = new MockServer(`auth-srv8-${Date.now()}`);
    const mock = new MockApiClient({ getSession: () => getSession(), getRole: () => 'owner' }, server);
    setApi(mock);
    await pullChanges();
    const p = (await loadLocalView()).products[0];
    await updateProduct(p.id, { isFavourite: !p.isFavourite });
    vi.spyOn(mock, 'applyMutation').mockRejectedValue(new SessionExpiredError());
    await expect(pushOutbox()).rejects.toBeInstanceOf(SessionExpiredError);
    expect((await db().outbox.toArray()).map((o) => o.status)).toEqual(['pending']);
  });

  it('AUD-AUTH-09 after a restart the first server call renews, then uses the new token', async () => {
    setSession(session('old-token', 'refresh-1'));
    __simulateRestartForTests();
    expect(getAuthState()).toBe('unconfirmed');
    routes['/auth/refresh'] = (init) => (JSON.parse(String(init.body)).refreshToken === 'refresh-1' ? json(200, tokens('fresh', 'refresh-2')) : json(401, {}));
    routes['/alerts'] = (init) => (authOf(init) === 'Bearer fresh' ? json(200, []) : json(401, {}));
    await expect(client().listAlerts()).resolves.toEqual([]);
    expect(calls.map((c) => c.path)).toEqual(['/auth/refresh', '/alerts']);
    expect(getAuthState()).toBe('active');
    expect(ls.getItem('afroinv.refresh')).toBe('refresh-2'); // rotated
  });
});

describe('token storage (DEF-015 frontend part)', () => {
  it('AUD-AUTH-05 access tokens never reach localStorage or IndexedDB; the old all-in-one session is migrated', async () => {
    // Old format: whole Session (access token included) under afroinv.session.
    ls.setItem('afroinv.session', JSON.stringify(session('legacy-access', 'legacy-refresh')));
    __simulateRestartForTests();
    expect(getSession()?.user.id).toBe(base.user.id);
    expect(ls.getItem('afroinv.session')).toBeNull();
    expect(ls.getItem('afroinv.refresh')).toBe('legacy-refresh');

    setSession(session('secret-access-A', 'refresh-A'));
    routes['/alerts'] = (init) => (authOf(init) === 'Bearer secret-access-B' ? json(200, []) : json(401, {}));
    routes['/auth/refresh'] = () => json(200, tokens('secret-access-B', 'refresh-B'));
    await client().listAlerts();

    setDb(new LocalDb(`auth-dev5-${Date.now()}`));
    const idbText = JSON.stringify(await db().kv.toArray());
    const lsText = JSON.stringify(ls.dump());
    for (const t of ['legacy-access', 'secret-access-A', 'secret-access-B']) {
      expect(lsText).not.toContain(t);
      expect(idbText).not.toContain(t);
    }
  });

  it('AUD-AUTH-06 HttpOnly-cookie mode stores no refresh token and sends credentials: include', async () => {
    __setRefreshStoreForTests(new HttpOnlyCookieStore());
    setSession(session('a1', 'should-not-be-stored'));
    expect(JSON.stringify(ls.dump())).not.toContain('should-not-be-stored');
    __simulateRestartForTests();
    routes['/auth/refresh'] = (init) => (init.credentials === 'include' ? json(200, tokens('a2', '')) : json(401, {}));
    routes['/alerts'] = (init) => (authOf(init) === 'Bearer a2' ? json(200, []) : json(401, {}));
    await expect(client().listAlerts()).resolves.toEqual([]);
    const refreshCall = calls.find((c) => c.path === '/auth/refresh')!;
    expect(refreshCall.init.credentials).toBe('include');
    expect(JSON.parse(String(refreshCall.init.body))).toEqual({});
    expect(calls.find((c) => c.path === '/alerts')!.init.credentials).toBe('same-origin');
  });
});

/**
 * Owner's decision (7 Dec 2026): the backend will include the person's current role and permissions in the
 * session-renewal response (requested from the backend team; readiness report §4.3). The phone must apply them
 * IMMEDIATELY after renewal and remove access to newly restricted functions. The server stays the authority.
 * EXPECTED FAILURE until that change is built (HttpApiClient.refreshOnce keeps the role from sign-in today).
 */
describe('role change applied at renewal (requested backend change; expected failure until built)', () => {
  it('AUD-ROLE-05 a renewal that reports a lower role and fewer permissions updates the phone at once', async () => {
    const owner = { ...session('old-token'), permissions: ['cost.view', 'report.view', 'count.submit', 'staff.manage_attendants'] };
    setSession(owner);
    expect(can('owner', 'viewCost')).toBe(true);
    // The owner demoted this person to attendant; the next renewal says so.
    routes['/auth/refresh'] = () => json(200, { ...tokens('new-token', 'refresh-2'), user: { id: owner.user.id, displayName: owner.user.name, role: 'attendant' }, permissions: [] });
    routes['/alerts'] = (init) => (authOf(init) === 'Bearer new-token' ? json(200, []) : json(401, {}));
    __simulateRestartForTests(); // no access token in memory: the next call renews first
    await client().listAlerts();
    expect(getSession()?.user.role).toBe('attendant');
    expect(getSession()?.permissions).toEqual([]);
    expect(can('attendant', 'viewCost')).toBe(false);
    expect(can('attendant', 'submitCount')).toBe(false);
  });
});
