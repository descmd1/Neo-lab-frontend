import { expect, test, type Page } from '@playwright/test';
import { signInDemo, waitOfflineReady } from './helpers';

/**
 * DEF-028 A10 (demo build, mock backend): stock count review.
 *  - An attendant counts and sends for review → a manager sees it (counter's name) and confirms it → both names
 *    are shown. The attendant never sees a Confirm button.
 *  - Shared phone: a count sent offline and kept at sign-out is HELD. The counter sees it as waiting to send; another
 *    attendant does not see it at all; a manager sees "Held" (no Send, no Confirm); it is sent when the counter returns.
 * Only the demo backend is exercised here; the real endpoints are covered by the opt-in staging suite.
 */

async function signOutVia(page: Page, choice: 'confirm' | 'keep' = 'confirm') {
  await page.goto('/more/');
  await page.getByTestId('signout-open').click();
  await page.getByTestId(`signout-${choice}`).click();
  await expect(page).toHaveURL(/\/welcome\/$/, { timeout: 15_000 });
}

/** Count the first item on the Count screen and send the count for review. */
async function countAndSend(page: Page) {
  await page.getByTestId('start-count').click();
  await page.getByTestId('count-list').locator('input').first().fill('3');
  await page.getByTestId('review-count').click();
  await expect(page.getByTestId('confirm-count')).toHaveCount(0); // attendants never confirm
  await page.getByTestId('send-for-review').click();
  await expect(page.getByText('Count sent for review. An owner or manager will confirm it.')).toBeVisible();
}

/** The Count screen, once the shop's products have been pulled (the start button is enabled). */
async function openCount(page: Page) {
  await page.goto('/count/');
  await expect(page.getByTestId('start-count')).toBeEnabled({ timeout: 30_000 });
}

// Each test signs several people in and out on one phone: allow more than the default minute.
test.describe.configure({ timeout: 120_000 });

test('attendant sends a count for review; the manager sees who counted it and confirms it; both names are kept', async ({ page }) => {
  await signInDemo(page, 'attendant');
  await openCount(page);
  await countAndSend(page);
  const mine = page.getByTestId('count-reviews').locator('li');
  await expect(page.getByTestId('count-review-awaiting_confirmation')).toBeVisible({ timeout: 20_000 });
  await expect(mine).toHaveCount(1); // only her own count
  await page.getByTestId('count-review-awaiting_confirmation').click();
  await expect(page.getByTestId('review-counted-by')).toHaveText('Amaka');
  await expect(page.getByTestId('confirm-review')).toHaveCount(0);
  await expect(page.getByTestId('return-count')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await signOutVia(page);

  await signInDemo(page, 'manager');
  await openCount(page);
  const item = page.getByTestId('count-review-awaiting_confirmation');
  await expect(item).toBeVisible({ timeout: 20_000 });
  await expect(item).toContainText('Counted by Amaka');
  await item.click();
  await expect(page.getByTestId('review-counted-by')).toHaveText('Amaka');
  await page.getByTestId('confirm-review').click();
  await expect(page.getByText('Count confirmed. Stock updated.')).toBeVisible();
  const confirmed = page.getByTestId('count-review-confirmed');
  await expect(confirmed).toContainText('Confirmed by Tunde');
  await confirmed.click();
  await expect(page.getByTestId('review-counted-by')).toHaveText('Amaka');
  await expect(page.getByTestId('review-confirmed-by')).toHaveText('Tunde');
});

test('shared phone: a held count is shown to its counter and as Held to a manager, never to another attendant, and is sent only by the counter', async ({ page, context }) => {
  // A second attendant for the shop.
  await signInDemo(page, 'owner');
  await page.goto('/staff/');
  await expect(page.locator('[data-testid="staff-member"][data-name="Ngozi"]')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Their name (optional)').fill('Kemi');
  await page.getByTestId('create-invite').click();
  const code = (await page.getByTestId('invite-code').innerText()).trim();
  await signOutVia(page);

  // Amaka counts and sends for review while offline, then signs out keeping it: it is held on the phone.
  await signInDemo(page, 'attendant');
  await openCount(page);
  await waitOfflineReady(page);
  await context.setOffline(true);
  await countAndSend(page);
  await expect(page.getByTestId('count-review-waiting_to_send')).toBeVisible();
  await page.goto('/more/');
  await page.getByTestId('signout-open').click();
  await expect(page.getByTestId('signout-unsent')).toContainText('1 change not sent yet');
  await page.getByTestId('signout-keep').click();
  await expect(page).toHaveURL(/\/welcome\/$/, { timeout: 15_000 });
  await context.setOffline(false);

  // Kemi (another attendant) does not see it at all.
  await page.getByTestId('auth-tab-join').click();
  await page.getByTestId('join-code').fill(code);
  await page.getByTestId('join-name').fill('Kemi');
  await page.getByTestId('join-contact').fill(`+4477008${String(Date.now()).slice(-5)}${Math.floor(Math.random() * 10)}`);
  await page.getByTestId('join-password').fill('kemi-password');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible({ timeout: 20_000 });
  await openCount(page);
  await expect(page.getByTestId('sync-pill')).toContainText('Synced', { timeout: 20_000 });
  await expect(page.getByTestId('count-reviews')).toHaveCount(0);
  await signOutVia(page);

  // The manager sees it as Held, by Amaka, with no Send and no Confirm.
  await signInDemo(page, 'manager');
  await openCount(page);
  const held = page.getByTestId('count-review-held');
  await expect(held).toContainText('Held: not yet sent by Amaka', { timeout: 20_000 });
  await held.click();
  await expect(page.getByTestId('review-held-note')).toBeVisible();
  await expect(page.getByTestId('confirm-review')).toHaveCount(0);
  await expect(page.getByTestId('send-for-review')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('sync-pill')).toContainText('Synced', { timeout: 20_000 }); // his sync does not carry it
  await expect(page.getByTestId('count-review-held')).toBeVisible();
  await signOutVia(page);

  // Amaka returns: it is sent under her own name and awaits confirmation.
  await signInDemo(page, 'attendant');
  await openCount(page);
  await expect(page.getByTestId('count-review-awaiting_confirmation')).toContainText('Counted by Amaka', { timeout: 20_000 });
});
