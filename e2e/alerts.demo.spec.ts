import { expect, test, type Page } from '@playwright/test';
import { signInDemo, waitOfflineReady } from './helpers';

/**
 * Batch 3 (demo build). Notification permission and subscription UI, and the alerts centre.
 * The browser's Notification and PushManager are replaced by a scripted STUB that records requests,
 * subscriptions and cancellations. Nothing here delivers or receives a real push: delivery needs the real
 * backend (BE-18) and a push service, and stays an external check.
 */
interface StubState {
  permission: NotificationPermission; answer: NotificationPermission | 'dismiss'; requests: number; subscribes: number; unsubscribes: number; endpoint: string | null; supported: boolean;
  /** delays (ms) for the next getSubscription() calls; a delayed call returns what the phone had when it STARTED */
  delays: number[];
  /** how many delayed calls have finished */
  slowLanded: number;
}

async function installPushStub(page: Page, init: Partial<StubState> = {}) {
  await page.addInitScript((initial) => {
    const K = '__pushStub';
    if (!sessionStorage.getItem(K)) sessionStorage.setItem(K, JSON.stringify({ permission: 'default', answer: 'granted', requests: 0, subscribes: 0, unsubscribes: 0, endpoint: null, supported: true, delays: [], slowLanded: 0, ...initial }));
    const load = () => JSON.parse(sessionStorage.getItem(K)!);
    const save = (s: unknown) => sessionStorage.setItem(K, JSON.stringify(s));
    if (!load().supported) { delete (window as unknown as Record<string, unknown>).PushManager; return; }
    class FakeNotification {
      static get permission() { return load().permission; }
      static async requestPermission() {
        const s = load(); s.requests += 1; s.permission = s.answer === 'dismiss' ? 'default' : s.answer; save(s); return s.permission;
      }
    }
    Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true, writable: true });
    const sub = (endpoint: string) => ({
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: 'stub-p256dh', auth: 'stub-auth' } }),
      unsubscribe: async () => { const s = load(); s.unsubscribes += 1; s.endpoint = null; save(s); return true; },
    });
    const pm = {
      getSubscription: async () => {
        const s = load(); const endpoint = s.endpoint; const delay = s.delays.shift(); save(s);
        if (delay) { await new Promise((r) => setTimeout(r, delay)); const t = load(); t.slowLanded += 1; save(t); }
        return endpoint ? sub(endpoint) : null;
      },
      subscribe: async () => { await new Promise((r) => setTimeout(r, 150)); const s = load(); s.subscribes += 1; s.endpoint = `https://push.example/e2e/${Date.now()}`; save(s); return sub(s.endpoint); },
    };
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', { get: () => pm, configurable: true });
  }, init);
}

const stub = (page: Page): Promise<StubState> => page.evaluate(() => JSON.parse(sessionStorage.getItem('__pushStub')!));
const setStub = (page: Page, change: Partial<StubState>) => page.evaluate((c) => {
  sessionStorage.setItem('__pushStub', JSON.stringify({ ...JSON.parse(sessionStorage.getItem('__pushStub')!), ...c }));
}, change);

/** Push subscriptions the mock server has registered (its IndexedDB). */
async function serverSubs(page: Page): Promise<Array<{ userId: string; kinds: string[] }>> {
  return page.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('afroinv-mock-auth');
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('pushSubs')) { resolve([]); db.close(); return; }
      const all = db.transaction('pushSubs', 'readonly').objectStore('pushSubs').getAll();
      all.onsuccess = () => { resolve(all.result); db.close(); };
    };
    req.onerror = () => resolve([]);
  }));
}

const settings = (page: Page) => page.getByTestId('notification-settings');

