import { expect, test } from '@playwright/test';

/** FE-21.2 smoke (PRODUCTION build, http mode). No mock backend, no demo data, no demo tools. */
test('production build: signed-out people land on the welcome screen; no demo shop, demo sign-in or demo tools', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/sale/'); // a protected screen
  await expect(page).toHaveURL(/\/welcome\/$/);
  await expect(page.getByTestId('welcome-signup')).toBeVisible();
  await expect(page.getByTestId('welcome-login')).toBeVisible();
  await expect(page.getByTestId('welcome-join')).toBeVisible();
  await expect(page.getByText('Mama Ngozi Foods')).toHaveCount(0);
  await expect(page.getByText('Demo shop (mock backend only)')).toHaveCount(0);
  await expect(page.locator('[data-testid^="demo-signin-"]')).toHaveCount(0);
  await page.getByTestId('welcome-login').click();
  await expect(page.getByTestId('login-submit')).toBeVisible();
  expect(errors).toEqual([]);
});
