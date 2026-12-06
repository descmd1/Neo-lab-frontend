import { expect, test } from '@playwright/test';

/** FE-21.2 smoke (PRODUCTION build, http mode). No mock backend, no demo data, no demo tools. */
test('production build loads without the mock: no demo shop, no demo tools, not signed in', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByText('Mama Ngozi Foods')).toHaveCount(0);
  await page.goto('/more/');
  await expect(page.getByText('Demo tools (mock backend only)')).toHaveCount(0);
  expect(errors).toEqual([]);
});
