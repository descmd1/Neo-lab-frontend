import { expect, test } from '@playwright/test';
import { sellOneWithEnoughStock, signInDemo } from './helpers';

// Batch 2: sign in first (demo builds no longer sign in automatically).
test.beforeEach(async ({ page }) => { await signInDemo(page); });

/** FE-21.2 smoke (demo build, mock backend). Mock sync is NOT server sync. */
test('app loads, a sale made offline waits on the phone, then syncs when back online', async ({ page, context }) => {
  await page.goto('/sale/');
  await expect(page.getByText('Mama Ngozi Foods').filter({ visible: true }).first()).toBeVisible();
  const grid = page.getByTestId('sale-grid');
  await expect(grid).toBeVisible({ timeout: 20_000 }); // first pull from the mock server has landed

  await context.setOffline(true);
  const pill = page.getByTestId('sync-pill');
  await expect(pill).toContainText('Offline');
  await sellOneWithEnoughStock(page); // a product with enough stock, not "the first tile" (its demo stock depends on the date)
  await expect(pill).toContainText('Offline · 1 saved on phone');

  await context.setOffline(false);
  await expect(pill).toContainText('Synced', { timeout: 20_000 });
  await expect(pill).not.toContainText('saved on phone');
});

test('More shows the account state and the demo tools (demo build only)', async ({ page }) => {
  await page.goto('/more/');
  await expect(page.getByTestId('account-card')).toContainText('Ngozi');
  await expect(page.getByText('Demo tools (mock backend only)')).toBeVisible();
});

test('expired sign-in: data stays usable, banner explains, the same person signs back in', async ({ page }) => {
  // Get shop data onto this phone first (a fresh browser profile starts empty).
  await page.goto('/sale/');
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  await page.goto('/more/');
  await page.getByTestId('demo-expire-session').click();
  await expect(page.getByTestId('session-expired')).toBeVisible();
  await expect(page.getByTestId('account-card')).toContainText('Sign-in expired');
  await expect(page.getByTestId('sync-pill')).toContainText('Sign in');
  // cached data still usable while expired
  await page.goto('/sale/');
  await expect(page.getByTestId('sale-grid')).toBeVisible();
  await page.getByTestId('reauth-open').click();
  await page.getByLabel('Password').fill('demo1234'); // Batch 2: the mock checks the password
  await page.getByTestId('reauth-submit').click();
  await expect(page.getByTestId('session-expired')).toHaveCount(0);
});
