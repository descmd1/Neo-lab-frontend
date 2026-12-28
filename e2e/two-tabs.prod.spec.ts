import { expect, test, type Page } from '@playwright/test';

/**
 * Two real tabs renewing the sign-in at the same moment (production build). The backend's refresh tokens are single
 * use: sending one twice signs the phone out. Syncing already takes turns between tabs; Home's report call does not, so it is
 * what makes the two renewals overlap. The API is answered here, on the placeholder address the build uses.
 */
test('two tabs renewing together never send the same refresh token twice, and both stay signed in', async ({ page, context }) => {
  let valid = 0;
  let refreshes = 0;
  const pulled = new Map<Page, number>();
  const reused: string[] = [];
  const tokens = () => {
    valid += 1;
    const at = new Date(Date.now() + 900_000).toISOString();
    return { accessToken: `access-${valid}`, accessTokenExpiresAt: at, refreshToken: `refresh-${valid}`, refreshTokenExpiresAt: at, deviceId: 'd1' };
  };
  await context.route('https://api.example.invalid/**', async (route) => {
    const req = route.request();
    const headers = { 'Access-Control-Allow-Origin': 'http://localhost:4174', 'Access-Control-Allow-Headers': '*, authorization, content-type, idempotency-key', 'Access-Control-Allow-Methods': '*' };
    const answer = (status: number, body?: unknown) => route.fulfill({ status, headers, contentType: 'application/json', body: body === undefined ? undefined : JSON.stringify(body) });
    const path = new URL(req.url()).pathname;
    if (req.method() === 'OPTIONS') return answer(204);
    if (path === '/auth/login') return answer(200, tokens());
    if (path === '/auth/refresh') {
      refreshes += 1;
      const sent = req.postDataJSON().refreshToken as string;
      if (sent !== `refresh-${valid}`) { reused.push(sent); return answer(401, { code: 'unauthenticated', message: 'Sign in again.' }); }
      const next = tokens(); // spent on arrival; the answer takes a while, as on a phone
      await new Promise((r) => setTimeout(r, 400));
      return answer(200, next);
    }
    if (path === '/me') return answer(200, { user: { id: 'u1', displayName: 'Ngozi', email: null, phone: null, role: 'owner' }, business: { id: 'b1', name: 'Shop', currency: 'NGN', timezone: 'Africa/Lagos' }, permissions: ['report.view'] });
    if (path === '/reports/summary') return answer(404, { code: 'not_found', message: 'None yet.' });
    if (path === '/sync/pull') pulled.set(req.frame().page(), (pulled.get(req.frame().page()) ?? 0) + 1);
    if (path === '/sync/pull') return answer(200, { changeCursor: '1', serverTime: new Date().toISOString(), full: true, products: [], stock: [], batches: [], conflicts: [], suppliers: [], purchaseOrders: [], users: [] });
    return req.method() === 'GET' ? answer(200, []) : answer(204);
  });

  await page.goto('/welcome/');
  await page.getByTestId('login-identifier').fill('ngozi@example.test');
  await page.getByTestId('login-password').fill('a-long-password');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByRole('link', { name: 'Record a sale' })).toBeVisible({ timeout: 20_000 });
  const second = await context.newPage();
  await second.goto('/');

  // A tab that has pulled has its new token. Reloading before that would lose the answer to a refresh, which is a
  // different problem from two tabs sending the same token.
  const synced = (counts: number[]) => expect.poll(() => reused.length > 0 || [page, second].every((p, i) => (pulled.get(p) ?? 0) > counts[i]), { timeout: 20_000 }).toBe(true);
  await synced([0, 0]);
  for (let round = 0; round < 4; round++) {
    // The access token lives in memory only, so a reloaded tab must renew before its first call.
    const before = refreshes;
    const counts = [page, second].map((p) => pulled.get(p) ?? 0);
    await Promise.all([page.reload(), second.reload()]);
    await synced(counts);
    expect(reused).toEqual([]);
    expect(refreshes).toBe(before + 2);
  }
  expect(reused).toEqual([]);
  for (const p of [page, second]) expect(await p.evaluate(() => localStorage.getItem('afroinv.authExpired'))).toBeNull();
});
