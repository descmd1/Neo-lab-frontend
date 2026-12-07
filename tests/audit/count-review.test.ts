import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import type { CountReviewRequest, StockEvent } from '@/lib/api/contract';
import { setNetworkSim } from '@/lib/api/mock/network';
import { getSession } from '@/lib/auth/session';
import { signIn, signOut } from '@/lib/auth/account';
import { confirmCount, CountPermissionError, listCounts, returnCount, sendCountForReview } from '@/lib/counts/review';
import { db, deviceId } from '@/lib/db/local-db';
import { submitCount } from '@/lib/sync/actions';
import { pullChanges, syncNow } from '@/lib/sync/engine';
import { loadLocalView } from '@/lib/sync/local-stock';
import { acct, loginAs, registerAccountSetup, signInAs, uid } from './account-helpers';

/**
 * DEF-028 (High): stock count review and confirmation. Owner's decision, 7 Dec 2026:
 *  - owners and managers can view and confirm counts made by others in the same shop;
 *  - attendants create and view their own counts, and cannot view or confirm anyone else's;
 *  - the counter's and the confirmer's identity are both kept;
 *  - permissions are enforced in the service layer and on the server, not only in the UI;
 *  - unsent changes are never submitted under another person's identity;
 *  - pending-sync and confirmation states are explicit.
 *
 * EXPECTED FAILURES (it.fails) until the approved implementation: the contract is defined (contract.ts,
 * @pending) but src/lib/counts/review.ts and the mock endpoints are stubs. When DEF-028 is built, each
 * `it.fails` becomes `it`, unchanged; that is the acceptance test.
 */
registerAccountSetup();

/** A finished count of the first product, made on this phone by the person signed in now. */
async function finishedCount(countedQty: number) {
  await pullChanges();
  const view = await loadLocalView();
  const product = view.products[0];
  const unit = product.units.find((u) => u.factor === 1) ?? product.units[0];
  const now = new Date().toISOString();
  const id = uid('count');
  await db().counts.put({
    id, scope: 'partial', status: 'counting', startedAt: now, userId: getSession()!.user.id, productIds: [product.id], label: 'Test',
    lines: { [product.id]: { productId: product.id, unitId: unit.id, qty: countedQty, countedBase: countedQty * unit.factor, countedAt: now, expectedBase: view.levels.get(product.id)?.qtyOnHandBase ?? 0 } },
  });
  return { id, productId: product.id, countedBase: countedQty * unit.factor, before: view.levels.get(product.id)?.qtyOnHandBase ?? 0 };
}

/** Attendant counts and sends for review; synced, so it is awaiting confirmation on the server. */
async function attendantCountOnServer(countedQty = 7) {
  const amaka = await signInAs('attendant');
  const c = await finishedCount(countedQty);
  await sendCountForReview(c.id);
  await syncNow();
  return { ...c, amaka };
}

const stockOf = async (productId: string) => { await pullChanges(); return (await loadLocalView()).levels.get(productId)?.qtyOnHandBase ?? 0; };

describe('DEF-028 attendant: own counts only, never confirms', () => {
  it.fails('AUD-COUNT-01 an attendant sends their count for review: "waiting to send" offline, then "awaiting confirmation"; stock unchanged', async () => {
    const amaka = await signInAs('attendant');
    const c = await finishedCount(7);
    setNetworkSim({ offline: true });
    await sendCountForReview(c.id);
    expect((await listCounts()).find((x) => x.id === c.id)).toMatchObject({ state: 'waiting_to_send', countedBy: { id: amaka.user.id }, canConfirm: false });
    setNetworkSim({ offline: false });
    await syncNow();
    expect((await listCounts()).find((x) => x.id === c.id)).toMatchObject({ state: 'awaiting_confirmation', canConfirm: false });
    expect(await stockOf(c.productId)).toBe(c.before);
  });

  it.fails('AUD-COUNT-02 an attendant cannot view or confirm anyone else\'s count, in the service layer or on the server', async () => {
    const manager = await signInAs('manager');
    const mine = await finishedCount(3);
    await sendCountForReview(mine.id);
    await syncNow();
    await signInAs('attendant');
    expect((await listCounts()).map((x) => x.id)).not.toContain(mine.id);
    await expect(confirmCount(mine.id)).rejects.toBeInstanceOf(CountPermissionError);
    expect((await acct.client.listCountReviews()).every((r) => r.countedBy.id !== manager.user.id)).toBe(true);
    await expect(acct.client.getCountReview(mine.id)).rejects.toMatchObject({ status: 404 });
    await expect(acct.client.confirmCountReview(mine.id, { deviceId: deviceId(), confirmedAt: new Date().toISOString() })).rejects.toMatchObject({ status: 403 });
  });

  it.fails('AUD-COUNT-03 an attendant cannot confirm their own count either (service layer, server), and submitCount refuses them', async () => {
    const c = await attendantCountOnServer();
    await expect(confirmCount(c.id)).rejects.toBeInstanceOf(CountPermissionError);
    await expect(acct.client.confirmCountReview(c.id, { deviceId: deviceId(), confirmedAt: new Date().toISOString() })).rejects.toMatchObject({ status: 403 });
    // The direct path (count events) is refused in the service layer too, not only hidden in the UI.
    const session = (await db().counts.get(c.id))!;
    await expect(submitCount(session)).rejects.toBeInstanceOf(CountPermissionError);
  });
});

