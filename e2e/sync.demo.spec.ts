import { expect, test, type Page } from '@playwright/test';
import { sellOneWithEnoughStock, signInDemo, waitOfflineReady } from './helpers';

// Batch 2: sign in first (demo builds no longer sign in automatically).
test.beforeEach(async ({ page }) => { await signInDemo(page); });

/**
 * Batch 1 E2E (demo build, mock backend). Mock sync is NOT server sync.
 * FE-04.2 (DEF-003), FE-17.1 (per-item states, clock warning).
 */

/** Set the demo network for this tab (stored per tab, read on load). */
async function setDemoNetwork(page: Page, sim: { offline?: boolean; latencyMs?: number; failRate?: number; serverClockOffsetMs?: number; refuseWrites?: boolean }) {
  await page.evaluate((s) => sessionStorage.setItem('afroinv.networkSim', JSON.stringify({ offline: false, latencyMs: 0, failRate: 0, ...s })), sim);
}

async function firstTileStock(page: Page): Promise<string> {
  const tile = page.getByTestId('sale-grid').locator('button').first();
  return (await tile.innerText()).split('\n').find((l) => /left|None left/.test(l)) ?? '';
}

test('undo while the sale is being sent: the phone says the cancellation will be sent, and stock ends where it started', async ({ page }) => {
  await page.goto('/sale/');
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  const pill = page.getByTestId('sync-pill');
  await expect(pill).toContainText('Synced', { timeout: 20_000 });
  const before = await firstTileStock(page);

  await setDemoNetwork(page, { latencyMs: 3000 }); // every request takes 3 s
  await page.reload();
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  await expect(pill).toContainText('Synced', { timeout: 30_000 });

  await page.getByTestId('sale-grid').locator('button').first().click();
  await page.getByTestId('sell-button').click();
  await expect(pill).toContainText('Sending', { timeout: 10_000 }); // the sale is on its way to the server
  await page.getByRole('button', { name: 'Undo', exact: true }).click(); // the toast's Undo
  // Never "removed" while it may already be on the server: the phone queues a cancellation instead.
  await expect(page.getByText('The cancellation will be sent with your next sync.')).toBeVisible();

  await expect(pill).toContainText('Synced', { timeout: 45_000 });
  await expect(pill).not.toContainText('waiting');
  expect(await firstTileStock(page)).toBe(before);
});

test('a sale made offline shows as "waiting" on the Sync screen, then disappears once sent and confirmed', async ({ page, context }) => {
  await page.goto('/sale/');
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  await waitOfflineReady(page); // the next page load happens offline
  await context.setOffline(true);
  await sellOneWithEnoughStock(page); // a product with enough stock, not "the first tile" (its demo stock depends on the date)
  await page.goto('/sync/');
  await expect(page.getByTestId('outbox-list')).toContainText('waiting');
  await context.setOffline(false);
  await expect(page.getByTestId('outbox-list')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId('sync-headline')).toContainText('All up to date');
});

test('a wrong phone clock is detected and explained, and the warning clears when the clock agrees again', async ({ page }) => {
  await page.goto('/more/');
  await expect(page.getByText('Demo tools (mock backend only)')).toBeVisible();
  await page.getByTestId('demo-clock-skew').click(); // mock server now reports a time 2 h behind this phone
  const warning = page.getByTestId('clock-skew-warning').first();
  await expect(warning).toBeVisible({ timeout: 20_000 });
  await expect(warning).toContainText("This phone's clock is 2 h ahead of the correct time");
  await page.goto('/sync/');
  await expect(page.getByTestId('clock-skew-warning')).toHaveCount(2); // app-wide banner + Sync screen detail
  await page.goto('/more/');
  await page.getByTestId('demo-clock-skew').click();
  await expect(page.getByTestId('clock-skew-warning')).toHaveCount(0, { timeout: 20_000 });
});

test('Sync screen shows each change moving from "sending" to "sent" before it clears', async ({ page }) => {
  await page.goto('/sale/');
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('sync-pill')).toContainText('Synced', { timeout: 20_000 });
  await setDemoNetwork(page, { latencyMs: 3000 });
  await page.reload();
  await expect(page.getByTestId('sync-pill')).toContainText('Synced', { timeout: 30_000 });
  await sellOneWithEnoughStock(page); // a product with enough stock, not "the first tile" (its demo stock depends on the date)
  await page.goto('/sync/');
  const list = page.getByTestId('outbox-list');
  await expect(list).toContainText('sending', { timeout: 15_000 }); // request in flight (3 s)
  await expect(list).toContainText('sent', { timeout: 15_000 }); // server confirmed; waiting for the next pull
  await expect(list).toHaveCount(0, { timeout: 20_000 }); // pull done: nothing left on the phone
});

test('a change the server refuses is shown as "failed" under "Needs checking"', async ({ page }) => {
  // Batch 2 holds a person's changes when someone else signs in, so the old stand-in (switching role)
  // no longer produces a refusal. The demo server's "refuse writes" test switch does instead.
  await page.goto('/products/');
  await expect(page.getByTestId('product-list')).toBeVisible({ timeout: 20_000 });
  await setDemoNetwork(page, { refuseWrites: true });
  await page.reload();
  await expect(page.getByTestId('product-list')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('product-list').getByRole('button').first().click(); // rows are buttons since the desktop redesign
  await expect(page.getByTestId('save-product')).toBeVisible();
  await page.getByRole('button', { name: /Show on the Sell screen favourites/ }).click();
  await page.getByTestId('save-product').click();
  await expect(page).toHaveURL(/\/products\/$/); // the save finished (the app goes back to Products) before we leave
  await page.goto('/sync/');
  await expect(page.getByText('Not accepted').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('failed', { exact: true }).first()).toBeVisible(); // the item's state badge
});

// DEF-024 (found in Batch 1): fixed in the separate offline-navigation change. This test is now a normal
// regression test; the full route matrix is in e2e/offline-navigation.demo.spec.ts.
test('[DEF-024] offline, tapping into a screen not opened before still opens it', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByText('Mama Ngozi Foods').filter({ visible: true }).first()).toBeVisible();
  await waitOfflineReady(page); // the app finished installing for offline use
  await context.setOffline(true);
  await page.getByRole('navigation').getByRole('link', { name: 'More', exact: true }).click(); // Home has no Products link since the desktop redesign
  await page.getByRole('main').getByRole('link', { name: 'Products', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Products', level: 1 })).toBeVisible({ timeout: 8_000 });
  expect(new URL(page.url()).pathname).toBe('/products/');
});

