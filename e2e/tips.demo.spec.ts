import { expect, test } from '@playwright/test';
import { signInDemo } from './helpers';

/** FE-19.2 (Batch 5, DEF-014), demo build: a first-run tip is shown once, then dismissed, per person on this phone. */
test('first-run tip: shown until dismissed, stays dismissed after a reload, and still shows for the next person on the phone', async ({ page }) => {
  await signInDemo(page, 'owner');
  await page.goto('/sale/');
  const tip = page.getByTestId('tip-sell');
  await expect(tip).toBeVisible({ timeout: 20_000 });
  await expect(tip).toContainText('Selling takes two taps');
  await page.getByTestId('tip-sell-dismiss').click();
  await expect(tip).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  await expect(tip).toHaveCount(0); // dismissed for good

  // The other tips are separate.
  await page.goto('/count/');
  await expect(page.getByTestId('tip-count')).toBeVisible({ timeout: 20_000 });

  // Another person on the same phone sees the Sell tip once for themselves.
  await page.goto('/more/');
  await page.getByTestId('signout-open').click();
  await page.getByTestId('signout-confirm').click();
  await expect(page).toHaveURL(/\/welcome\/$/);
  await signInDemo(page, 'attendant');
  await page.goto('/sale/');
  await expect(page.getByTestId('tip-sell')).toBeVisible({ timeout: 20_000 });
});
