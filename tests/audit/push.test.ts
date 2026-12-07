import 'fake-indexeddb/auto'; // must load before Dexie
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mockAuth } from '@/lib/api/mock/auth';
import { setNetworkSim } from '@/lib/api/mock/network';
import { signIn, signOut } from '@/lib/auth/account';
import { getSession } from '@/lib/auth/session';
import {
  __setPushPlatformForTests, disableNotifications, enableNotifications, notificationState, NotificationsError, pendingCleanup,
  pushRecord, readPushEnv, retryPushCleanup, setNotificationKinds, wasDismissed, type PushEnv, type PushPlatform, type PushSubscriptionLike,
} from '@/lib/push/push';
import { acct, loginAs, phone, registerAccountSetup, signInAs } from './account-helpers';

/** FE-15.2 regression tests. A fake browser platform stands in for Notification + PushManager. */
class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
}
(globalThis as unknown as { localStorage: Storage }).localStorage = new MemoryStorage();

const KEY = 'BNQ8yWikY_oL4RLcGKtsKNNmTXtNNs5b6G0SNDOuklWdKOySBlGe-k7aqhfIVZQCorLz7QGS_sAnsG0oKgvGq6s';
let fake: ReturnType<typeof makeFake>;
let n = 0;

function makeFake() {
  const st = { supported: true, ios: false, standalone: false, permission: 'default' as NotificationPermission, answer: 'granted' as NotificationPermission, sub: null as PushSubscriptionLike | null, requests: 0, subscribes: 0, unsubscribes: 0 };
  const platform: PushPlatform = {
    supported: () => st.supported, isIos: () => st.ios, standalone: () => st.standalone,
    permission: () => st.permission,
    requestPermission: async () => { st.requests += 1; await new Promise((r) => setTimeout(r, 5)); st.permission = st.answer; return st.permission; },
    getSubscription: async () => st.sub,
    subscribe: async () => {
      st.subscribes += 1;
      await new Promise((r) => setTimeout(r, 10));
      const endpoint = `https://push.example/send/${++n}-${Date.now()}`;
      st.sub = { endpoint, toJSON: () => ({ endpoint, keys: { p256dh: 'p256dh-key', auth: 'auth-key' } }), unsubscribe: async () => { st.unsubscribes += 1; st.sub = null; return true; } };
      return st.sub;
    },
  };
  return { st, platform };
}

registerAccountSetup();
beforeEach(async () => {
  await mockAuth().reset(); // each test starts with no push subscriptions (demo people are re-seeded)
  globalThis.localStorage.clear();
  fake = makeFake();
  __setPushPlatformForTests(fake.platform, KEY);
});
afterEach(() => __setPushPlatformForTests(null));

const subsFor = async (userId: string) => (await mockAuth().pushSubscriptions()).filter((s) => s.userId === userId);
const env = (over: Partial<PushEnv>): PushEnv => ({ supported: true, isIos: false, standalone: false, permission: 'default', subscribed: false, registeredForMe: false, vapidKey: KEY, ...over });

describe('notification states (granted / denied / dismissed / unsupported)', () => {
  it('AUD-PUSH-01 state rules', () => {
    expect(notificationState(env({ supported: false }))).toBe('unsupported');
    expect(notificationState(env({ supported: false, isIos: true }))).toBe('install-needed');
    expect(notificationState(env({ supported: false, isIos: true, standalone: true }))).toBe('unsupported');
    expect(notificationState(env({ vapidKey: undefined }))).toBe('not-configured');
    expect(notificationState(env({ permission: 'denied' }))).toBe('blocked');
    expect(notificationState(env({ permission: 'default' }))).toBe('off');
    expect(notificationState(env({ permission: 'granted', subscribed: true, registeredForMe: false }))).toBe('off'); // registered for someone else
    expect(notificationState(env({ permission: 'granted', subscribed: true, registeredForMe: true }))).toBe('on');
  });

  it('AUD-PUSH-02 reading the state never asks the browser for permission', async () => {
    await signInAs('owner');
    await readPushEnv();
    await readPushEnv();
    expect(fake.st.requests).toBe(0);
  });

  it('AUD-PUSH-03 granted → subscribed and registered for this person and shop', async () => {
    const s = await signInAs('owner');
    expect(await enableNotifications()).toBe('on');
    expect(fake.st.requests).toBe(1);
    const subs = await subsFor(s.user.id);
    expect(subs).toEqual([expect.objectContaining({ userId: s.user.id, businessId: s.business.id, kinds: ['low_stock', 'near_expiry'] })]);
    expect(notificationState(await readPushEnv())).toBe('on');
  });

  it('AUD-PUSH-04 dismissed and denied: no subscription is created', async () => {
    const s = await signInAs('owner');
    fake.st.answer = 'default'; // closed the browser question
    expect(await enableNotifications()).toBe('dismissed');
    expect(wasDismissed()).toBe(true);
    expect(fake.st.subscribes).toBe(0);
    fake.st.answer = 'denied';
    expect(await enableNotifications()).toBe('blocked');
    expect(fake.st.subscribes).toBe(0);
    expect(await subsFor(s.user.id)).toEqual([]);
    expect(notificationState(await readPushEnv())).toBe('blocked');
  });

  it('AUD-PUSH-04b unsupported browser: turning on is refused with a plain message', async () => {
    await signInAs('owner');
    fake.st.supported = false;
    await expect(enableNotifications()).rejects.toBeInstanceOf(NotificationsError);
  });
});

