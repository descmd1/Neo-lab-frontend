import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { addProduct, deliver, openSale, signInDemo, stockLine, syncedNow } from './helpers';

/**
 * DEF-017 as revised, demo build: a new product the shop refuses keeps everything recorded for it until the person
 * decides, on the Sync screen. Two phones (two tabs) share one demo shop, so the refusal is
 * a real one: both added the same product while B was offline.
 */

/** Set the demo network for this tab. It is read on load, so the page is loaded again. */
async function setOffline(page: Page, offline: boolean) {
  await page.evaluate((o) => sessionStorage.setItem('afroinv.networkSim', JSON.stringify({ offline: o, latencyMs: 0, failRate: 0 })), offline);
  await page.goto('/sync/');
  if (offline) await expect(page.getByTestId('sync-headline')).toContainText('No internet');
}

/** Makes this tab a phone of its own, before the app starts (a ?device= link can be left before the app has read it). */
async function asPhone(page: Page, phone: string) {
  await page.addInitScript((d) => sessionStorage.setItem('afroinv.deviceOverride', d), phone);
}

async function sell(page: Page, product: string, qty: string) {
  await openSale(page, product);
  await page.getByLabel('Quantity').fill(qty);
  await page.getByTestId('sell-button').click();
  await expect(page.getByRole('dialog', { name: product })).toHaveCount(0);
}

/** Phone A adds a product and 5 pieces of it. Offline, phone B adds the same one, 10 pieces, and sells 2. B reconnects. */
async function clash(a: Page, context: BrowserContext) {
  const name = `E2E Zobo ${Date.now() % 1000000}`;
  await asPhone(a, 'A');
  await signInDemo(a, 'owner');
  const b = await context.newPage();
  await asPhone(b, 'B');
  await syncedNow(b);
  await expect(b.getByText('Device B')).toBeVisible();
  await setOffline(b, true);

  await addProduct(a, name, 'piece', '100');
  await deliver(a, name, '5');
  await syncedNow(a);

  await addProduct(b, name, 'piece', '100');
  await deliver(b, name, '10');
  await sell(b, name, '2');
  await setOffline(b, false);
  const card = b.getByTestId('refused-change');
  await expect(card).toHaveCount(1, { timeout: 30_000 });
  await expect(card).toContainText(`Not accepted · ${name}`);
  await expect(card.getByTestId('refused-waiting')).toContainText('2 changes for this product will be sent once this is sorted');
  return { name, b, card };
}

test.beforeEach(() => { test.setTimeout(120_000); });

test('a refused product stays on the phone, marked, and a new name sends it with its delivery and sale', async ({ page: a, context }) => {
  const { name, b, card } = await clash(a, context);
  await b.goto('/products/');
  await expect(b.getByTestId('product-list').locator('li', { hasText: name }).filter({ hasText: 'Not accepted' })).toHaveCount(1);
  await b.goto('/sync/');
  await card.getByTestId('refused-rename').click();
  await b.getByTestId('product-name').fill(`${name} big`);
  await b.getByTestId('save-product').click();
  await expect(b).toHaveURL(/\/products\/$/);

  await syncedNow(b);
  await expect(card).toHaveCount(0);
  await syncedNow(a);
  expect(await stockLine(a, `${name} big`)).toBe('8 piece left'); // 10 delivered, 2 sold: nothing lost, nothing twice
});

test('"Use the one you have" shows both products first, then records the delivery and sale for the shop\'s one', async ({ page: a, context }) => {
  const { name, b, card } = await clash(a, context);
  await card.getByTestId('refused-use-existing').click();
  const sheet = b.getByTestId('refused-use-existing-confirm');
  await expect(sheet).toContainText('Added on this phone');
  await expect(sheet).toContainText('Already in the shop');
  await expect(sheet).toContainText(`Delivery · 10 × ${name}`);
  await expect(sheet).toContainText(`Sale · 2 × ${name}`);
  await b.getByTestId('refused-use-existing-confirm-cancel').click();
  await expect(card).toHaveCount(1); // looking changes nothing

  await card.getByTestId('refused-use-existing').click();
  await b.getByTestId('refused-use-existing-confirm-ok').click();
  await expect(card).toHaveCount(0, { timeout: 15_000 });
  await syncedNow(b);
  await b.goto('/products/');
  await expect(b.getByTestId('product-list').locator('li', { hasText: name })).toHaveCount(1); // one product, not two
  await syncedNow(a);
  expect(await stockLine(a, name)).toBe('13 piece left'); // 5 already there + 10 delivered − 2 sold
});

test('"Throw away" lists everything that will be lost, and only removes it once confirmed', async ({ page: a, context }) => {
  const { name, b, card } = await clash(a, context);
  await card.getByTestId('refused-discard').click();
  const sheet = b.getByTestId('refused-discard-confirm');
  for (const lost of [`New product · ${name}`, `Delivery · 10 × ${name}`, `Sale · 2 × ${name}`]) await expect(sheet).toContainText(lost);
  await b.getByTestId('refused-discard-confirm-cancel').click();
  await expect(card.getByTestId('refused-waiting')).toContainText('2 changes');

  await card.getByTestId('refused-discard').click();
  await b.getByTestId('refused-discard-confirm-ok').click();
  await expect(card).toHaveCount(0, { timeout: 15_000 });
  await syncedNow(b);
  await syncedNow(a);
  expect(await stockLine(a, name)).toBe('5 piece left'); // the shop's own product is untouched
});
