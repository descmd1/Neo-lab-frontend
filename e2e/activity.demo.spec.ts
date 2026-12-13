import { expect, test, type Page } from '@playwright/test';
import { signInDemo, waitOfflineReady } from './helpers';

/**
 * FE-18.1 (Batch 4, DEF-007), demo build. The Activity screen over the demo backend's GET /activity (pending on
 * the real backend): opened from More; newest first; "Load more"; filters for product, person and type; who, what,
 * product, quantity and when; money only for people with cost.view; loading, empty, error and offline states.
 */

const list = (page: Page) => page.getByTestId('activity-list');
const rows = (page: Page) => page.getByTestId('activity-entry');

async function openActivity(page: Page) {
  await page.goto('/more/');
  await page.getByTestId('more-activity').click();
  await expect(page).toHaveURL(/\/activity\/?$/);
  await expect(list(page)).toBeVisible({ timeout: 20_000 });
}

async function ids(page: Page): Promise<string[]> {
  return rows(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-id')!));
}
async function times(page: Page): Promise<string[]> {
  return page.getByTestId('activity-time').evaluateAll((els) => els.map((e) => e.getAttribute('datetime')!));
}
const sortedNewestFirst = (t: string[]) => t.every((x, i) => i === 0 || t[i - 1] >= x);

/**
 * Sells the default quantity of a product that has enough stock for it, chosen explicitly rather than "the first
 * tile" (the demo stock of any one product depends on the date). A tile qualifies when it isn't "None left" and
 * its sale sheet says the sale "Leaves" stock (the sheet warns instead when a sale would go below zero).
 * Returns the product's name.
 */
async function sellOneWithEnoughStock(page: Page): Promise<string> {
  const tiles = page.getByTestId('sale-grid').locator('li > button');
  const n = await tiles.count();
  for (let i = 0; i < n; i++) {
    const tile = tiles.nth(i);
    const [name, , stock] = (await tile.innerText()).split('\n').map((l) => l.trim());
    if (!stock || stock === 'None left' || !stock.endsWith(' left')) continue;
    await tile.click();
    const sheet = page.getByRole('dialog', { name });
    await expect(sheet).toBeVisible();
    if (await sheet.getByText(/^Leaves /).isVisible()) {
      await page.getByTestId('sell-button').click();
      await expect(sheet).toHaveCount(0);
      return name;
    }
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  }
  throw new Error('No product on the Sell screen has enough stock for a sale');
}

/** Picks an option of a filter by its visible text and waits for the first page of the new filter. */
async function pick(page: Page, filter: 'product' | 'person' | 'type', label: string) {
  await page.getByTestId(`activity-filter-${filter}`).selectOption({ label });
  await expect(page.getByTestId('activity-loading')).toHaveCount(0, { timeout: 20_000 });
}

test('owner: opened from More; newest first; who, what, product, quantity, when and the value; Load more adds older entries once', async ({ page }) => {
  await signInDemo(page, 'owner');
  await openActivity(page);

  const first = rows(page).first();
  await expect(first.getByTestId('activity-actor')).not.toBeEmpty();
  await expect(first.getByTestId('activity-summary')).not.toBeEmpty();
  await expect(first.getByTestId('activity-time')).toHaveAttribute('datetime', /\d{4}-\d\d-\d\dT/);
  // A sale shows product, quantity with unit, and (cost.view) its total.
  const sale = rows(page).and(page.locator('[data-kind="sale"]')).first();
  await expect(sale.getByTestId('activity-product')).not.toBeEmpty();
  await expect(sale.getByTestId('activity-qty')).toHaveText(/\d.*\S/);
  await expect(sale.getByTestId('activity-value')).toContainText('Sale total');
  // Not only the reader's own entries: the shop's other people are named as themselves.
  const actors = new Set(await page.getByTestId('activity-actor').allInnerTexts());
  expect(actors.size).toBeGreaterThan(1);

  expect(sortedNewestFirst(await times(page))).toBe(true);
  const before = await ids(page);
  expect(before).toHaveLength(25);
  await page.getByTestId('activity-load-more').click();
  await expect(rows(page)).toHaveCount(50, { timeout: 20_000 });
  const after = await ids(page);
  expect(after.slice(0, 25)).toEqual(before);
  expect(new Set(after).size).toBe(after.length);
  expect(sortedNewestFirst(await times(page))).toBe(true);
});

test('filters: type, person and product narrow the list, work with Load more, and reset paging; no match shows the empty state', async ({ page }) => {
  await signInDemo(page, 'owner');
  await openActivity(page);

  await pick(page, 'type', 'Sales');
  await expect(rows(page).first()).toBeVisible();
  expect(new Set(await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-kind'))))).toEqual(new Set(['sale']));
  // Page 2 of the filtered list holds only sales too, with no repeats.
  if (await page.getByTestId('activity-load-more').isVisible()) {
    const n = await rows(page).count();
    await page.getByTestId('activity-load-more').click();
    await expect.poll(() => rows(page).count(), { timeout: 20_000 }).toBeGreaterThan(n);
    expect(new Set(await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-kind'))))).toEqual(new Set(['sale']));
    const all = await ids(page);
    expect(new Set(all).size).toBe(all.length);
  }

  // Changing a filter starts again from the first page.
  await pick(page, 'person', 'Amaka');
  expect(await rows(page).count()).toBeLessThanOrEqual(25);
  expect(new Set(await page.getByTestId('activity-actor').allInnerTexts())).toEqual(new Set(['Amaka']));
  expect(new Set(await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-kind'))))).toEqual(new Set(['sale']));

  const product = (await rows(page).first().getByTestId('activity-product').innerText()).trim();
  await pick(page, 'product', product);
  expect(new Set(await page.getByTestId('activity-product').allInnerTexts())).toEqual(new Set([product]));

  // A combination with nothing in it.
  await pick(page, 'type', 'Products deleted');
  await expect(page.getByTestId('activity-empty')).toContainText('Nothing matches these filters');
  await page.getByTestId('activity-clear-filters').click();
  await expect(rows(page)).toHaveCount(25, { timeout: 20_000 });
  await expect(page.getByTestId('activity-filter-type')).toHaveValue('');
});

test('attendant: sees the whole shop\'s activity (other people too), her own sale under her name, and no money anywhere', async ({ page }) => {
  await signInDemo(page, 'attendant');
  // Her own sale, sent to the shop.
  await page.goto('/sale/');
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('sync-pill')).toContainText('Synced', { timeout: 20_000 });
  const product = await sellOneWithEnoughStock(page);

  await openActivity(page);
  // The sale reaches the shop with the next sync; refresh until it is the newest entry.
  const newest = rows(page).first();
  await expect.poll(async () => {
    await page.getByTestId('activity-refresh').click();
    await expect(list(page)).toBeVisible({ timeout: 20_000 });
    return `${await newest.getAttribute('data-kind')} of ${await newest.getByTestId('activity-product').innerText()} by ${await newest.getByTestId('activity-actor').innerText()}`;
  }, { timeout: 45_000, intervals: [1000, 2000] }).toBe(`sale of ${product} by Amaka`);
  await expect(newest.getByTestId('activity-qty')).toBeVisible();
  expect(new Set(await page.getByTestId('activity-actor').allInnerTexts()).size).toBeGreaterThan(1);

  await page.getByTestId('activity-load-more').click();
  await expect(rows(page)).toHaveCount(50, { timeout: 20_000 });
  await expect(page.getByTestId('activity-value')).toHaveCount(0);
  await expect(list(page)).not.toContainText(/Sale total|Delivery cost|Value at cost|₦/);
});

test('offline: the screen says activity needs internet, then loads by itself when the phone is back online', async ({ page, context }) => {
  await signInDemo(page, 'owner');
  await page.goto('/more/');
  await waitOfflineReady(page);
  await context.setOffline(true);
  await page.getByTestId('more-activity').click();
  const err = page.getByTestId('activity-error');
  await expect(err).toHaveAttribute('data-reason', 'offline', { timeout: 20_000 });
  await expect(err).toContainText("You're offline");
  await expect(page.getByTestId('activity-error-retry')).toBeDisabled();
  await expect(page.getByTestId('activity-filter-type')).toBeDisabled();
  await context.setOffline(false);
  await expect(list(page)).toBeVisible({ timeout: 20_000 });
  await expect(rows(page).first()).toBeVisible();
});

test('the shop cannot be reached: an error with Try again; entries load once the shop answers', async ({ page }) => {
  await signInDemo(page, 'owner');
  await page.evaluate(() => sessionStorage.setItem('afroinv.networkSim', JSON.stringify({ offline: false, latencyMs: 0, failRate: 1 })));
  await page.goto('/activity/');
  const err = page.getByTestId('activity-error');
  await expect(err).toHaveAttribute('data-reason', 'network', { timeout: 20_000 });
  await expect(err).toContainText("The shop couldn't be reached");
  await expect(page.getByTestId('activity-error-retry')).toBeEnabled();
  await page.getByTestId('activity-error-retry').click(); // still failing: stays an error, nothing invented
  await expect(err).toBeVisible();
  await expect(rows(page)).toHaveCount(0);

  // Turn the simulated failures off (demo tools on More), come back: the list loads.
  await page.getByRole('link', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Flaky (50% fail)' }).click();
  await page.getByTestId('more-activity').click();
  await expect(list(page)).toBeVisible({ timeout: 20_000 });
});
