import { expect, test, type Page } from '@playwright/test';

/**
 * The production build against an API answered here (the placeholder address the build uses): what the backend does not
 * support is hidden, the stock warnings it sends are readable, expired stock can be allowed, and unknown profit is not 0.
 */
const PRODUCT = '11111111-1111-4111-8111-111111111111';
const BATCH = '22222222-2222-4222-8222-222222222222';
const product = {
  id: PRODUCT, name: 'Smoked fish', category: 'Fish', reorderLevelBase: 0, isFavourite: false, updatedAt: '2026-01-01T00:00:00.000Z',
  units: [{ id: '33333333-3333-4333-8333-333333333333', productId: PRODUCT, name: 'kg', factor: 1, isBase: true, sellPriceMinor: 100_000, isDefaultSale: true, allowFraction: true }],
};
const batch = { id: BATCH, productId: PRODUCT, receivedAt: '2026-01-01T08:00:00.000Z', expiryDate: '2026-01-10', qtyReceivedBase: 5, qtyRemainingBase: 4 };

async function shop(page: Page, permissions: string[]) {
  const approvals: unknown[] = [];
  const paths: string[] = [];
  let approveStatus = 200;
  const conflict = (kind: string) => ({ id: `c-${kind}`, kind, productId: PRODUCT, eventId: `e-${kind}`, message: `Message for ${kind}.`, detectedAt: new Date().toISOString(), status: kind === 'expired_stock' && approvals.length ? 'resolved' : 'open' });
  await page.context().route('https://api.example.invalid/**', async (route) => {
    const req = route.request();
    const headers = { 'Access-Control-Allow-Origin': 'http://localhost:4174', 'Access-Control-Allow-Headers': '*, authorization, content-type, idempotency-key', 'Access-Control-Allow-Methods': '*' };
    const answer = (status: number, body?: unknown) => route.fulfill({ status, headers, contentType: 'application/json', body: body === undefined ? undefined : JSON.stringify(body) });
    const path = new URL(req.url()).pathname;
    const at = new Date(Date.now() + 900_000).toISOString();
    if (req.method() === 'OPTIONS') return answer(204);
    paths.push(`${req.method()} ${path}`);
    if (path === '/auth/login' || path === '/auth/refresh') return answer(200, { accessToken: 'a', accessTokenExpiresAt: at, refreshToken: 'r', refreshTokenExpiresAt: at, deviceId: 'd1' });
    if (path === '/me') return answer(200, { user: { id: 'u1', displayName: 'Ngozi', email: null, phone: null, role: 'owner' }, business: { id: 'b1', name: 'Shop', currency: 'NGN', timezone: 'Africa/Lagos' }, permissions });
    if (path === `/stock/${PRODUCT}/batches`) return answer(200, [batch, { ...batch, id: 'fresh', expiryDate: '2099-01-01' }]);
    if (path === `/stock/${PRODUCT}/batches/${BATCH}/approve-expired`) {
      if (approveStatus !== 200) return answer(approveStatus, { code: 'conflict', message: 'This batch has not expired.' });
      approvals.push(req.postDataJSON());
      return answer(200, { id: 'ap1', productId: PRODUCT, batchId: BATCH, expiryDate: batch.expiryDate, qtyRemainingBase: '4', approvedByUserId: 'u1', approvedAt: new Date().toISOString() });
    }
    if (path === '/reports/summary') {
      const day = new URL(req.url()).searchParams.get('from')!;
      return answer(200, {
        from: day, to: day, currency: 'NGN', salesMinor: 500_000, salesCount: 1, daily: [{ date: day, salesMinor: 500_000 }], topSellers: [], slowMovers: [], wasteByReason: [], reorder: [], generatedAt: new Date().toISOString(),
        margin: { salesCount: 1, costedSalesCount: 0, grossMarginMinor: 0, grossMarginBps: null, coverageBps: 0 }, stockValue: { valueMinor: 90_000, complete: false }, wasteValueMinor: 0,
      });
    }
    if (path === '/sync/pull') {
      return answer(200, {
        changeCursor: '1', serverTime: new Date().toISOString(), full: true, products: [product], stock: [{ productId: PRODUCT, qtyOnHandBase: 4, looseQtyBase: 0 }], batches: [batch],
        conflicts: ['clock_suspect', 'unit_mismatch', 'expired_stock', 'kind_added_later'].map(conflict), suppliers: [], purchaseOrders: [], users: [],
      });
    }
    return req.method() === 'GET' ? answer(200, []) : answer(204);
  });
  await page.goto('/welcome/');
  await page.getByTestId('login-identifier').fill('ngozi@example.test');
  await page.getByTestId('login-password').fill('a-long-password');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible({ timeout: 20_000 });
  return { approvals, paths, refuseApproval: (status: number) => { approveStatus = status; } };
}
const OWNER = ['report.view', 'cost.view', 'stock.adjust'];

