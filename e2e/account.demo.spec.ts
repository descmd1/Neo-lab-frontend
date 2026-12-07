import { expect, test, type Page } from '@playwright/test';
import { DEMO_PASSWORD, DEMO_PHONES, signInDemo, waitOfflineReady } from './helpers';

/**
 * Batch 2 (demo build, mock backend): sign-up, sign-in, invites, sign-out, shared phones, expired sessions.
 * The endpoints behind these screens are PENDING backend confirmation; the mock implements them.
 */
const uniquePhone = () => `+4477009${String(Date.now()).slice(-5)}${Math.floor(Math.random() * 10)}`;

async function signOutVia(page: Page) {
  await page.goto('/more/');
  await page.getByTestId('signout-open').click();
}

async function deviceAuditCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    const name = dbs.map((d) => d.name!).find((n) => n.startsWith('afroinv-device-'))!;
    return new Promise<number>((resolve, reject) => {
      const req = indexedDB.open(name);
      req.onsuccess = () => {
        const tx = req.result.transaction('deviceAudit', 'readonly');
        const c = tx.objectStore('deviceAudit').count();
        c.onsuccess = () => { resolve(c.result); req.result.close(); };
        c.onerror = () => reject(c.error);
      };
      req.onerror = () => reject(req.error);
    });
  });
}

test('signed out, a protected screen sends you to the welcome screen', async ({ page }) => {
  await page.goto('/reports/');
  await expect(page).toHaveURL(/\/welcome\/$/);
  await expect(page.getByTestId('welcome-signup')).toBeVisible();
});

test('create a shop: you → shop → currency, then an empty shop of your own (no demo data)', async ({ page }) => {
  await page.goto('/welcome/');
  await page.getByTestId('welcome-signup').click();
  await page.getByTestId('signup-name').fill('Efua');
  await page.getByTestId('signup-phone').fill(uniquePhone());
  await page.getByTestId('signup-password').fill('efua-password');
  await page.getByTestId('signup-confirm').fill('efua-password');
  await page.getByTestId('signup-next').click();
  await page.getByTestId('signup-shop').fill('Efua Afro Mart');
  await page.getByTestId('signup-next').click();
  await page.getByTestId('currency-GHS').click();
  await page.getByTestId('signup-next').click();
  await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Efua Afro Mart')).toBeVisible();
  await page.goto('/products/');
  await expect(page.getByText('No products yet')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Mama Ngozi Foods')).toHaveCount(0);
});

test('sign-up shows clear errors: mismatched passwords, and a phone number already in use', async ({ page }) => {
  await page.goto('/signup/');
  await page.getByTestId('signup-name').fill('Dup');
  await page.getByTestId('signup-phone').fill(DEMO_PHONES.owner);
  await page.getByTestId('signup-password').fill('password-1');
  await page.getByTestId('signup-confirm').fill('password-2');
  await page.getByTestId('signup-next').click();
  await expect(page.getByText('The two passwords are different.')).toBeVisible();
  await page.getByTestId('signup-confirm').fill('password-1');
  await page.getByTestId('signup-next').click();
  await page.getByTestId('signup-shop').fill('Dup shop');
  await page.getByTestId('signup-next').click();
  await page.getByTestId('currency-NGN').click();
  await page.getByTestId('signup-next').click();
  await expect(page.getByTestId('signup-error')).toContainText('already has an account');
});

test('wrong password is refused with a plain message', async ({ page }) => {
  await page.goto('/login/');
  await page.getByTestId('login-phone').fill(DEMO_PHONES.owner);
  await page.getByTestId('login-password').fill('not-the-password');
  await page.getByTestId('login-submit').click();
  await expect(page.getByTestId('login-error')).toContainText('Wrong phone number or password');
});

test('owner invites an attendant, who joins with the code and never sees cost, reports or staff', async ({ page }) => {
  await signInDemo(page, 'owner');
  await page.goto('/staff/');
  await expect(page.getByTestId('staff-list')).toContainText('Ngozi');
  await page.getByTestId('invite-open').click();
  const p = uniquePhone();
  await page.getByTestId('invite-name').fill('Yaw');
  await page.getByTestId('invite-phone').fill(p);
  await page.getByTestId('invite-role-attendant').click();
  await page.getByTestId('invite-submit').click();
  const code = (await page.getByTestId('invite-code').innerText()).trim();
  expect(code).toMatch(/^\d{6}$/);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('invite-list')).toContainText('Yaw');

  await signOutVia(page);
  await page.getByTestId('signout-confirm').click();
  await expect(page).toHaveURL(/\/welcome\/$/);
  await page.getByTestId('welcome-join').click();
  await page.getByTestId('join-code').fill(code);
  await page.getByTestId('join-phone').fill(p);
  await page.getByTestId('join-password').fill('yaw-password');
  await page.getByTestId('join-submit').click();
  await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Yaw · attendant')).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Reports' })).toHaveCount(0);
  await page.goto('/more/');
  await expect(page.getByRole('link', { name: 'Staff' })).toHaveCount(0);
  await page.goto('/delivery/');
  await expect(page.getByText('What you paid')).toHaveCount(0);
  await page.goto('/staff/');
  await expect(page.getByText('Only the owner or a manager can manage staff')).toBeVisible();
});

