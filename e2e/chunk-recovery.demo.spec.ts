import { expect, test, type Page } from '@playwright/test';

/**
 * Batch 6 stability: start-up recovery when the browser fails to deliver one of the app's scripts
 * (src/lib/recovery/chunk-recovery.ts; evidence in docs/remediation-evidence/batch-6/browser-stability.md).
 *
 * A failed script is simulated by aborting its request. Playwright can only intercept requests that the service worker
 * does not answer, so this spec alone blocks service workers; every other spec (and the stability gate) keeps them on.
 */
test.use({ serviceWorkers: 'block' });

const KEY = 'afroinv.chunkRecovery';
const MAIN_APP = /\/_next\/static\/chunks\/main-app-[0-9a-f]+\.js$/;

/**
 * Counts page loads (document requests of the main frame; a reload is one more) and requests for the main-app script.
 * Not `load` events: a reload during start-up happens before the first page has fired `load`.
 */
function countLoads(page: Page) {
  const loads = { n: 0, mainApp: 0 };
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads.n++;
    if (MAIN_APP.test(r.url())) loads.mainApp++;
  });
  return loads;
}
const guard = (page: Page) => page.evaluate((k) => sessionStorage.getItem(k), KEY);

test('a script that fails to load at start-up: one automatic reload, then the screen works and the guard is cleared', async ({ page }) => {
  let first = true;
  await page.route(MAIN_APP, (route) => { if (first) { first = false; return route.abort('failed'); } return route.continue(); });
  const loads = countLoads(page);
  await page.goto('/welcome/');
  await expect(page.getByTestId('demo-signin-owner')).toBeVisible({ timeout: 20_000 }); // the sign-in screen works
  expect(loads, 'one automatic reload; main-app requested again after it').toEqual({ n: 2, mainApp: 2 });
  await expect(page.getByTestId('load-failed')).toHaveCount(0);
  await expect.poll(() => guard(page), { timeout: 10_000 }).toBeNull(); // start-up completed: guard cleared
});

test('the same failure again after the reload: no further reload; the message offers "Try again", which recovers', async ({ page }) => {
  let failing = true;
  await page.route(MAIN_APP, (route) => (failing ? route.abort('failed') : route.continue()));
  const loads = countLoads(page);
  await page.goto('/welcome/');
  const failed = page.getByTestId('load-failed');
  await expect(failed).toBeVisible({ timeout: 20_000 });
  await expect(failed).toHaveAttribute('role', 'alert');
  await expect(failed).toContainText('The app did not finish loading');
  expect(loads.n, 'one automatic reload only; the second failure showed the message instead').toBe(2);
  expect(await guard(page)).not.toBeNull(); // the guard survived the reload

  failing = false; // the connection is fine again
  await page.getByTestId('load-failed-retry').click();
  await expect(page.getByTestId('demo-signin-owner')).toBeVisible({ timeout: 20_000 });
  await expect(failed).toHaveCount(0);
  expect(loads.n, 'the manual retry is one more page load').toBe(3);
  await expect.poll(() => guard(page), { timeout: 10_000 }).toBeNull();
});

test('an unrelated JavaScript error or a missing image does not reload the page or show the message', async ({ page }) => {
  const loads = countLoads(page);
  await page.goto('/welcome/');
  await expect(page.getByTestId('demo-signin-owner')).toBeVisible({ timeout: 20_000 });
  const thrown = page.waitForEvent('pageerror');
  await page.evaluate(() => {
    const img = document.createElement('img');
    img.src = '/icons/does-not-exist.png';
    document.body.appendChild(img);
    setTimeout(() => { throw new Error('unrelated failure'); });
  });
  expect((await thrown).message).toBe('unrelated failure');
  await expect(page.getByTestId('load-failed')).toHaveCount(0);
  await expect(page.getByTestId('demo-signin-owner')).toBeVisible();
  expect(loads.n, 'no reload').toBe(1);
  expect(await guard(page)).toBeNull();
});
