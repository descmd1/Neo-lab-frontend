import { expect, test, type Page } from '@playwright/test';
import { sellOneWithEnoughStock, signInDemo, waitOfflineReady } from './helpers';

// Batch 2: sign in first (demo builds no longer sign in automatically).
test.beforeEach(async ({ page }) => { await signInDemo(page); });

/**
 * DEF-024 / DEF-025 remediation (separate change after Batch 1): offline navigation and service-worker caching.
 * Demo build. Every screen is reached by IN-APP links while offline, both after being opened online and
 * without ever being opened. Plus direct navigation, reload, unknown pages and cache contents.
 */

const nav = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name, exact: true });
const goHome = async (page: Page) => { await nav(page, 'Home').click(); await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible(); };

interface RouteCase { path: string; heading: string; open: (page: Page) => Promise<void> }
const ROUTES: RouteCase[] = [
  { path: '/sale/', heading: 'Sell', open: (p) => nav(p, 'Sell').click() },
  { path: '/count/', heading: 'Count stock', open: (p) => nav(p, 'Count').click() },
  { path: '/reports/', heading: 'Reports', open: (p) => nav(p, 'Reports').click() },
  { path: '/more/', heading: 'More', open: (p) => nav(p, 'More').click() },
  { path: '/delivery/', heading: 'Record a delivery', open: (p) => p.getByRole('link', { name: 'Record delivery' }).click() },
  { path: '/spoilage/', heading: 'Spoiled / damaged', open: (p) => p.getByRole('main').getByRole('link', { name: /^Throw away/ }).click() },
  { path: '/products/', heading: 'Products', open: async (p) => { await nav(p, 'More').click(); await p.getByRole('main').getByRole('link', { name: 'Products', exact: true }).click(); } },
  { path: '/attention/', heading: 'Needs attention', open: (p) => p.getByRole('link', { name: /See all/ }).first().click() },
  { path: '/sync/', heading: 'Sync', open: async (p) => { await nav(p, 'More').click(); await p.getByRole('link', { name: 'Sync status', exact: true }).click(); } },
  { path: '/units/', heading: 'Units & prices', open: async (p) => { await nav(p, 'More').click(); await p.getByRole('link', { name: 'Units & prices' }).click(); } },
  { path: '/products/edit/', heading: 'Add a product', open: async (p) => { await nav(p, 'More').click(); await p.getByRole('main').getByRole('link', { name: 'Products', exact: true }).click(); await p.getByTestId('add-product').click(); } },
  { path: '/products/catalogue/', heading: 'Common items', open: async (p) => { await nav(p, 'More').click(); await p.getByRole('main').getByRole('link', { name: 'Products', exact: true }).click(); await p.getByRole('link', { name: 'Add more from common items' }).click(); } },
];

async function expectScreen(page: Page, r: RouteCase) {
  await expect(page.getByRole('heading', { name: r.heading, level: 1, exact: true })).toBeVisible({ timeout: 8_000 });
  expect(new URL(page.url()).pathname).toBe(r.path);
}

test.describe('offline in-app navigation (DEF-024)', () => {
  test('every screen opens by in-app link offline, even if it was NEVER opened online', async ({ page, context }) => {
    await page.goto('/');
    await expect(page.getByText('Mama Ngozi Foods').filter({ visible: true }).first()).toBeVisible();
    await waitOfflineReady(page);
    await context.setOffline(true);
    for (const r of ROUTES) {
      await goHome(page);
      await r.open(page);
      await expectScreen(page, r);
    }
  });

  test('every screen opens by in-app link offline after being opened online first', async ({ page, context }) => {
    await page.goto('/');
    await waitOfflineReady(page);
    for (const r of ROUTES) {
      await page.goto(r.path);
      await expect(page.getByRole('heading', { name: r.heading, level: 1, exact: true })).toBeVisible({ timeout: 15_000 });
    }
    // Rapid full reloads keep interrupting the first data sync, so let it finish before going offline.
    await page.goto('/sale/');
    await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
    await page.goto('/');
    await context.setOffline(true);
    for (const r of ROUTES) {
      await goHome(page);
      await r.open(page);
      await expectScreen(page, r);
    }
  });

  test('typing an address (direct navigation) works offline for every screen', async ({ page, context }) => {
    await page.goto('/');
    await waitOfflineReady(page);
    await context.setOffline(true);
    for (const r of ROUTES) {
      await page.goto(r.path);
      await expectScreen(page, r);
    }
  });

  test('refreshing a screen while offline keeps it, including a product opened by id', async ({ page, context }) => {
    await page.goto('/products/');
    await waitOfflineReady(page);
    await expect(page.getByTestId('product-list')).toBeVisible({ timeout: 20_000 });
    const first = page.getByTestId('product-list').getByRole('button').first(); // rows are buttons since the desktop redesign
    const name = (await first.locator('p.font-semibold').innerText()).trim(); // the product's name, not the photo's initial
    await first.click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    const editUrl = page.url();
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    expect(page.url()).toBe(editUrl);
    for (const r of ROUTES.filter((x) => ['/products/', '/delivery/', '/sync/', '/count/'].includes(x.path))) {
      await page.goto(r.path);
      await page.reload();
      await expectScreen(page, r);
    }
  });

  test('a genuinely unknown page offline shows the offline page (not a silent Home), with a way back', async ({ page, context }) => {
    await page.goto('/');
    await waitOfflineReady(page);
    await context.setOffline(true);
    await page.goto('/no-such-screen/');
    await expect(page.getByTestId('offline-fallback')).toBeVisible();
    await expect(page.getByText("This page isn't saved on this phone")).toBeVisible();
    await expect(page.getByRole('link', { name: 'Record a sale' })).toHaveCount(0);
    await page.getByRole('link', { name: 'Go to the app' }).click();
    await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible();
  });

  test('an unknown page online still gets the normal "not found" page, not the offline page', async ({ page }) => {
    await page.goto('/');
    await waitOfflineReady(page);
    const res = await page.goto('/no-such-screen/');
    expect(res?.status()).toBe(404);
    await expect(page.getByTestId('offline-fallback')).toHaveCount(0);
  });
});

