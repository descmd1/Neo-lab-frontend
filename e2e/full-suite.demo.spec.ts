import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { sellOneWithEnoughStock, signInDemo, waitOfflineReady } from './helpers';

/**
 * FE-21.3 (Batch 6, DEF-008), demo build, mobile Chromium emulation. The flows of the plan's full suite that the
 * other specs don't already cover: offline sale with reload; two devices; delivery → FEFO sale → count variance;
 * spoilage with a required reason; a 50-item offline count; units bag → kg → cup; reports and CSV download.
 * (Onboarding, alerts, activity and catalogue are in account, alerts, activity and catalogue specs.)
 * Where a flow needs known stock it creates its own products, so it never depends on the date-dependent demo data.
 */

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A new product through the product form: one unit (stock and sale unit) with a price. */
async function addProduct(page: Page, name: string, unit: string, price: string, category = 'E2E') {
  await page.goto('/products/edit/');
  await page.getByTestId('product-name').fill(name);
  await page.getByPlaceholder('e.g. Grains & flour').fill(category);
  await page.getByLabel('Unit name').first().fill(unit);
  await page.getByLabel(`Selling price for 1 ${unit}`).fill(price);
  await page.getByTestId('save-product').click();
  await expect(page).toHaveURL(/\/products\/$/, { timeout: 15_000 });
}

