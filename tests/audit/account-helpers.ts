import 'fake-indexeddb/auto';
import { beforeEach } from 'vitest';
import { MockApiClient, MockServer } from '@/lib/api/mock/server';
import { DEMO_PASSWORD, mockAuth } from '@/lib/api/mock/auth';
import { DEMO_USERS } from '@/lib/api/mock/seed';
import { setApi } from '@/lib/api';
import type { Role, Session } from '@/lib/api/contract';
import { getSession, setSession } from '@/lib/auth/session';
import { signIn } from '@/lib/auth/account';
import { LocalDb, setDb } from '@/lib/db/local-db';
import { setNetworkSim } from '@/lib/api/mock/network';
import { cancelScheduledSync } from '@/lib/sync/engine';

/**
 * Batch 2 test set-up: a phone (one LocalDb), the demo shop's mock server, and a mock client that acts as
 * whoever is signed in on the phone (like a real token). People sign in through the mock's real login.
 */
export const acct: { server: MockServer; client: MockApiClient; device: LocalDb } = {} as never;
let n = 0;
export const uid = (p: string) => `${p}-${Date.now()}-${++n}`;
/** A fresh, valid international phone number per call. */
export const phone = () => `+44770${String(Date.now() % 1_000_000).padStart(6, '0')}${String(++n % 10)}`;

export function registerAccountSetup(): void {
  beforeEach(async () => {
    cancelScheduledSync();
    setSession(null);
    acct.server = new MockServer(uid('acct-server'));
    acct.client = new MockApiClient({ getSession }, acct.server);
    setApi(acct.client);
    acct.device = new LocalDb(uid('acct-phone'));
    setDb(acct.device);
    setNetworkSim({ offline: false, latencyMs: 0, failRate: 0, serverClockOffsetMs: 0 });
  });
}

export async function loginAs(role: Role): Promise<Session> {
  const u = DEMO_USERS.find((x) => x.role === role)!;
  return mockAuth().login(u.phone!, DEMO_PASSWORD);
}

/** Sign a demo person in on the test phone through the shared-phone sign-in rules. */
export async function signInAs(role: Role): Promise<Session> {
  const s = await loginAs(role);
  await signIn(s);
  return s;
}
