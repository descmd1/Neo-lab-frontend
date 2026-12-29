import { expect, test, type Page } from '@playwright/test';
import { signInDemo } from './helpers';

/**
 * FE-10.3 (Batch 6, DEF-005), demo build: an attendant's audit of EVERY route of the app. On each screen: no cost or
 * profit wording, no cost amounts (any cost is always labelled with one of those words), and no delete or adjust
 * controls. Selling prices are not cost and may show. The sign-in screens (welcome, login, sign-up, join) are not
 * part of the signed-in app and are not visited.
 */
const ROUTES = ['/', '/sale/', '/count/', '/delivery/', '/spoilage/', '/attention/', '/alerts/', '/products/', '/products/catalogue/',
  '/products/edit/', '/units/', '/reports/', '/activity/', '/sync/', '/expired/', '/staff/', '/todo/', '/more/'];

/** Words that only appear next to cost, value-at-cost or profit figures. */
const COST_WORDS = /\b(cost|costs|profit|margin|stock value|value at cost|what (?:it|the goods) cost|paid)\b/i;
/** Controls an attendant must never have. */
const FORBIDDEN_CONTROLS = /\b(delete|adjust|fix stock|found \/ fix a mistake|take from stock|add to stock|confirm (?:the )?count|record delivery|save delivery|staff & invites|invite)\b/i;

async function settled(page: Page) {
  // A screen header, or a full-screen empty state (e.g. Staff for attendants: "Owners and managers only").
  await expect(page.locator('main').locator('h1, .border-dashed').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.animate-pulse')).toHaveCount(0, { timeout: 20_000 }); // loading placeholders gone
}

test('attendant: every route shows no cost or profit and no delete or adjust controls', async ({ page }) => {
  test.setTimeout(180_000);
  await signInDemo(page, 'attendant');
  // A real product id from this phone's data, so the product editor is also visited for an existing product.
  await page.goto('/sale/');
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  const productId = await page.evaluate(() => new Promise<string>((resolve, reject) => {
    const req = indexedDB.open(`afroinv-device-${localStorage.getItem('afroinv.deviceId')}`);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const get = req.result.transaction('products').objectStore('products').getAll();
      get.onsuccess = () => { req.result.close(); resolve((get.result as Array<{ id: string }>)[0].id); };
    };
  }));

  const findings: string[] = [];
  for (const route of [...ROUTES, `/products/edit/?id=${productId}`]) {
    await page.goto(route);
    await settled(page);
    const main = page.locator('main');
    const text = await main.innerText();
    const words = text.split('\n').filter((l) => COST_WORDS.test(l));
    if (words.length) findings.push(`${route}: cost/profit wording ${JSON.stringify(words)}`);
    const controls = await main.locator('button, a, [role="tab"]').evaluateAll((els) =>
      els.filter((e) => !(e as HTMLButtonElement).disabled).map((e) => (e.getAttribute('aria-label') || e.textContent || '').trim()).filter(Boolean));
    const bad = controls.filter((c) => FORBIDDEN_CONTROLS.test(c));
    if (bad.length) findings.push(`${route}: controls ${JSON.stringify(bad)}`);
    for (const id of ['delete-product', 'mode-adjust', 'confirm-count', 'save-delivery', 'delete-confirm']) {
      if (await page.getByTestId(id).count()) findings.push(`${route}: ${id}`);
    }
  }
  expect(findings).toEqual([]);
});

test('the audit catches cost wording and forbidden controls (negative control, as the owner)', async ({ page }) => {
  await signInDemo(page, 'owner');
  await page.goto('/reports/');
  await settled(page);
  await expect(page.getByTestId('report-stats')).toBeVisible({ timeout: 20_000 });
  expect(COST_WORDS.test(await page.locator('main').innerText())).toBe(true); // the owner's reports show profit and cost
  await page.goto('/spoilage/');
  await settled(page);
  await expect(page.getByTestId('mode-adjust')).toBeVisible(); // and has the adjust control
});