async function deliver(page: Page, product: string, qty: string, opts: { unit?: string; expiry?: string } = {}) {
  await page.goto('/delivery/');
  await page.getByTestId('delivery-pick-product').click();
  await page.getByLabel('Search products').fill(product);
  await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${esc(product)}`) }).first().click();
  if (opts.unit) await page.getByRole('button', { name: opts.unit, exact: true }).click();
  await page.getByTestId('delivery-qty').fill(qty);
  if (opts.expiry) await page.locator('input[type="date"]').fill(opts.expiry);
  await page.getByTestId('save-delivery').click();
  await expect(page.getByTestId('delivery-saved')).toBeVisible({ timeout: 15_000 });
}

/** Opens the sale sheet for a product found by search. */
async function openSale(page: Page, product: string) {
  await page.goto('/sale/');
  await page.getByLabel('Search products').fill(product);
  await page.getByTestId('sale-grid').getByRole('button', { name: new RegExp(`^${esc(product)}`) }).click();
  await expect(page.getByRole('dialog', { name: product })).toBeVisible();
}

async function syncedNow(page: Page) {
  await page.goto('/sync/');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByTestId('sync-headline')).toContainText('All up to date', { timeout: 30_000 });
}

/** The "… left" line of a product's Sell tile. */
async function stockLine(page: Page, product: string): Promise<string> {
  await page.goto('/sale/');
  await page.getByLabel('Search products').fill(product);
  const tile = page.getByTestId('sale-grid').getByRole('button', { name: new RegExp(`^${esc(product)}`) });
  await expect(tile).toBeVisible({ timeout: 20_000 });
  return (await tile.innerText()).split('\n').map((l) => l.trim()).find((l) => / left$|^None left$/.test(l)) ?? '';
}

test('offline sale survives a reload, waits on the phone, then reaches the shop once back online', async ({ page, context }) => {
  await signInDemo(page, 'owner');
  await page.goto('/sale/');
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  await waitOfflineReady(page);
  await context.setOffline(true);
  const product = await sellOneWithEnoughStock(page);
  await page.reload(); // offline: the app and the sale both survive
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  await page.goto('/sync/');
  await expect(page.getByTestId('outbox-list')).toContainText('waiting');
  await expect(page.getByTestId('outbox-list')).toContainText(product);

  await context.setOffline(false);
  await expect(page.getByTestId('outbox-list')).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByTestId('sync-headline')).toContainText('All up to date');
  await page.goto('/activity/');
  const newest = page.getByTestId('activity-entry').first();
  await expect.poll(async () => {
    await page.getByTestId('activity-refresh').click();
    await expect(page.getByTestId('activity-list')).toBeVisible({ timeout: 20_000 });
    return `${await newest.getAttribute('data-kind')} of ${await newest.getByTestId('activity-product').innerText()}`;
  }, { timeout: 30_000, intervals: [1000, 2000] }).toBe(`sale of ${product}`);
});

test('two devices (two tabs, ?device=A and ?device=B, one shop): each sees the other\'s sale after a sync', async ({ page, context }) => {
  const a = page;
  await a.goto('/?device=A');
  await signInDemo(a, 'owner');
  await a.goto('/sale/');
  await expect(a.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  const product = await sellOneWithEnoughStock(a);
  await syncedNow(a);

  const b = await context.newPage();
  await b.goto('/?device=B');
  await syncedNow(b);
  const afterA = await stockLine(b, product);
  expect(await stockLine(a, product)).toBe(afterA); // B has A's sale

  await openSale(b, product);
  await b.getByTestId('sell-button').click();
  await expect(b.getByRole('dialog', { name: product })).toHaveCount(0); // recorded on B before leaving the screen
  await syncedNow(b);
  await syncedNow(a);
  const afterB = await stockLine(a, product);
  expect(afterB).not.toBe(afterA);
  expect(await stockLine(b, product)).toBe(afterB); // A has B's sale; both agree
});

test('delivery → FEFO sale → count variance: the earliest expiry is sold first, and a count shows and fixes the difference', async ({ page }) => {
  test.setTimeout(120_000);
  const name = `E2E Ogi ${Date.now() % 100000}`;
  await signInDemo(page, 'owner');
  await addProduct(page, name, 'piece', '100');
  await deliver(page, name, '10', { expiry: day(6) }); // arrives first, expires later
  await deliver(page, name, '10', { expiry: day(3) }); // arrives later, expires first
  await openSale(page, name);
  await page.getByLabel('Quantity').fill('4');
  await page.getByTestId('sell-button').click();
  await expect(page.getByRole('dialog', { name })).toHaveCount(0);

  await page.goto('/attention/');
  const items = page.getByTestId('expiring-list').locator('li', { hasText: name });
  await expect(items).toHaveCount(2, { timeout: 20_000 });
  const lefts = await items.locator('p', { hasText: / piece left$/ }).allInnerTexts();
  expect(lefts).toEqual(['6 piece left', '10 piece left']); // listed soonest first: the 3-day delivery lost the 4 sold

  await page.goto('/count/');
  await page.getByRole('button', { name: /Some items/ }).click();
  await page.getByRole('button', { name, exact: true }).click();
  await page.getByTestId('start-count').click();
  await page.getByTestId('count-list').locator('input').first().fill('9');
  await page.getByTestId('review-count').click();
  const row = page.getByTestId('variance-table').locator('tr', { hasText: name });
  await expect(row).toContainText('16'); // expected
  await expect(row).toContainText('9'); // counted
  await expect(row).toContainText(/[−-]7/); // difference
  await page.getByTestId('confirm-count').click();
  // The toast, not the "Count saved" screen, which can vanish at once (DEF-026, open, Low; as offline-navigation does).
  await expect(page.getByText('Count saved for 1 items. Stock updated.')).toBeVisible({ timeout: 15_000 });
  expect(await stockLine(page, name)).toMatch(/^9 piece left$/);
});

test('spoilage needs a reason (and "Other" needs a note) before it is recorded', async ({ page }) => {
  await signInDemo(page, 'owner');
  await page.goto('/spoilage/');
  await page.getByTestId('writeoff-pick-product').click();
  await page.getByLabel('Search products').fill('Rice (local)');
  await page.getByRole('dialog').getByRole('button', { name: /^Rice \(local\)/ }).click();
  await page.getByTestId('writeoff-qty').fill('1');
  await page.getByTestId('save-writeoff').click();
  await expect(page.getByText('Pick a reason.')).toBeVisible();
  await page.getByRole('button', { name: 'Other', exact: true }).click();
  await page.getByTestId('save-writeoff').click();
  await expect(page.getByText('Say what happened.')).toBeVisible();
  await page.getByRole('button', { name: 'Gone bad / rotten' }).click();
  await page.getByTestId('save-writeoff').click();
  await expect(page.getByText(/^Recorded: 1 .* thrown away\.$/)).toBeVisible({ timeout: 15_000 });
});

test('a 50-item count made entirely offline is saved on the phone and reaches the shop once back online', async ({ page, context }) => {
  // Its set-up creates 16 products through the product form; under 4 parallel workers that alone can take minutes
  // (stability run 5, 13 Dec 2026, timed out at 300 s while still adding products).
  test.setTimeout(600_000);
  await signInDemo(page, 'owner');
  await page.goto('/more/');
  const reloaded = page.waitForEvent('load');
  await page.getByTestId('demo-empty-shop').click(); // a shop of known products, nothing else (then the page reloads)
  await reloaded;
  await page.goto('/products/catalogue/');
  const items = page.getByTestId('catalogue-list').locator('button[aria-pressed]');
  await expect(items.first()).toBeVisible({ timeout: 20_000 });
  const fromList = await items.count(); // 34 from the proposed catalogue
  for (let i = 0; i < fromList; i++) await items.nth(i).click();
  await page.getByTestId('catalogue-next').click();
  await page.getByTestId('catalogue-add').click();
  await expect(page).toHaveURL(/\/products\/$/, { timeout: 20_000 });
  for (let i = fromList + 1; i <= 50; i++) await addProduct(page, `E2E item ${i}`, 'piece', '100');
  await expect(page.getByTestId('product-list').locator('li')).toHaveCount(50);
  await syncedNow(page);

  await page.goto('/count/');
  await waitOfflineReady(page);
  await context.setOffline(true);
  await page.getByRole('button', { name: /Everything/ }).click();
  await expect(page.getByTestId('start-count')).toHaveText(/Start counting 50 items/);
  await page.getByTestId('start-count').click();
  const progress = page.getByText(/^\d+ of 50 counted$/);
  for (let i = 0; i < 50; i++) {
    await page.getByTestId('count-list').locator('input').first().fill(String((i % 9) + 1));
    // A counted row leaves "To count" only once its line is saved and the screen re-renders (the same render that
    // moves this progress line). Until then "the first input" is still the row just counted, and a fill there counts
    // it again and skips a product (stability runs, 15 Dec 2026: 49 and 46 of 50).
    await expect(progress).toHaveText(`${i + 1} of 50 counted`);
  }
  await page.getByTestId('review-count').click();
  await expect(page.getByTestId('variance-table').locator('tbody tr')).toHaveCount(50);
  await page.getByTestId('confirm-count').click();
  await expect(page.getByText('Count saved for 50 items. Stock updated.')).toBeVisible({ timeout: 15_000 }); // DEF-026: not the screen
  await page.goto('/sync/');
  await expect(page.getByTestId('outbox-list')).toContainText('waiting'); // all on the phone, nothing sent yet

  await context.setOffline(false);
  await expect(page.getByTestId('outbox-list')).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId('sync-headline')).toContainText('All up to date');
  await page.goto('/activity/');
  await page.getByTestId('activity-filter-type').selectOption({ label: 'Stock counts' });
  await expect(page.getByTestId('activity-entry')).toHaveCount(25, { timeout: 20_000 });
  await page.getByTestId('activity-load-more').click();
  await expect(page.getByTestId('activity-entry')).toHaveCount(50, { timeout: 20_000 });
  await expect(page.getByTestId('activity-end')).toBeVisible();
});

test('units bag → kg → cup: set up once, then a bag delivered and cups sold convert correctly', async ({ page }) => {
  const name = `E2E Rice ${Date.now() % 100000}`;
  await signInDemo(page, 'owner');
  await page.goto('/products/edit/');
  await page.getByTestId('product-name').fill(name);
  await page.getByPlaceholder('e.g. Grains & flour').fill('E2E');
  await page.getByLabel('Unit name').first().fill('kg');
  await page.getByLabel('Selling price for 1 kg').fill('1700');
  await page.getByTestId('add-unit').click();
  await page.getByLabel('Unit name').nth(1).fill('bag');
  await page.getByLabel('How many in 1 bag').fill('50');
  await page.getByLabel('Selling price for 1 bag').fill('80000');
  await page.getByTestId('add-unit').click();
  await page.getByLabel('Unit name').nth(2).fill('cup');
  await page.getByLabel('How many in 1 cup').fill('1/4');
  await page.getByLabel('Selling price for 1 cup').fill('450');
  await expect(page.getByTestId('units-preview')).toContainText('1 bag = 50 kg = 200 cup');
  await page.getByTestId('save-product').click();
  await expect(page).toHaveURL(/\/products\/$/, { timeout: 15_000 });

  await deliver(page, name, '1', { unit: 'bag' });
  await openSale(page, name);
  const sheet = page.getByRole('dialog', { name });
  await sheet.getByRole('button', { name: /^cup/ }).click();
  await page.getByLabel('Quantity').fill('3');
  await expect(sheet).toContainText('(197 cup)'); // 50 kg − 3 × ¼ kg = 49.25 kg = 197 cups
  await page.getByTestId('sell-button').click();
  await expect(sheet).toHaveCount(0);
  await openSale(page, name); // opens on 1 kg: 49¼ kg on hand leaves 48¼
  await expect(page.getByRole('dialog', { name })).toContainText('Leaves 48¼ kg');
});

test('reports: the summary shows, and the summary and sales CSV files download with plain-words headers', async ({ page }) => {
  await signInDemo(page, 'owner');
  await page.goto('/reports/');
  await expect(page.getByTestId('report-stats')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('report-stats')).toContainText('Sales');

  const [summary] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Summary' }).click()]);
  expect(summary.suggestedFilename()).toMatch(/^summary-\d{4}-\d\d-\d\d-to-\d{4}-\d\d-\d\d\.csv$/);
  const text = readFileSync((await summary.path())!, 'utf8');
  expect(text).toContain('Cost of what you sold');
  expect(text).not.toMatch(/cost of goods/i);

  const [sales] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Every sale' }).click()]);
  expect(sales.suggestedFilename()).toMatch(/^sales-.*\.csv$/);
  expect(readFileSync((await sales.path())!, 'utf8').split('\n').filter(Boolean).length).toBeGreaterThan(1); // header + rows
});
