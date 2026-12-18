import { expect, test, type Page } from '@playwright/test';
import { DEMO_PASSWORD, DEMO_PHONES, sellOneWithEnoughStock, signInDemo, waitOfflineReady } from './helpers';

/**
 * Demo build, mock backend: register, sign-in, invites, staff, sign-out, shared phones, expired sessions.
 * The sign-in screens are AuthScreen (merged from origin/main); the mock uses the real API's shapes.
 */
const uniquePhone = () => `+4477009${String(Date.now()).slice(-5)}${Math.floor(Math.random() * 10)}`;
const uniqueEmail = () => `owner-${Date.now()}-${Math.floor(Math.random() * 1000)}@example.test`;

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

test('signed out, a protected screen sends you to the welcome screen (sign in, join, new business)', async ({ page }) => {
  await page.goto('/reports/');
  await expect(page).toHaveURL(/\/welcome\/$/);
  await expect(page.getByTestId('login-identifier')).toBeVisible();
  await expect(page.getByTestId('auth-tab-join')).toBeVisible();
  await expect(page.getByTestId('auth-tab-register')).toBeVisible();
});

test('create a business: registration code, shop, currency, owner email; then an empty shop of your own (no demo data)', async ({ page }) => {
  await page.goto('/welcome/');
  await page.getByTestId('auth-tab-register').click();
  await expect(page).toHaveURL(/\/signup\/$/);
  await page.getByTestId('register-code').fill('PILOT-CODE');
  await page.getByTestId('register-business').fill('Efua Afro Mart');
  await page.getByTestId('register-currency').selectOption('GHS');
  await page.getByTestId('register-owner').fill('Efua');
  await page.getByTestId('register-email').fill(uniqueEmail());
  await page.getByTestId('register-password').fill('efua-password');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Efua Afro Mart').filter({ visible: true }).first()).toBeVisible();
  await page.goto('/products/');
  await expect(page.getByText('No products yet')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Mama Ngozi Foods')).toHaveCount(0);
});

test('the sign-in screens show clear errors: an invalid invite code, and a local phone number without a country code', async ({ page }) => {
  await page.goto('/join/');
  await page.getByTestId('join-code').fill('000000');
  await page.getByTestId('join-name').fill('Kofi');
  await page.getByTestId('join-contact').fill('08012345678');
  await page.getByTestId('join-password').fill('kofi-password');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('auth-error')).toContainText('Add your country code');
  await page.getByTestId('join-contact').fill(uniquePhone());
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('auth-error')).toContainText('invite code is not valid');
});

test('wrong password is refused with a plain message', async ({ page }) => {
  await page.goto('/login/');
  await page.getByTestId('login-identifier').fill(DEMO_PHONES.owner);
  await page.getByTestId('login-password').fill('not-the-password');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('auth-error')).toContainText('Wrong email, phone number or password');
});

test('owner invites an attendant, who joins with the code and never sees cost, reports, deliveries or staff', async ({ page }) => {
  await signInDemo(page, 'owner');
  await page.goto('/staff/');
  await expect(page.locator('[data-testid="staff-member"][data-name="Ngozi"]')).toBeVisible({ timeout: 15_000 });
  await page.getByLabel('Their name (optional)').fill('Yaw');
  await page.getByTestId('create-invite').click();
  const code = (await page.getByTestId('invite-code').innerText()).trim();
  expect(code).toMatch(/^\d{6}$/);
  await expect(page.getByTestId('staff-invite')).toContainText('Yaw');

  await signOutVia(page);
  await page.getByTestId('signout-confirm').click();
  await expect(page).toHaveURL(/\/welcome\/$/);
  await page.getByTestId('auth-tab-join').click();
  await page.getByTestId('join-code').fill(code);
  await page.getByTestId('join-name').fill('Yaw');
  await page.getByTestId('join-contact').fill(uniquePhone());
  await page.getByTestId('join-password').fill('yaw-password');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Yaw · attendant')).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Reports' })).toHaveCount(0);
  await page.goto('/more/');
  await expect(page.getByRole('link', { name: /Staff/ })).toHaveCount(0);
  await page.goto('/delivery/');
  await expect(page.getByText('What you paid')).toHaveCount(0); // D-012: attendants don't record deliveries
  await page.goto('/staff/');
  await expect(page.getByText('Owners and managers only')).toBeVisible();
});

test('owner deactivates a member of staff, who can then no longer sign in', async ({ page }) => {
  await signInDemo(page, 'owner');
  await page.goto('/staff/');
  const amaka = page.locator('[data-testid="staff-member"][data-name="Amaka"]');
  await expect(amaka).toBeVisible({ timeout: 15_000 });
  await amaka.getByRole('button', { name: 'Deactivate' }).click();
  await expect(amaka).toHaveAttribute('data-status', 'deactivated');
  await signOutVia(page);
  await page.getByTestId('signout-confirm').click();
  await page.getByTestId('login-identifier').fill(DEMO_PHONES.attendant);
  await page.getByTestId('login-password').fill(DEMO_PASSWORD);
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('auth-error')).toContainText('deactivated');
});

test('shared phone: unsent changes are kept for their owner, held while someone else is signed in, sent when they return', async ({ page, context }) => {
  await signInDemo(page, 'owner');
  await page.goto('/sale/');
  await expect(page.getByTestId('sale-grid')).toBeVisible({ timeout: 20_000 });
  await waitOfflineReady(page); // More is opened while offline
  await context.setOffline(true);
  await sellOneWithEnoughStock(page); // a product with enough stock, not "the first tile" (its demo stock depends on the date)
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
  await sellOneWithEnoughStock(page); // a product with enough stock, not "the first tile" (its demo stock depends on the date)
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
