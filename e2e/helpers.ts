import { expect, type Page } from '@playwright/test';

/**
 * Wait until the service worker is ACTIVATED, controls this page, and EVERY file in this build's
 * precache list is stored. (Going offline earlier tests an interrupted install, not offline use.)
 */
export async function waitOfflineReady(page: Page) {
  // Polled from the test side so the async check is really awaited. (page.waitForFunction treats the
  // Promise returned by an async predicate as "truthy" and returns at once, which made earlier runs go
  // offline while the worker was still installing on the very first visit.)
  await expect.poll(() => page.evaluate(async () => {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!navigator.serviceWorker?.controller || reg?.active?.state !== 'activated') {
      // Say exactly which part is missing, so an intermittent failure can be diagnosed from the log alone.
      return `not active yet (registration ${reg ? 'yes' : 'no'}; installing ${reg?.installing?.state ?? '-'}; waiting ${reg?.waiting?.state ?? '-'}; active ${reg?.active?.state ?? '-'}; page controlled ${navigator.serviceWorker?.controller ? 'yes' : 'no'})`;
    }
    const sw = await (await fetch('/sw.js')).text();
    const pre: string[] = JSON.parse(sw.match(/const PRECACHE = (\[[^\]]*\]);/)![1]);
    const name = (await caches.keys()).find((k) => k.startsWith('afroinv-'));
    if (!name) return 'no cache';
    const have = new Set((await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname));
    const missing = pre.filter((p) => !have.has(p));
    return missing.length ? `missing ${missing.length}` : 'ready';
  }), { timeout: 30_000, intervals: [250, 500, 1000] }).toBe('ready');
}

export const DEMO_PHONES = { owner: '+2348000000001', manager: '+2348000000002', attendant: '+2348000000003' } as const;
export const DEMO_PASSWORD = 'demo1234';

/**
 * Batch 2: demo builds no longer sign anyone in automatically. Sign in as a demo person from /welcome
 * (the mock checks the password like a real server), then wait for Home.
 */
export async function signInDemo(page: Page, role: 'owner' | 'manager' | 'attendant' = 'owner') {
  await page.goto('/welcome/');
  await page.getByTestId(`demo-signin-${role}`).click();
  await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible({ timeout: 20_000 });
}

/**
 * Sells the default quantity of a product that has enough stock for it, chosen explicitly rather than "the first
 * tile" (the demo stock of any one product depends on the date). A tile qualifies when it isn't "None left" and
 * its sale sheet says the sale "Leaves" stock (the sheet warns instead when a sale would go below zero).
 * Returns the product's name.
 */
export async function sellOneWithEnoughStock(page: Page): Promise<string> {
  const tiles = page.getByTestId('sale-grid').locator('li > button');
  // Count only once the grid has drawn its products: right after a page (re)load the sync pill can already say
  // "Synced" (saved state) while the grid is still empty (gate attempt 2, run 12, 25 Dec 2026: `sync:73`).
  await expect(tiles.first()).toBeVisible({ timeout: 20_000 });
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

/**
 * Backend D-073: on /staff/, the signed-in owner (or admin) adds a person directly. Returns what the
 * person signs in with and the temporary password shown on the "added" card.
 */
export async function addPerson(page: Page, name: string, role: 'staff' | 'admin' = 'staff'): Promise<{ login: string; password: string }> {
  await page.goto('/staff/');
  await expect(page.getByTestId('add-person')).toBeVisible({ timeout: 15_000 });
  if (role === 'admin') await page.getByTestId('add-role-admin').click();
  await page.getByTestId('add-name').fill(name);
  await page.getByTestId('add-contact').fill(`+4477008${String(Date.now()).slice(-5)}${Math.floor(Math.random() * 10)}`);
  await page.getByTestId('add-person').click();
  await expect(page.getByTestId('added-card')).toBeVisible({ timeout: 15_000 });
  const login = (await page.getByTestId('added-login').innerText()).trim();
  const password = (await page.getByTestId('added-password').innerText()).trim();
  await page.getByTestId('added-done').click();
  return { login, password };
}

/** First sign-in of someone added directly: the temporary password, then the "choose your password" screen. */
export async function firstSignIn(page: Page, login: string, temporary: string, chosen: string) {
  await page.goto('/login/');
  await page.getByTestId('login-identifier').fill(login);
  await page.getByTestId('login-password').fill(temporary);
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('first-password')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('first-current').fill(temporary);
  await page.getByTestId('first-new').fill(chosen);
  await page.getByTestId('first-repeat').fill(chosen);
  await page.getByTestId('first-submit').click();
  await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible({ timeout: 20_000 });
}

// ---------- shop flows, for tests that make their own products ----------

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A new product through the product form: one unit (stock and sale unit) with a price. */
export async function addProduct(page: Page, name: string, unit: string, price: string, category = 'E2E') {
  await page.goto('/products/edit/');
  await page.getByTestId('product-name').fill(name);
  await page.getByPlaceholder('e.g. Grains & flour').fill(category);
  await page.getByLabel('Unit name').first().fill(unit);
  await page.getByLabel(`Selling price for 1 ${unit}`).fill(price);
  await page.getByTestId('save-product').click();
  await expect(page).toHaveURL(/\/products\/$/, { timeout: 15_000 });
}

export async function deliver(page: Page, product: string, qty: string, opts: { unit?: string; expiry?: string } = {}) {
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
export async function openSale(page: Page, product: string) {
  await page.goto('/sale/');
  await page.getByLabel('Search products').fill(product);
  await page.getByTestId('sale-grid').getByRole('button', { name: new RegExp(`^${esc(product)}`) }).click();
  await expect(page.getByRole('dialog', { name: product })).toBeVisible();
}

export async function syncedNow(page: Page) {
  await page.goto('/sync/');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByTestId('sync-headline')).toContainText('All up to date', { timeout: 30_000 });
}

/** The "… left" line of a product's Sell tile. */
export async function stockLine(page: Page, product: string): Promise<string> {
  await page.goto('/sale/');
  await page.getByLabel('Search products').fill(product);
  const tile = page.getByTestId('sale-grid').getByRole('button', { name: new RegExp(`^${esc(product)}`) });
  await expect(tile).toBeVisible({ timeout: 20_000 });
  return (await tile.innerText()).split('\n').map((l) => l.trim()).find((l) => / left$|^None left$/.test(l)) ?? '';
}
