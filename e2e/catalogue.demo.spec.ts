import { expect, test } from '@playwright/test';
import { signInDemo } from './helpers';

/**
 * Batch 5 (FE-07, DEF-011), demo build: "empty shop → pick 30 → set prices → 30 products in one bulk mutation".
 * The proposed catalogue (docs/PROPOSED_CATALOGUE.md, 34 items, pending product-owner approval) is served by the
 * demo backend; POST /products/bulk is pending on the real backend.
 */
test('empty shop → pick 30 from the catalogue → set prices → 30 products, sent as one change', async ({ page }) => {
  await signInDemo(page, 'owner');
  await page.goto('/more/');
  // The button empties the shop, then reloads the page: wait for that reload before going anywhere else.
  const reloaded = page.waitForEvent('load');
  await page.getByTestId('demo-empty-shop').click();
  await reloaded;
  await page.goto('/products/catalogue/');
  const items = page.getByTestId('catalogue-list').locator('button[aria-pressed]');
  await expect(items.first()).toBeVisible({ timeout: 20_000 });
  expect(await items.count()).toBeGreaterThanOrEqual(30);
  await expect(page.getByTestId('catalogue-list')).not.toContainText('Already added'); // nothing in the shop yet

  for (let i = 0; i < 30; i++) await items.nth(i).click();
  await page.getByTestId('catalogue-next').click();
  const prices = page.getByTestId('catalogue-prices').locator('input');
  await expect(prices).toHaveCount(30);
  for (let i = 0; i < 30; i++) await prices.nth(i).fill(String(500 + i * 10));
  await page.getByTestId('catalogue-add').click();
  await expect(page).toHaveURL(/\/products\/$/, { timeout: 20_000 });
  await expect(page.getByTestId('product-list').locator('li')).toHaveCount(30);

  // One change, not thirty: the shop's activity has a single "Added 30 products" entry and no single-product adds.
  await page.goto('/activity/');
  await page.getByTestId('activity-filter-type').selectOption({ label: 'Products added from the list' });
  const rows = page.getByTestId('activity-entry');
  await expect.poll(async () => {
    await page.getByTestId('activity-refresh').click();
    await expect(page.getByTestId('activity-loading')).toHaveCount(0, { timeout: 20_000 });
    return rows.count();
  }, { timeout: 30_000, intervals: [1000, 2000] }).toBe(1);
  await expect(rows.first().getByTestId('activity-summary')).toHaveText('Added 30 products from the list');
  await expect(rows.first().getByTestId('activity-actor')).toHaveText('Ngozi');
  await page.getByTestId('activity-filter-type').selectOption({ label: 'Products added' });
  await expect(page.getByTestId('activity-empty')).toBeVisible({ timeout: 20_000 });
});