test('shared phone: unsent changes are kept for their owner, held while someone else is signed in, sent when they return', async ({ page, context }) => {
  await signInDemo(page, 'owner');
  await page.goto('/sale/');
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  await waitOfflineReady(page); // More is opened while offline
  await context.setOffline(true);
  await page.getByTestId('sale-grid').locator('button').first().click();
  await page.getByTestId('sell-button').click();
  await signOutVia(page);
  await expect(page.getByTestId('signout-unsent')).toContainText('1 change not sent yet');
  await expect(page.getByTestId('signout-unsent')).toContainText('1 sale');
  await page.getByTestId('signout-keep').click();
  await expect(page).toHaveURL(/\/welcome\/$/);
  await context.setOffline(false);

  await signInDemo(page, 'manager');
  await expect(page.getByTestId('held-changes')).toContainText('1 change from Ngozi is waiting on this phone');
  await expect(page.getByTestId('sync-pill')).toContainText('Synced', { timeout: 20_000 }); // Ngozi's sale is NOT counted as Tunde's
  await signOutVia(page);
  await page.getByTestId('signout-confirm').click();
  await expect(page).toHaveURL(/\/welcome\/$/); // let sign-out finish before reloading

  await signInDemo(page, 'owner');
  await expect(page.getByTestId('held-changes')).toHaveCount(0);
  await page.goto('/sync/');
  await expect(page.getByTestId('sync-headline')).toContainText('All up to date', { timeout: 20_000 });
});

test('sign out and throw unsent changes away: two-step confirmation, audit record kept on the phone', async ({ page, context }) => {
  await signInDemo(page, 'owner');
  await page.goto('/sale/');
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  await waitOfflineReady(page); // More is opened while offline
  await context.setOffline(true);
  await page.getByTestId('sale-grid').locator('button').first().click();
  await page.getByTestId('sell-button').click();
  await signOutVia(page);
  await page.getByTestId('signout-discard').click();
  await expect(page.getByTestId('discard-confirm')).toContainText("can't be undone");
  await expect(page.getByTestId('discard-confirm-button')).toBeDisabled();
  await page.getByTestId('discard-understood').check();
  await page.getByTestId('discard-confirm-button').click();
  await expect(page).toHaveURL(/\/welcome\/$/, { timeout: 15_000 });
  expect(await deviceAuditCount(page)).toBe(1);
});

test('expired sign-in, then someone else signs in from the banner: the phone switches to them', async ({ page }) => {
  await signInDemo(page, 'owner');
  await page.goto('/more/');
  await page.getByTestId('demo-expire-session').click();
  await expect(page.getByTestId('session-expired')).toBeVisible();
  await page.getByTestId('reauth-open').click();
  await page.getByLabel('Phone number or email').fill(DEMO_PHONES.manager);
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await page.getByTestId('reauth-submit').click();
  await expect(page.getByText('Tunde · manager')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('session-expired')).toHaveCount(0);
});
