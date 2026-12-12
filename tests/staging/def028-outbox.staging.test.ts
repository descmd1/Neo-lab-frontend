import 'fake-indexeddb/auto'; // must load before Dexie
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpApiClient } from '@/lib/api/http-client';
import { setApi } from '@/lib/api';
import type { ProductWithUnits, Session } from '@/lib/api/contract';
import { setSession } from '@/lib/auth/session';
import { signIn, signOut } from '@/lib/auth/account';
import { confirmCount, CountPermissionError, listCounts, sendCountForReview } from '@/lib/counts/review';
import { db, LocalDb, setDb } from '@/lib/db/local-db';
import { cancelScheduledSync, syncNow } from '@/lib/sync/engine';

/**
 * OPT-IN REAL-BACKEND TEST for DEF-028: a held (unsent) count on a shared phone, through the phone's own outbox,
 * sync engine and HttpApiClient against the real backend (A6.1–A6.5, A16 on a real server). Same opt-in variables
 * and safety rules as def028.staging.test.ts (docs/DEF028_STAGING_TEST_SUITE.md): skipped unless every variable is
 * set; aborts unless both shops carry the "DEF028 TEST" marker; writes only to test shop A; deletes nothing.
 *
 * "Offline" is the network being unavailable: for that window only, fetch fails as a browser's does without a
 * connection. No API response is simulated, and the real HTTP client is used throughout.
 */
const env = process.env;
const CONFIRM = 'I_UNDERSTAND_THIS_WRITES_TO_TEST_SHOPS';
const MARKER = 'DEF028 TEST';
const configured =
  !!env.STAGING_API_URL && env.STAGING_DEF028_CONFIRM === CONFIRM &&
  !!env.STAGING_SHOP_A_OWNER_EMAIL && !!env.STAGING_SHOP_A_OWNER_PASSWORD &&
  !!env.STAGING_SHOP_B_OWNER_EMAIL && !!env.STAGING_SHOP_B_OWNER_PASSWORD && !!env.STAGING_TEST_EMAIL_DOMAIN;

const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const PASSWORD = `def028-${run}-pw`;
const emailOf = (name: string) => `def028-${run}-${name.toLowerCase()}@${env.STAGING_TEST_EMAIL_DOMAIN}`;