test('Activity and push notifications are hidden; in-app alerts stay', async ({ page }) => {
  const { paths } = await shop(page, OWNER);
  await page.goto('/more/');
  await expect(page.getByRole('link', { name: 'Alerts', exact: true }).last()).toBeVisible();
  await expect(page.getByText(/notifications/i)).toHaveCount(0);
  await expect(page.getByTestId('more-activity')).toHaveCount(0);
  await page.goto('/alerts/');
  await expect(page.getByText('Nothing needs attention')).toBeVisible();
  await expect(page.getByText(/notifications/i)).toHaveCount(0);
  await page.goto('/activity/');
  await expect(page.getByText('Not available yet')).toBeVisible();
  expect(paths).not.toContain('GET /activity');
});

test('stock warnings have titles, and expired stock can be allowed', async ({ page }) => {
  const { approvals, refuseApproval } = await shop(page, OWNER);
  await page.goto('/sync/');
  for (const title of ['Check the date and time on the phone used', 'Unit size does not match', 'Expired stock was needed', 'Something to check']) await expect(page.getByText(`${title} · Smoked fish`)).toBeVisible();
  await expect(page.getByText('Message for clock_suspect.')).toBeVisible();
  await expect(page.getByText(/undefined/)).toHaveCount(0);

  await page.getByTestId('conflict-expired').click();
  await expect(page.getByTestId('expired-list').getByRole('listitem')).toHaveCount(1); // the fresh delivery is not listed
  await expect(page.getByText('4 kg left')).toBeVisible();

  // Backing out sends nothing; a refusal is explained and nothing is marked as allowed.
  await page.getByTestId('expired-allow').click();
  await page.getByTestId('expired-confirm-cancel').click();
  refuseApproval(409);
  await page.getByTestId('expired-allow').click();
  await page.getByTestId('expired-confirm-ok').click();
  await expect(page.getByText('The shop says this has not expired yet, so it can already be sold.')).toBeVisible();
  await expect(page.getByText('Allowed', { exact: true })).toHaveCount(0);
  expect(approvals).toEqual([]);

  refuseApproval(200);
  await page.getByTestId('expired-allow').click();
  await page.getByTestId('expired-note').fill('Checked by hand');
  await page.getByTestId('expired-confirm-ok').click();
  await expect(page.getByText('Allowed', { exact: true })).toBeVisible();
  expect(approvals).toEqual([{ note: 'Checked by hand' }]);
  await page.goto('/sync/');
  await expect(page.getByText('Unit size does not match · Smoked fish')).toBeVisible();
  await expect(page.getByTestId('conflict-expired')).toHaveCount(0);
});

test('someone who may not adjust stock cannot allow expired stock', async ({ page }) => {
  const { paths } = await shop(page, []);
  await page.goto('/sync/');
  await expect(page.getByText('Expired stock was needed · Smoked fish')).toBeVisible();
  await expect(page.getByTestId('conflict-expired')).toHaveCount(0);
  await page.goto(`/expired/?product=${PRODUCT}`);
  await expect(page.getByText('Ask the owner or admin')).toBeVisible();
  expect(paths.filter((p) => p.includes('/batches'))).toEqual([]);
});

test('profit that is not known shows a dash, not 0', async ({ page }) => {
  await shop(page, OWNER);
  await page.goto('/reports/');
  const stats = page.getByTestId('report-stats');
  const profit = stats.locator('> div').filter({ hasText: 'Profit on goods sold' });
  await expect(profit).toContainText('–');
  await expect(profit).toContainText('Not known');
  await expect(profit).not.toContainText('0');
  await expect(stats.locator('> div').filter({ hasText: 'Stock on shelves' })).toContainText('some stock has no cost recorded');
  await page.goto('/');
  const home = page.getByLabel('Today at a glance').locator('> div').filter({ hasText: 'Stock value' });
  await expect(home).toContainText('–');
});