describe('subscription creation, repeats, preferences and cancellation', () => {
  it('AUD-PUSH-05 repeated and simultaneous attempts create ONE browser subscription and ONE server record', async () => {
    const s = await signInAs('owner');
    await Promise.all([enableNotifications(), enableNotifications(), enableNotifications()]);
    await enableNotifications(); // again later: reuses the existing subscription
    expect(fake.st.requests).toBe(1);
    expect(fake.st.subscribes).toBe(1);
    expect(await subsFor(s.user.id)).toHaveLength(1);
  });

  it('AUD-PUSH-06 preferences: kinds are updated on the server; choosing none turns notifications off', async () => {
    const s = await signInAs('owner');
    await enableNotifications();
    await setNotificationKinds(['near_expiry']);
    expect((await subsFor(s.user.id))[0].kinds).toEqual(['near_expiry']);
    expect(pushRecord()?.kinds).toEqual(['near_expiry']);
    await setNotificationKinds([]);
    expect(await subsFor(s.user.id)).toEqual([]);
    expect(fake.st.sub).toBeNull();
  });

  it('AUD-PUSH-07 turning off: browser subscription removed at once; server told now, or later when back online', async () => {
    const s = await signInAs('owner');
    await enableNotifications();
    setNetworkSim({ offline: true });
    await disableNotifications();
    expect(fake.st.sub).toBeNull(); // nothing more can arrive on this phone, even offline
    expect(pendingCleanup()).toEqual([expect.objectContaining({ userId: s.user.id })]);
    expect(await subsFor(s.user.id)).toHaveLength(1); // server not told yet
    setNetworkSim({ offline: false });
    expect(await retryPushCleanup()).toBe(1);
    expect(await subsFor(s.user.id)).toEqual([]);
    expect(pendingCleanup()).toEqual([]);
  });

  it('AUD-PUSH-07c if the app is not ready to subscribe, turning on gives up with a plain message (never stuck busy)', async () => {
    await signInAs('owner');
    fake.platform.subscribe = () => new Promise(() => undefined); // never resolves (worker still installing)
    const { vi } = await import('vitest');
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const p = enableNotifications();
      const check = expect(p).rejects.toThrow(/still getting ready/);
      await vi.advanceTimersByTimeAsync(25_000);
      await check;
    } finally { vi.useRealTimers(); }
    expect(pushRecord()).toBeNull();
  });

  it('AUD-PUSH-07b turning on offline fails clearly and leaves no half-registered record', async () => {
    await signInAs('owner');
    setNetworkSim({ offline: true });
    await expect(enableNotifications()).rejects.toThrow(/Needs internet/);
    expect(pushRecord()).toBeNull();
    expect(notificationState(await readPushEnv())).toBe('off');
  });
});