describe.skipIf(!configured)('DEF-028 held count through the real outbox and sync (opt-in)', () => {
  const client = new HttpApiClient(env.STAGING_API_URL ?? '');
  const ids: Record<'manager' | 'attendant' | 'otherAttendant', Session['user']> = {} as never;
  let ownerA: Session;
  let product: ProductWithUnits;
  const realFetch = globalThis.fetch;
  const goOffline = () => { globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch')); };
  const goOnline = () => { globalThis.fetch = realFetch; };

  /** A person signs in on the test phone with their own credentials (a fresh server session, as in the app). */
  const signInAs = async (name: 'manager' | 'attendant' | 'otherAttendant') => {
    const s = await client.login(emailOf(names[name]), PASSWORD);
    await signIn(s);
    return s;
  };
  const names = { manager: `Mgr${run}`, attendant: `AttA${run}`, otherAttendant: `AttB${run}` } as const;

  /** The phone's queued review entries for one count (whoever is signed in). */
  const queued = async (countId: string) =>
    (await db().outbox.toArray()).filter((o) => o.mutation?.kind === 'count.submit_for_review' && o.mutation.review.id === countId);

  beforeAll(async () => {
    setApi(client);
    setDb(new LocalDb(`def028-outbox-${run}`)); // one fresh phone
    ownerA = await client.login(env.STAGING_SHOP_A_OWNER_EMAIL!, env.STAGING_SHOP_A_OWNER_PASSWORD!);
    const ownerB = await client.login(env.STAGING_SHOP_B_OWNER_EMAIL!, env.STAGING_SHOP_B_OWNER_PASSWORD!);
    for (const s of [ownerA, ownerB]) {
      if (!s.business.name.startsWith(MARKER)) throw new Error(`Refusing to run: "${s.business.name}" is not a marked DEF-028 test shop.`);
    }
    if (ownerA.business.id === ownerB.business.id) throw new Error('Refusing to run: shops A and B must be different businesses.');
    for (const [key, role] of [['manager', 'manager'], ['attendant', 'attendant'], ['otherAttendant', 'attendant']] as const) {
      setSession(ownerA);
      const invite = await client.createInvite(role, names[key]);
      setSession(null);
      ids[key] = (await client.acceptInvite({ code: invite.code, displayName: names[key], email: emailOf(names[key]), password: PASSWORD })).user;
    }
    setSession(ownerA);
    const p = (await client.pull(null)).products.find((x) => x.name.startsWith(MARKER) && !x.deletedAt);
    if (!p) throw new Error(`Refusing to run: test shop A needs a product whose name starts with "${MARKER}".`);
    product = p;
    setSession(null);
  }, 120_000);

  afterAll(async () => {
    goOnline();
    cancelScheduledSync();
    if (!configured || !ownerA) return;
    setSession(ownerA);
    for (const u of Object.values(ids)) await client.updateStaff(u.id, { status: 'deactivated' }).catch(() => undefined);
    setSession(null);
  });

  it('a count queued offline stays held for the manager and another attendant, and is sent only under its counter', async () => {
    // 1. The attendant counts on the phone.
    await signInAs('attendant');
    const unit = product.units.find((u) => u.isBase)!;
    const countedAt = new Date().toISOString();
    const countId = randomUUID();
    await db().counts.put({
      id: countId, scope: 'partial', status: 'counting', startedAt: countedAt, userId: ids.attendant.id, productIds: [product.id], label: `DEF028 outbox ${run}`,
      lines: { [product.id]: { productId: product.id, unitId: unit.id, qty: 4.5, countedBase: 4.5, countedAt, expectedBase: 0 } },
    });

    // 2. Offline: sending for review queues it on the phone, under the attendant.
    goOffline();
    await sendCountForReview(countId);
    cancelScheduledSync();
    await syncNow(); // nothing can leave the phone
    expect((await queued(countId)).map((o) => [o.status, o.userId])).toEqual([['pending', ids.attendant.id]]);
    expect((await listCounts()).find((x) => x.id === countId)).toMatchObject({ state: 'waiting_to_send', countedBy: { id: ids.attendant.id } });

    // 3. The attendant signs out keeping the unsent count; then the phone is online again.
    await signOut('keep');
    goOnline();

    // 4. The manager signs in and syncs: the count stays held, is not sent, and cannot be sent or confirmed by them.
    await signInAs('manager');
    await syncNow();
    expect((await queued(countId)).map((o) => [o.status, o.userId])).toEqual([['pending', ids.attendant.id]]);
    expect((await listCounts()).find((x) => x.id === countId)).toMatchObject({ state: 'held', countedBy: { id: ids.attendant.id }, canConfirm: false });
    await expect(sendCountForReview(countId)).rejects.toBeInstanceOf(CountPermissionError);
    await expect(confirmCount(countId)).rejects.toBeInstanceOf(CountPermissionError);
    expect((await client.listCountReviews()).some((r) => r.id === countId)).toBe(false); // not on the server
    await expect(client.getCountReview(countId)).rejects.toMatchObject({ status: 404 });
    await signOut();

    // 5. Another attendant signs in and syncs: the count stays held and is not even listed for them.
    await signInAs('otherAttendant');
    await syncNow();
    expect((await queued(countId)).map((o) => [o.status, o.userId])).toEqual([['pending', ids.attendant.id]]);
    expect((await listCounts()).some((x) => x.id === countId)).toBe(false);
    await expect(sendCountForReview(countId)).rejects.toBeInstanceOf(CountPermissionError);
    expect((await client.listCountReviews()).some((r) => r.id === countId)).toBe(false);
    await signOut();

    // 6. The counter signs back in and syncs: the phone sends it, under the counter's identity.
    await signInAs('attendant');
    await syncNow();
    expect(await queued(countId)).toEqual([]); // sent and acknowledged
    const sent = await client.getCountReview(countId);
    expect(sent).toMatchObject({ status: 'awaiting_confirmation', countedBy: { id: ids.attendant.id, name: names.attendant } });
    expect(sent.lines).toEqual([expect.objectContaining({ productId: product.id, countedQty: '4.5', countedBase: '4.5', countedAt })]);
    await signOut();

    // 7. The manager retrieves and reviews it: the counter is still the attendant; the manager is the confirmer.
    await signInAs('manager');
    expect((await listCounts()).find((x) => x.id === countId)).toMatchObject({
      state: 'awaiting_confirmation', countedBy: { id: ids.attendant.id }, canConfirm: true,
    });
    const confirmed = await confirmCount(countId);
    expect(confirmed).toMatchObject({ status: 'confirmed', countedBy: { id: ids.attendant.id }, confirmedBy: { id: ids.manager.id } });
    expect(confirmed.countedBy.id).not.toBe(ids.manager.id);
    expect(confirmed.countedBy.id).not.toBe(ids.otherAttendant.id);
    expect(confirmed.lines[0]?.countedAt).toBe(countedAt);
    await signOut();
  }, 120_000);
});