test.describe('notification permission and subscription (FE-15.2)', () => {
  test('explains first and never asks the browser on page load', async ({ page }) => {
    await installPushStub(page);
    await signInDemo(page);
    await page.goto('/alerts/');
    await expect(settings(page)).toHaveAttribute('data-state', 'off');
    await expect(page.getByTestId('notification-explainer')).toContainText('runs low');
    await page.reload();
    await expect(settings(page)).toHaveAttribute('data-state', 'off');
    expect((await stub(page)).requests).toBe(0);
  });

  test('granted: one tap asks, subscribes once (even when tapped repeatedly) and registers with the shop', async ({ page }) => {
    await installPushStub(page);
    await signInDemo(page);
    await page.goto('/alerts/');
    await waitOfflineReady(page); // the app's service worker is installed (needed to subscribe)
    await page.getByTestId('notifications-on').dblclick();
    await expect(settings(page)).toHaveAttribute('data-state', 'on');
    const s = await stub(page);
    expect([s.requests, s.subscribes]).toEqual([1, 1]);
    expect(await serverSubs(page)).toHaveLength(1);
  });

  test('dismissed: a clear note, nothing subscribed; denied: "blocked" with how to undo it', async ({ page }) => {
    await installPushStub(page, { answer: 'dismiss' });
    await signInDemo(page);
    await page.goto('/alerts/');
    await waitOfflineReady(page); // the app's service worker is installed (needed to subscribe)
    await page.getByTestId('notifications-on').click();
    await expect(page.getByTestId('notification-note')).toContainText('closed the question');
    expect((await stub(page)).subscribes).toBe(0);
    await page.evaluate(() => { const s = JSON.parse(sessionStorage.getItem('__pushStub')!); s.answer = 'denied'; sessionStorage.setItem('__pushStub', JSON.stringify(s)); });
    await page.getByTestId('notifications-on').click();
    await expect(settings(page)).toHaveAttribute('data-state', 'blocked');
    await expect(settings(page)).toContainText('browser settings');
    expect((await stub(page)).subscribes).toBe(0);
  });

  // Batch 3 review follow-up: regression test for a fix made during Batch 3.
  test('a slow state read that started before turning on cannot land afterwards and show "off" again', async ({ page }) => {
    await installPushStub(page, { answer: 'dismiss' });
    await signInDemo(page);
    await page.goto('/alerts/');
    await waitOfflineReady(page); // the app's service worker is installed (needed to subscribe)
    await expect(settings(page)).toHaveAttribute('data-state', 'off');
    // The card re-reads the state after each tap. Make the next read slow: it sees the phone as it is NOW (not subscribed).
    await setStub(page, { delays: [15_000] });
    await page.getByTestId('notifications-on').click(); // dismissed: nothing changes, and the slow read starts
    await expect(page.getByTestId('notification-note')).toContainText('closed the question');
    await setStub(page, { answer: 'granted' });
    await page.getByTestId('notifications-on').click();
    await expect(settings(page)).toHaveAttribute('data-state', 'on');
    expect((await stub(page)).slowLanded).toBe(0); // the stale read is still in flight, so the race really happens
    await expect.poll(async () => (await stub(page)).slowLanded, { timeout: 30_000 }).toBe(1);
    await page.waitForTimeout(500); // give React a moment to apply it, if it were going to
    await expect(settings(page)).toHaveAttribute('data-state', 'on'); // the stale "off" was ignored
    expect((await stub(page)).subscribes).toBe(1);
  });

  test('unsupported browser: says so, and the alerts list still works', async ({ page }) => {
    await installPushStub(page, { supported: false });
    await signInDemo(page);
    await page.goto('/alerts/');
    await expect(settings(page)).toHaveAttribute('data-state', 'unsupported');
    await expect(page.getByTestId('alerts-source')).toBeVisible();
  });

  test('preferences and turning off: the shop record is updated, then removed; the browser subscription is cancelled', async ({ page }) => {
    await installPushStub(page);
    await signInDemo(page);
    await page.goto('/alerts/');
    await waitOfflineReady(page); // the app's service worker is installed (needed to subscribe)
    await page.getByTestId('notifications-on').click();
    await expect(settings(page)).toHaveAttribute('data-state', 'on');
    await page.getByTestId('notify-kind-low_stock').click();
    await expect.poll(async () => (await serverSubs(page))[0]?.kinds).toEqual(['near_expiry']);
    await page.getByTestId('notifications-off').click();
    await expect(settings(page)).toHaveAttribute('data-state', 'off');
    expect((await stub(page)).unsubscribes).toBe(1);
    expect(await serverSubs(page)).toEqual([]);
  });
});

