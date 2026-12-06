// Runs the DEF-022/023 scenarios against the ORIGINAL HttpApiClient (commit 6f0b901) to show the
// regression tests would have failed before the fix.
import { HttpApiClient as OldClient } from './old-http-client';
import { demoSession } from '@/lib/api/mock/server';

const base = demoSession('owner');
let refreshCalls = 0, alertCalls = 0;
function stub(alerts: (auth: string) => number) {
  refreshCalls = 0; alertCalls = 0;
  (globalThis as any).fetch = async (url: string, init: any) => {
    if (url.endsWith('/auth/refresh')) { refreshCalls++; if (refreshCalls > 25) throw new Error('loop guard'); await new Promise((r) => setTimeout(r, 5)); return new Response(JSON.stringify({ ...base, accessToken: 'new', refreshToken: 'r2', expiresAt: Date.now() + 9e5 }), { status: 200 }); }
    alertCalls++;
    return new Response('[]', { status: alerts(init.headers.Authorization) });
  };
}

it('BEFORE FIX / AUD-AUTH-01: 5 parallel 401s → how many refreshes?', async () => {
  let session: any = { ...base, accessToken: 'old', refreshToken: 'r1', expiresAt: Date.now() + 9e5 };
  stub((a) => (a === 'Bearer new' ? 200 : 401));
  const c = new OldClient('https://api.test', { getSession: () => session, getRole: () => 'owner' } as any, (s) => { session = s; });
  await Promise.all(Array.from({ length: 5 }, () => c.listAlerts()));
  console.log('BEFORE-FIX AUD-AUTH-01 refresh calls =', refreshCalls);
  expect(refreshCalls).toBe(1);
});

it('BEFORE FIX / AUD-AUTH-02: server always 401 → bounded?', async () => {
  let session: any = { ...base, accessToken: 'old', refreshToken: 'r1', expiresAt: Date.now() + 9e5 };
  stub(() => 401);
  const c = new OldClient('https://api.test', { getSession: () => session, getRole: () => 'owner' } as any, (s) => { session = s; });
  const err = await c.listAlerts().catch((e: Error) => e);
  console.log('BEFORE-FIX AUD-AUTH-02 refresh calls =', refreshCalls, 'alert calls =', alertCalls, 'ended with:', String(err));
  expect(refreshCalls).toBe(1);
});
