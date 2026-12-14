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