// Batch 3 review follow-up: the service worker is BLOCKED for the whole browser context (Playwright option),
// so it never installs and navigator.serviceWorker.ready never settles, as on a first visit before installation.
test.describe('service worker not installed yet', () => {
  test.use({ serviceWorkers: 'block' });
  test('the notification card shows its state at once (reading it does not wait for the service worker)', async ({ page }) => {
    await installPushStub(page);
    await signInDemo(page);
    await page.goto('/alerts/');
    await expect(settings(page)).toHaveAttribute('data-state', 'off');
    await expect(page.getByTestId('notification-explainer')).toBeVisible();
    expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()))).toBe(false); // really no worker
  });
});

test.describe('alerts centre (FE-15.1)', () => {
  test('online "current"; offline "saved on this phone"; back online "current" again', async ({ page, context }) => {
    await installPushStub(page);
    await signInDemo(page);
    await page.goto('/sale/');
    await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
    await page.goto('/alerts/');
    await expect(page.getByTestId('alerts-source')).toHaveAttribute('data-source', 'current', { timeout: 20_000 });
    const onlineCount = await page.locator('[data-testid="alerts-low"] li, [data-testid="alerts-expiring"] li').count();
    expect(onlineCount).toBeGreaterThan(0);
    await context.setOffline(true);
    await page.getByTestId('alerts-refresh').click();
    await expect(page.getByTestId('alerts-source')).toHaveAttribute('data-source', 'saved');
    await expect(page.getByTestId('alerts-source')).toContainText("you're offline");
    expect(await page.locator('[data-testid="alerts-low"] li, [data-testid="alerts-expiring"] li').count()).toBe(onlineCount);
    await context.setOffline(false);
    await expect(page.getByTestId('alerts-source')).toHaveAttribute('data-source', 'current', { timeout: 20_000 });
  });

  test('the bell shows new alerts until the alerts centre is opened', async ({ page }) => {
    await installPushStub(page);
    await signInDemo(page);
    await page.goto('/sale/');
    await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('alerts-bell-count')).toBeVisible();
    await page.getByTestId('alerts-bell').click();
    await expect(page.getByTestId('alerts-source')).toBeVisible();
    await expect(page.getByTestId('alerts-bell-count')).toHaveCount(0);
  });
});

test.describe('identity and shop isolation', () => {
  test('signing out turns off the owner\'s notifications; the attendant starts with them off and sees their own unread alerts', async ({ page }) => {
    await installPushStub(page);
    await signInDemo(page, 'owner');
    await page.goto('/alerts/');
    await waitOfflineReady(page); // the app's service worker is installed (needed to subscribe)
    await page.getByTestId('notifications-on').click();
    await expect(settings(page)).toHaveAttribute('data-state', 'on');
    await page.goto('/more/');
    await page.getByTestId('signout-open').click();
    await page.getByTestId('signout-confirm').click();
    await expect(page).toHaveURL(/\/welcome\/$/);
    expect((await stub(page)).unsubscribes).toBe(1);
    expect(await serverSubs(page)).toEqual([]);

    await signInDemo(page, 'attendant');
    await page.goto('/sale/');
    await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('alerts-bell-count')).toBeVisible(); // owner's "read" marks did not carry over
    await page.goto('/alerts/');
    await expect(settings(page)).toHaveAttribute('data-state', 'off');
    await expect(page.locator('main')).not.toContainText(/cost|profit|₦/i);
  });

  test('a newly created shop sees no alerts from the demo shop', async ({ page }) => {
    await installPushStub(page);
    await page.goto('/signup/');
    await page.getByTestId('signup-name').fill('Kofi');
    await page.getByTestId('signup-phone').fill(`+4477008${String(Date.now()).slice(-6)}`);
    await page.getByTestId('signup-password').fill('kofi-password');
    await page.getByTestId('signup-confirm').fill('kofi-password');
    await page.getByTestId('signup-next').click();
    await page.getByTestId('signup-shop').fill('Kofi Provisions');
    await page.getByTestId('signup-next').click();
    await page.getByTestId('currency-GHS').click();
    await page.getByTestId('signup-next').click();
    await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible({ timeout: 20_000 });
    await page.goto('/alerts/');
    await expect(page.getByText('Nothing needs attention')).toBeVisible();
    await expect(page.getByTestId('alerts-bell-count')).toHaveCount(0);
  });
});