describe('identity, shop membership and roles', () => {
  it('AUD-PUSH-08 sign-out turns the person\'s notifications off (browser and server)', async () => {
    const s = await signInAs('owner');
    await enableNotifications();
    await signOut('none');
    expect(fake.st.sub).toBeNull();
    expect(await subsFor(s.user.id)).toEqual([]);
    expect(pushRecord()).toBeNull();
  });

  it('AUD-PUSH-09 someone else signing in releases the previous person\'s subscription; the new person must opt in', async () => {
    const owner = await signInAs('owner');
    await enableNotifications();
    await signInAs('attendant');
    expect(await subsFor(owner.user.id)).toEqual([]);
    expect(notificationState(await readPushEnv())).toBe('off');
    expect(await enableNotifications()).toBe('on'); // attendants may receive stock alerts too (no cost in them)
    expect((await mockAuth().pushSubscriptions()).map((x) => x.userId)).toEqual([getSession()!.user.id]);
  });

  it('AUD-PUSH-09b cleanup queued for a person is never sent while someone else is signed in', async () => {
    const owner = await signInAs('owner');
    await enableNotifications();
    setNetworkSim({ offline: true });
    await disableNotifications(); // owner's server-side removal queued
    setNetworkSim({ offline: false });
    await signIn(await loginAs('manager'));
    expect(await retryPushCleanup()).toBe(0);
    expect(pendingCleanup()).toEqual([expect.objectContaining({ userId: owner.user.id })]);
  });

  it('AUD-PUSH-10 the mock: same endpoint re-registered by another person moves to them; nobody can remove another person\'s subscription', async () => {
    const owner = await signInAs('owner');
    await enableNotifications();
    const endpoint = pushRecord()!.endpoint;
    const managerSession = await loginAs('manager');
    await signIn(managerSession); // releases the owner's
    await acct.client.subscribePush({ endpoint, keys: { p256dh: 'a', auth: 'b' }, deviceId: 'd', kinds: ['low_stock'] });
    expect((await mockAuth().pushSubscriptions()).filter((x) => x.endpoint === endpoint).map((x) => x.userId)).toEqual([managerSession.user.id]);
    await signIn(await loginAs('attendant'));
    await acct.client.unsubscribePush({ endpoint }); // not theirs: silent no-op
    expect((await mockAuth().pushSubscriptions()).some((x) => x.endpoint === endpoint)).toBe(true);
    expect(owner.user.id).not.toBe(managerSession.user.id);
  });

  it('AUD-PUSH-11 a deactivated person\'s subscriptions are deleted on the server', async () => {
    await signInAs('owner');
    const inv = await acct.client.createInvite('attendant', 'Short stay');
    const temp = await acct.client.acceptInvite({ code: inv.code, displayName: 'Short stay', phone: phone(), password: 'temp-password' });
    await signIn(temp);
    await enableNotifications();
    expect(await subsFor(temp.user.id)).toHaveLength(1);
    await signIn(await loginAs('owner'));
    await acct.client.updateStaff(temp.user.id, { status: 'deactivated' });
    expect(await subsFor(temp.user.id)).toEqual([]);
  });
});

/**
 * Batch 3 review follow-up. The REAL browser adapter (not the fake platform above), with browser globals
 * stubbed so that the service worker is still installing: `navigator.serviceWorker.ready` never settles.
 * Found in Batch 3: reading the state used to await `ready`, so on a first visit (worker still installing,
 * e.g. slow 3G) the settings card stayed empty until the worker finished.
 */
describe('reading the notification state never waits for the service worker (Batch 3 fix)', () => {
  const NEVER = new Promise<never>(() => undefined);
  const saved = new Map<string, PropertyDescriptor | undefined>();
  const stubGlobal = (k: string, value: unknown) => {
    if (!saved.has(k)) saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, { value, configurable: true, writable: true, enumerable: true });
  };
  const fakeSub = { endpoint: 'https://push.example/already', toJSON: () => ({ endpoint: 'https://push.example/already' }), unsubscribe: async () => true };
  const browser = (registration: unknown) => {
    stubGlobal('window', globalThis);
    stubGlobal('PushManager', class {});
    stubGlobal('Notification', { permission: 'default', requestPermission: async () => 'default' });
    stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 14)', serviceWorker: { ready: NEVER, getRegistration: async () => registration } });
    __setPushPlatformForTests(null, KEY); // the real browser adapter
  };
  afterEach(() => {
    for (const [k, d] of saved) { if (d) Object.defineProperty(globalThis, k, d); else delete (globalThis as Record<string, unknown>)[k]; }
    saved.clear();
  });
  const within = <T,>(p: Promise<T>, ms = 1000) => Promise.race([p, new Promise<'timed out'>((r) => setTimeout(() => r('timed out'), ms))]);

  it('AUD-PUSH-12 first visit, worker still installing (no registration yet): the state is read at once as "off"', async () => {
    await signInAs('owner');
    browser(undefined);
    const env = await within(readPushEnv());
    expect(env).not.toBe('timed out');
    expect(notificationState(env as PushEnv)).toBe('off');
  });

  it('AUD-PUSH-12b registered but not yet active (ready still pending): an existing subscription is still read at once', async () => {
    await signInAs('owner');
    browser({ pushManager: { getSubscription: async () => fakeSub } });
    const env = await within(readPushEnv());
    expect(env).not.toBe('timed out');
    expect((env as PushEnv).subscribed).toBe(true);
  });
});
