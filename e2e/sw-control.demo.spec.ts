import { expect, test, type Page } from '@playwright/test';
import { DEMO_PHONES, DEMO_PASSWORD, waitOfflineReady } from './helpers';

/**
 * DEF-027 regression (demo build): a page whose load spans the service worker's FIRST activation used to stay
 * uncontrolled for its whole life (missed by clients.claim()), so that tab could not work offline. The page
 * now asks the active worker to claim it: once, bounded, and never by reloading.
 * The readiness helper (waitOfflineReady) is unchanged: it still fails if the page is not controlled.
 */
type Status = { outcome: string; attempts: number };
const controlState = (page: Page) => page.evaluate(async () => {
  const reg = await navigator.serviceWorker.getRegistration();
  const status = (window as unknown as { __afroinvSwControl?: () => Status }).__afroinvSwControl?.() ?? null;
  return { active: reg?.active?.state ?? null, controlled: !!navigator.serviceWorker.controller, status };
});

/** Counts full page loads (a reload would show up here). */
function countLoads(page: Page) {
  const loads = { n: 0 };
  page.on('load', () => { loads.n += 1; });
  return loads;
}

test('a page load that spans the first activation becomes controlled without a reload, and that tab then works offline', async ({ page, context }) => {
  const loads = countLoads(page);
  const registered = context.waitForEvent('serviceworker');
  await page.goto('/welcome/'); // first visit: the worker starts installing
  // The app registers its worker once the page has started; leaving before that would leave nothing to install.
  const worker = await registered;
  // Hold the next page's document so its load starts during install and finishes after activation (the race).
  // It is released once the worker is activated (its activate step, clients.claim() included, has finished), not
  // after a fixed time: under load, installing took longer than the 6 s this used to wait, the page then existed
  // before activation, claim() caught it and the race never happened (stability runs, 25 Dec 2026).
  let delayed = 0;
  await page.route((u) => u.pathname === '/', async (route) => {
    delayed += 1;
    await expect.poll(
      () => worker.evaluate(() => (self as unknown as { registration: ServiceWorkerRegistration }).registration.active?.state ?? null),
      { timeout: 30_000 },
    ).toBe('activated');
    await route.continue();
  });
  await page.goto('/');
  expect(delayed).toBe(1); // the load really went to the network: no active worker when it started
  await page.unroute((u) => u.pathname === '/');
  const loadsAfterRace = loads.n;
  await page.evaluate(() => { (window as unknown as { __sameDocument: boolean }).__sameDocument = true; });

  await expect.poll(async () => (await controlState(page)).controlled, { timeout: 20_000 }).toBe(true);
  const s = await controlState(page);
  expect(s.active).toBe('activated');
  expect(s.status).toEqual({ outcome: 'claimed', attempts: 1 }); // recovered by one claim request
  expect(loads.n).toBe(loadsAfterRace); // no reload
  expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)).toBe(true);

  // Same tab: sign in (in-app), wait until the offline cache is complete, then go offline.
  await page.getByTestId('login-identifier').fill(DEMO_PHONES.owner);
  await page.getByTestId('login-password').fill(DEMO_PASSWORD);
  await page.getByTestId('auth-submit').click();
  await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible({ timeout: 20_000 });
  await waitOfflineReady(page);
  const asset = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).find((p) => p.startsWith('/_next/static/') && p.endsWith('.js')));
  expect(asset).toBeTruthy();
  await context.setOffline(true);

  // Cached assets are served in this tab while offline.
  expect(await page.evaluate(async (p) => (await fetch(p!)).status, asset)).toBe(200);
  // In-app navigation to screens never opened in this tab works offline.
  const nav = (name: string) => page.getByRole('navigation').getByRole('link', { name, exact: true });
  await nav('Count').click();
  await expect(page.getByRole('heading', { name: 'Count stock', level: 1 })).toBeVisible({ timeout: 8_000 });
  await nav('More').click();
  await page.getByRole('main').getByRole('link', { name: 'Products', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Products', level: 1 })).toBeVisible({ timeout: 8_000 });
  expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)).toBe(true); // still the same tab, never reloaded
});

test('first installation without the race: the worker claims the page itself, and no claim request is sent', async ({ page }) => {
  await page.goto('/welcome/');
  await expect.poll(async () => (await controlState(page)).controlled, { timeout: 30_000 }).toBe(true);
  await expect.poll(async () => (await controlState(page)).status?.outcome, { timeout: 15_000 }).toBe('already-controlled');
  expect((await controlState(page)).status?.attempts).toBe(0);
});

test('later visits and already-controlled tabs are controlled at once and send no claim request', async ({ page, context }) => {
  await page.goto('/welcome/');
  await expect.poll(async () => (await controlState(page)).controlled, { timeout: 30_000 }).toBe(true);
  await page.reload(); // a later visit
  expect((await controlState(page)).controlled).toBe(true);
  await expect.poll(async () => (await controlState(page)).status?.outcome, { timeout: 15_000 }).toBe('already-controlled');
  expect((await controlState(page)).status?.attempts).toBe(0);
  const second = await context.newPage(); // another tab
  await second.goto('/login/');
  expect((await controlState(second)).controlled).toBe(true);
  await expect.poll(async () => (await controlState(second)).status?.outcome, { timeout: 15_000 }).toBe('already-controlled');
  expect((await controlState(second)).status?.attempts).toBe(0);
});
