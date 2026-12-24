import { expect, test } from '@playwright/test';

/**
 * FE-21.2 smoke (PRODUCTION build, http mode). No mock backend, no demo data, no demo tools.
 * Built with a placeholder API address on the reserved .invalid domain (never reachable), because a
 * production build without NEXT_PUBLIC_API_URL shows the "not connected" screen instead (merge with origin/main).
 */
test('production build: signed-out people land on the welcome screen; no demo shop, demo sign-in or demo tools', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/sale/'); // a protected screen
  await expect(page).toHaveURL(/\/welcome\/$/);
  await expect(page.getByTestId('login-identifier')).toBeVisible(); // the sign-in screen (AuthScreen)
  await expect(page.getByTestId('auth-tab-register')).toBeVisible();
  await expect(page.getByTestId('auth-tab-join')).toHaveCount(0); // D-073: no "join" tab
  await expect(page.getByText('Mama Ngozi Foods')).toHaveCount(0);
  await expect(page.getByText('Demo shop (mock backend only)')).toHaveCount(0);
  await expect(page.locator('[data-testid^="demo-signin-"]')).toHaveCount(0);
  await page.getByTestId('auth-tab-register').click();
  await expect(page).toHaveURL(/\/signup\/$/);
  await expect(page.getByTestId('register-business')).toBeVisible();
  await expect(page.getByTestId('register-code')).toHaveCount(0); // open sign-up: no code
  expect(errors).toEqual([]);
});
