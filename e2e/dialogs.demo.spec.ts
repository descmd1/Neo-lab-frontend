import { expect, test, type Page } from '@playwright/test';
import { signInDemo } from './helpers';

/**
 * FE-06.2 / FE-13.2 (Batch 5, DEF-020), demo build: destructive actions ask with the app's own dialog
 * (ConfirmSheet); no native browser dialog (alert, confirm, prompt) is ever opened. Any native dialog fails the test.
 */
function failOnNativeDialog(page: Page): string[] {
  const opened: string[] = [];
  page.on('dialog', async (d) => { opened.push(`${d.type()}: ${d.message()}`); await d.dismiss(); });
  return opened;
}

test('deleting a product asks in the app (cancel keeps it, confirm deletes it); no native dialog', async ({ page }) => {
  const opened = failOnNativeDialog(page);
  await signInDemo(page, 'owner');
  await page.goto('/products/');
  const list = page.getByTestId('product-list');
  await expect(list).toBeVisible({ timeout: 20_000 });
  const row = list.getByRole('button').first();
  const name = (await row.locator('p.font-semibold').innerText()).trim();
  await row.click();
  await page.getByTestId('delete-product').click();
  await expect(page.getByRole('dialog', { name: `Delete ${name}?` })).toBeVisible();
  await expect(page.getByTestId('delete-confirm')).toContainText('Past sales stay in your reports.');
  await page.getByTestId('delete-confirm-cancel').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/\/products\/edit\//); // still here, nothing deleted

  await page.getByTestId('delete-product').click();
  await page.getByTestId('delete-confirm-ok').click();
  await expect(page).toHaveURL(/\/products\/$/, { timeout: 15_000 });
  await expect(list.locator('p.font-semibold', { hasText: name })).toHaveCount(0);
  expect(opened).toEqual([]);
});

test('stopping a count asks in the app (keep counting, then stop); no native dialog', async ({ page }) => {
  const opened = failOnNativeDialog(page);
  await signInDemo(page, 'owner');
  await page.goto('/count/');
  await expect(page.getByTestId('start-count')).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId('start-count').click();
  await page.getByTestId('count-list').locator('input').first().fill('3');
  await page.getByTestId('count-stop').click();
  await expect(page.getByRole('dialog', { name: 'Stop this count?' })).toBeVisible();
  await page.getByTestId('count-stop-confirm-cancel').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('count-list')).toBeVisible(); // still counting

  await page.getByTestId('count-stop').click();
  await page.getByTestId('count-stop-confirm-ok').click();
  await expect(page.getByTestId('start-count')).toBeVisible({ timeout: 15_000 }); // back to the start: the count was stopped
  expect(opened).toEqual([]);
});

test('a staff password reset code is shown in the app, not in a native alert', async ({ page }) => {
  const opened = failOnNativeDialog(page);
  await signInDemo(page, 'owner');
  await page.goto('/staff/');
  await page.getByRole('button', { name: 'Password reset code' }).first().click();
  await expect(page.getByTestId('reset-code-value')).toHaveText(/\S{4,}/, { timeout: 15_000 });
  await expect(page.getByTestId('reset-code')).toContainText('It works once');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(opened).toEqual([]);
});