test.describe('interrupted first install heals itself', () => {
  test('files missing from the precache (connection dropped during install) are re-added on the next online page load', async ({ page, context }) => {
    await page.goto('/');
    await waitOfflineReady(page);
    const removed = await page.evaluate(async () => {
      const name = (await caches.keys()).find((k) => k.startsWith('afroinv-'))!;
      const cache = await caches.open(name);
      const gone = ['/attention/', '/attention/index.txt', '/units/index.txt', '/offline.html'];
      for (const p of gone) await cache.delete(p);
      return gone;
    });
    await page.goto('/sale/'); // an online page load triggers the top-up
    await waitOfflineReady(page); // every precache file present again
    await context.setOffline(true);
    await page.goto('/');
    await page.getByRole('link', { name: /See all/ }).first().click();
    await expect(page.getByRole('heading', { name: 'Needs attention', level: 1 })).toBeVisible();
    expect(removed).toHaveLength(4);
  });
});

test.describe('service-worker cache holds only the app shell (DEF-025)', () => {
  test('after real use, every cached entry is a build file; same-origin and authenticated requests are never stored', async ({ page }) => {
    await page.goto('/sale/');
    await waitOfflineReady(page);
    await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
    await sellOneWithEnoughStock(page); // a product with enough stock, not "the first tile" (its demo stock depends on the date)
    await expect(page.getByTestId('sync-pill')).toContainText('Synced', { timeout: 20_000 });
    const result = await page.evaluate(async () => {
      // Same-origin GETs the old worker would have stored: a non-shell file, an authenticated request, API-looking paths.
      await fetch('/404.html?probe=1').catch(() => null);
      await fetch('/404.html?probe=2', { headers: { Authorization: 'Bearer secret-token' } }).catch(() => null);
      await fetch('/sync/pull?cursor=1', { headers: { Authorization: 'Bearer secret-token' } }).catch(() => null);
      await fetch('/reports/summary?from=2026-12-01&to=2026-12-06').catch(() => null);
      const sw = await (await fetch('/sw.js')).text();
      const precache = new Set<string>(JSON.parse(sw.match(/const PRECACHE = (\[[^\]]*\]);/)![1]));
      const name = (await caches.keys()).find((k) => k.startsWith('afroinv-'))!;
      const cached = (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname);
      return {
        cached: cached.length,
        outsideShell: cached.filter((p) => !precache.has(p) && !p.startsWith('/_next/static/')),
        payloadsPrecached: [...precache].filter((p) => p.endsWith('/index.txt')).length,
      };
    });
    expect(result.outsideShell).toEqual([]);
    expect(result.cached).toBeGreaterThan(40);
    expect(result.payloadsPrecached).toBeGreaterThanOrEqual(13);
  });
});

test.describe('offline sales, counts and sync still work (regression)', () => {
  test('a stock count started by in-app link while offline is saved on the phone and syncs later', async ({ page, context }) => {
    await page.goto('/sale/');
    await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 }); // shop data pulled after sign-in
    await page.goto('/');
    await waitOfflineReady(page);
    await context.setOffline(true);
    await nav(page, 'Count').click();
    await page.getByTestId('start-count').click();
    await page.getByTestId('count-list').locator('input').first().fill('3');
    await page.getByTestId('review-count').click();
    await page.getByTestId('confirm-count').click();
    // The count is saved on the phone: toast + "Earlier counts" entry. (Not the "Count saved" screen: it can
    // vanish at once because the active-count view unmounts on submit. Pre-existing FE-13 issue, DEF-026.)
    await expect(page.getByText('Count saved for 1 items. Stock updated.')).toBeVisible();
    await expect(page.getByText(/just now · 1 counted/)).toBeVisible();
    await expect(page.getByTestId('sync-pill')).toContainText('Offline · 1 saved on phone');
    await context.setOffline(false);
    await expect(page.getByTestId('sync-pill')).toContainText('Synced', { timeout: 20_000 });
  });
});
