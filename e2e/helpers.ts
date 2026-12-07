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