describe('DEF-028 owners and managers: view and confirm others\' counts in the same shop; both identities kept', () => {
  it.fails.each(['manager', 'owner'] as const)('AUD-COUNT-04 a %s sees the attendant\'s count and confirms it: stock set, counter and confirmer both recorded', async (role) => {
    const c = await attendantCountOnServer(7);
    const confirmer = await signInAs(role);
    const item = (await listCounts()).find((x) => x.id === c.id)!;
    expect(item).toMatchObject({ state: 'awaiting_confirmation', countedBy: { id: c.amaka.user.id, name: 'Amaka' }, canConfirm: true });
    const review = await confirmCount(c.id);
    expect(review).toMatchObject({ status: 'confirmed', countedBy: { id: c.amaka.user.id }, confirmedBy: { id: confirmer.user.id } });
    const events = (await acct.server.__eventsForTests()).filter((e): e is Extract<StockEvent, { type: 'count' }> => e.type === 'count' && e.payload.countSessionId === c.id);
    expect(events).toHaveLength(1);
    expect(events[0].userId).toBe(confirmer.user.id); // the confirmer set the stock…
    expect(events[0].payload.countedByUserId).toBe(c.amaka.user.id); // …from the attendant's count
    expect(await stockOf(c.productId)).toBe(c.countedBase);
    expect((await listCounts()).find((x) => x.id === c.id)).toMatchObject({ state: 'confirmed', confirmedBy: { id: confirmer.user.id } });
  });

  it.fails('AUD-COUNT-05 confirming twice writes stock once; a returned count can\'t be confirmed and leaves stock alone', async () => {
    const c = await attendantCountOnServer(7);
    await signInAs('manager');
    await confirmCount(c.id);
    await signInAs('owner');
    await confirmCount(c.id); // already confirmed: returned unchanged
    expect((await acct.server.__eventsForTests()).filter((e) => e.type === 'count' && e.payload.countSessionId === c.id)).toHaveLength(1);
    const d = await attendantCountOnServer(2);
    await signInAs('manager');
    expect(await returnCount(d.id, 'Shelf 3 was not counted')).toMatchObject({ status: 'returned', returnReason: 'Shelf 3 was not counted' });
    await expect(confirmCount(d.id)).rejects.toMatchObject({ status: 409 });
    await signInAs('attendant');
    expect((await listCounts()).find((x) => x.id === d.id)).toMatchObject({ state: 'returned', returnReason: 'Shelf 3 was not counted' });
    expect(await stockOf(d.productId)).toBe(c.countedBase); // unchanged by the returned count
  });
});

describe('DEF-028 shared phone and identity: nothing is submitted under someone else\'s identity', () => {
  it.fails('AUD-COUNT-06 an attendant\'s count still on the phone is "held" for a manager signed in next: visible, not confirmable, never sent by them', async () => {
    const amaka = await signInAs('attendant');
    const c = await finishedCount(5);
    setNetworkSim({ offline: true });
    await sendCountForReview(c.id);
    await signOut('keep');
    setNetworkSim({ offline: false });
    await signInAs('manager');
    expect((await listCounts()).find((x) => x.id === c.id)).toMatchObject({ state: 'held', countedBy: { id: amaka.user.id }, canConfirm: false });
    await expect(confirmCount(c.id)).rejects.toBeInstanceOf(CountPermissionError);
    await syncNow();
    expect((await acct.client.listCountReviews()).some((r) => r.id === c.id)).toBe(false); // not sent under the manager
    await signIn(await loginAs('attendant'));
    await syncNow();
    await signInAs('manager');
    expect((await acct.client.listCountReviews()).find((r) => r.id === c.id)).toMatchObject({ countedBy: { id: amaka.user.id }, status: 'awaiting_confirmation' });
  });

  it.fails('AUD-COUNT-07 the server refuses a count for review sent by someone other than the counter', async () => {
    const amaka = await loginAs('attendant');
    const tunde = await signInAs('manager');
    const forged: CountReviewRequest = {
      id: uid('count'), businessId: tunde.business.id, countedByUserId: amaka.user.id, deviceId: 'x', scope: 'partial',
      startedAt: new Date().toISOString(), submittedAt: new Date().toISOString(), lines: [],
    };
    await expect(acct.client.applyMutation(uid('m'), { kind: 'count.submit_for_review', review: forged })).rejects.toMatchObject({ status: 403, code: 'user_mismatch' });
  });
});

describe('DEF-028 shop isolation', () => {
  it.fails('AUD-COUNT-08 another shop\'s owner can neither see nor confirm this shop\'s counts', async () => {
    const c = await attendantCountOnServer();
    const other = await acct.client.register({ registrationCode: 'PILOT-CODE', ownerName: 'Bola', email: `${uid('bola')}@example.test`, password: 'bola-password', businessName: `Bola ${uid('b')}`, currency: 'NGN', timezone: 'Africa/Lagos' });
    await signIn(other);
    expect(await listCounts()).toEqual([]);
    expect(await acct.client.listCountReviews()).toEqual([]);
    await expect(acct.client.getCountReview(c.id)).rejects.toMatchObject({ status: 404 });
    await expect(acct.client.confirmCountReview(c.id, { deviceId: deviceId(), confirmedAt: new Date().toISOString() })).rejects.toMatchObject({ status: 404 });
  });
});
