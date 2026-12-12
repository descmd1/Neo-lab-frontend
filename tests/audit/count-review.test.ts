import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import type { CountReviewRequest, StockEvent } from '@/lib/api/contract';
import { setNetworkSim } from '@/lib/api/mock/network';
import { can, getSession, type Permission } from '@/lib/auth/session';
import { signIn, signOut } from '@/lib/auth/account';
import { confirmCount, CountPermissionError, listCounts, returnCount, sendCountForReview } from '@/lib/counts/review';
import { db, deviceId } from '@/lib/db/local-db';
import { recordSale, submitCount } from '@/lib/sync/actions';
import { pullChanges, syncNow } from '@/lib/sync/engine';
import { loadLocalView } from '@/lib/sync/local-stock';
import { acct, loginAs, phone, registerAccountSetup, signInAs, uid } from './account-helpers';

/**
 * DEF-028 (High): stock count review and confirmation. Owner's decision, 7 Dec 2026:
 *  - owners and managers can view and confirm counts made by others in the same shop;
 *  - attendants create and view their own counts, and cannot view or confirm anyone else's;
 *  - the counter's and the confirmer's identity are both kept;
 *  - permissions are enforced in the service layer and on the server, not only in the UI;
 *  - unsent changes are never submitted under another person's identity (shared-phone rule corrected 7 Dec 2026:
 *    a held count is visible to its counter and to owners/managers of the shop, never to another attendant or shop);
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
  it('AUD-COUNT-01 an attendant sends their count for review: "waiting to send" offline, then "awaiting confirmation"; stock unchanged', async () => {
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

  it('AUD-COUNT-02 an attendant cannot view or confirm anyone else\'s count, in the service layer or on the server', async () => {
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

  it('AUD-COUNT-03 an attendant cannot confirm their own count either (service layer, server), and submitCount refuses them', async () => {
    const c = await attendantCountOnServer();
    await expect(confirmCount(c.id)).rejects.toBeInstanceOf(CountPermissionError);
    await expect(acct.client.confirmCountReview(c.id, { deviceId: deviceId(), confirmedAt: new Date().toISOString() })).rejects.toMatchObject({ status: 403 });
    // The direct path (count events) is refused in the service layer too, not only hidden in the UI.
    const session = (await db().counts.get(c.id))!;
    await expect(submitCount(session)).rejects.toBeInstanceOf(CountPermissionError);
  });
});

describe('DEF-028 owners and managers: view and confirm others\' counts in the same shop; both identities kept', () => {
  it.each(['manager', 'owner'] as const)('AUD-COUNT-04 a %s sees the attendant\'s count and confirms it: stock set, counter and confirmer both recorded', async (role) => {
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

  it('AUD-COUNT-05 confirming twice writes stock once; a returned count can\'t be confirmed and leaves stock alone', async () => {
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

/** Amaka (attendant) counts and sends for review while offline, then signs out keeping it: the count is HELD on the phone. */
async function heldCountFromAmaka(countedQty = 5) {
  const amaka = await signInAs('attendant');
  const c = await finishedCount(countedQty);
  setNetworkSim({ offline: true });
  await sendCountForReview(c.id);
  await signOut('keep');
  setNetworkSim({ offline: false });
  return { ...c, amaka };
}

/** A second attendant of the demo shop (invited by the owner), not signed in. */
async function secondAttendant() {
  await signInAs('owner');
  const invite = await acct.client.createInvite('attendant', 'Kemi');
  const kemi = await acct.client.acceptInvite({ code: invite.code, displayName: 'Kemi', phone: phone(), password: 'kemi-password' });
  await signOut('keep');
  return kemi;
}

/** The queued review entries on this phone for a count (whoever is signed in). */
const queuedReviews = async (countId: string) =>
  (await db().outbox.toArray()).filter((o) => o.mutation?.kind === 'count.submit_for_review' && o.mutation.review.id === countId);

/** Is the count on the server? Asked as the demo shop's owner (who may see all of the shop's counts). */
async function onServer(countId: string) {
  const owner = await loginAs('owner');
  const before = getSession();
  await signIn(owner);
  const found = (await acct.client.listCountReviews()).find((r) => r.id === countId);
  if (before) await signIn(await loginAs(before.user.role)); // put the phone back as it was (demo people only)
  return found;
}

describe('DEF-028 shared phone: a held (unsent) count, owner\'s correction of 7 Dec 2026', () => {
  it('AUD-COUNT-06a the attendant who counted sees their own held count when they sign in again, and it is sent under their own identity', async () => {
    const c = await heldCountFromAmaka();
    await signIn(await loginAs('attendant')); // Amaka again
    expect((await listCounts()).find((x) => x.id === c.id)).toMatchObject({ state: 'waiting_to_send', countedBy: { id: c.amaka.user.id }, canConfirm: false });
    await sendCountForReview(c.id); // already queued: sending again is harmless, never a second copy
    expect(await queuedReviews(c.id)).toHaveLength(1);
    await syncNow();
    expect((await listCounts()).find((x) => x.id === c.id)).toMatchObject({ state: 'awaiting_confirmation', countedBy: { id: c.amaka.user.id } });
  });

  it('AUD-COUNT-06b a different attendant of the same shop cannot see the held count, nor send or confirm it', async () => {
    const kemi = await secondAttendant();
    const c = await heldCountFromAmaka();
    await signIn(kemi);
    expect((await listCounts()).some((x) => x.id === c.id)).toBe(false); // not listed at all
    await expect(sendCountForReview(c.id)).rejects.toBeInstanceOf(CountPermissionError);
    await expect(confirmCount(c.id)).rejects.toBeInstanceOf(CountPermissionError);
    await syncNow();
    expect(await onServer(c.id)).toBeUndefined();
  });

  it.each(['manager', 'owner'] as const)('AUD-COUNT-06c a %s of the same shop sees that the count is held (and by whom), but cannot send or confirm it until the attendant submits it', async (role) => {
    const c = await heldCountFromAmaka();
    await signInAs(role);
    expect((await listCounts()).find((x) => x.id === c.id)).toMatchObject({ state: 'held', countedBy: { id: c.amaka.user.id, name: 'Amaka' }, canConfirm: false });
    await expect(sendCountForReview(c.id)).rejects.toBeInstanceOf(CountPermissionError);
    await expect(confirmCount(c.id)).rejects.toBeInstanceOf(CountPermissionError);
    await syncNow(); // the manager's own sync does not carry it
    expect((await acct.client.listCountReviews()).some((r) => r.id === c.id)).toBe(false);
    // Once Amaka has submitted it, it can be confirmed.
    await signIn(await loginAs('attendant'));
    await syncNow();
    await signInAs(role);
    expect((await listCounts()).find((x) => x.id === c.id)).toMatchObject({ state: 'awaiting_confirmation', canConfirm: true });
  });

  it('AUD-COUNT-06d someone from another shop, signed in on that phone, cannot see or act on the held count; nothing reaches either shop\'s server', async () => {
    const c = await heldCountFromAmaka();
    const bola = await acct.client.register({ registrationCode: 'PILOT-CODE', ownerName: 'Bola', email: `${uid('bola')}@example.test`, password: 'bola-password', businessName: `Bola ${uid('b')}`, currency: 'NGN', timezone: 'Africa/Lagos' });
    await signIn(bola);
    expect(await listCounts()).toEqual([]);
    await expect(sendCountForReview(c.id)).rejects.toBeInstanceOf(CountPermissionError);
    await expect(confirmCount(c.id)).rejects.toBeInstanceOf(CountPermissionError);
    await syncNow();
    expect(await acct.client.listCountReviews()).toEqual([]); // Bola's shop
    expect(await onServer(c.id)).toBeUndefined(); // and not in the demo shop either
  });

  it('AUD-COUNT-06e authorship is never transferred: the queued entry keeps the counter, and the server shows the attendant as the counter', async () => {
    const kemi = await secondAttendant();
    const c = await heldCountFromAmaka();
    const author = async () => (await queuedReviews(c.id)).map((o) => [o.userId, o.mutation?.kind === 'count.submit_for_review' ? o.mutation.review.countedByUserId : null]);
    expect(await author()).toEqual([[c.amaka.user.id, c.amaka.user.id]]);
    for (const next of [() => signInAs('manager'), () => signIn(kemi), () => signInAs('owner')]) {
      await next();
      await sendCountForReview(c.id).catch(() => undefined); // refused for everyone but Amaka
      await syncNow();
      expect(await author()).toEqual([[c.amaka.user.id, c.amaka.user.id]]); // unchanged, never re-queued under them
    }
    await signIn(await loginAs('attendant'));
    await syncNow();
    expect(await onServer(c.id)).toMatchObject({ countedBy: { id: c.amaka.user.id } });
    await signInAs('manager');
    const review = await confirmCount(c.id);
    expect(review).toMatchObject({ countedBy: { id: c.amaka.user.id }, confirmedBy: { name: 'Tunde' } });
  });
});

describe('DEF-028 identity on the server', () => {
  it('AUD-COUNT-07 the server refuses a count for review sent by someone other than the counter', async () => {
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
  it('AUD-COUNT-08 another shop\'s owner can neither see nor confirm this shop\'s counts', async () => {
    const c = await attendantCountOnServer();
    const other = await acct.client.register({ registrationCode: 'PILOT-CODE', ownerName: 'Bola', email: `${uid('bola')}@example.test`, password: 'bola-password', businessName: `Bola ${uid('b')}`, currency: 'NGN', timezone: 'Africa/Lagos' });
    await signIn(other);
    expect(await listCounts()).toEqual([]);
    expect(await acct.client.listCountReviews()).toEqual([]);
    await expect(acct.client.getCountReview(c.id)).rejects.toMatchObject({ status: 404 });
    await expect(acct.client.confirmCountReview(c.id, { deviceId: deviceId(), confirmedAt: new Date().toISOString() })).rejects.toMatchObject({ status: 404 });
  });
});

describe('DEF-028 contract agreed with the backend (7 Dec 2026)', () => {
  it('AUD-COUNT-09 quantities travel as exact decimal strings (D-055): sent as strings, read back unchanged', async () => {
    const amaka = await signInAs('attendant');
    await pullChanges();
    const view = await loadLocalView();
    const product = view.products[0];
    const unit = product.units.find((u) => u.factor === 1) ?? product.units[0];
    const now = new Date().toISOString();
    const id = uid('count');
    await db().counts.put({
      id, scope: 'partial', status: 'counting', startedAt: now, userId: amaka.user.id, productIds: [product.id], label: 'Decimals',
      lines: { [product.id]: { productId: product.id, unitId: unit.id, qty: 0.125, countedBase: 0.125, countedAt: now, expectedBase: 1000000 } },
    });
    setNetworkSim({ offline: true });
    await sendCountForReview(id);
    const queued = (await queuedReviews(id))[0]!;
    const line = queued.mutation?.kind === 'count.submit_for_review' ? queued.mutation.review.lines[0] : undefined;
    expect(line).toMatchObject({ countedQty: '0.125', countedBase: '0.125', expectedBase: '1000000' });
    setNetworkSim({ offline: false });
    await syncNow();
    expect((await acct.client.getCountReview(id)).lines[0]).toMatchObject({ countedQty: '0.125', countedBase: '0.125' });
  });

  it('AUD-ROLE-06 the phone knows count.request_review (all roles) next to the unchanged count.submit, and the demo backend matches the real one for attendants', async () => {
    const attendant = await loginAs('attendant');
    expect(attendant.permissions).toEqual(['sale.record', 'stock.spoilage', 'count.enter', 'count.request_review']);
    for (const role of ['owner', 'manager', 'attendant'] as const) {
      expect(can(role, 'requestCountReview' as Permission)).toBe(true);
    }
    expect(can('attendant', 'submitCount')).toBe(false);
    expect(can('manager', 'submitCount')).toBe(true);
  });
});

describe('DEF-028 old (stale) counts: owner\'s decision of 7 Dec 2026', () => {
  it('AUD-COUNT-10 a count with sales since counting is stale: changes shown, refused without explicit acknowledgement, both times kept', async () => {
    const c = await attendantCountOnServer(7);
    await signInAs('manager');
    await pullChanges();
    const view = await loadLocalView();
    const product = view.products.find((p) => p.id === c.productId)!;
    await recordSale(product, product.units.find((u) => u.factor === 1) ?? product.units[0], 1); // after the count
    await syncNow();
    const item = (await listCounts()).find((x) => x.id === c.id)!;
    expect(item).toMatchObject({ state: 'awaiting_confirmation', stale: true, staleReasons: ['stock_movement_detected'] });
    expect(typeof item.staleThresholdHours).toBe('number'); // the server's central value; the phone has none of its own
    expect(item.lines[0].changesSinceCount).toMatchObject({ salesBase: '1', movementCount: 1 });
    await expect(confirmCount(c.id)).rejects.toMatchObject({ status: 409, code: 'stale_count_unacknowledged' });
    const review = await confirmCount(c.id, { acknowledgeChangesSinceCount: true });
    expect(review.status).toBe('confirmed');
    expect(review.lines[0].countedAt).not.toBe(review.confirmedAt); // counting time and confirmation time kept apart
    expect(Date.parse(review.confirmedAt!)).toBeGreaterThan(Date.parse(review.lines[0].countedAt));
  });
});

describe('DEF-028 stale counts by age (owner\'s policy, 7 Dec 2026)', () => {
  it('AUD-COUNT-10b a count older than the server\'s threshold is stale for its age alone, reported as a separate reason', async () => {
    const amaka = await signInAs('attendant');
    await pullChanges();
    const view = await loadLocalView();
    const longAgo = new Date(Date.now() - 7 * 86_400_000).toISOString(); // well past any threshold
    // A product with no stock movement on the server since `longAgo`, so age is the only reason the count is stale.
    // (The demo shop's history depends on the current time, so it is picked from the server's events, not by name.)
    const events = await acct.server.__eventsForTests();
    const product = view.products.find((p) => !events.some((e) => e.productId === p.id && Date.parse(e.occurredAt) > Date.parse(longAgo)));
    if (!product) throw new Error('Test setup: the demo shop has no product without stock movement in the last 7 days.');
    const unit = product.units.find((u) => u.factor === 1) ?? product.units[0];
    const id = uid('count');
    await db().counts.put({
      id, scope: 'partial', status: 'counting', startedAt: longAgo, userId: amaka.user.id, productIds: [product.id], label: 'Old',
      lines: { [product.id]: { productId: product.id, unitId: unit.id, qty: 4, countedBase: 4 * unit.factor, countedAt: longAgo, expectedBase: 0 } },
    });
    await sendCountForReview(id);
    await syncNow();
    await signInAs('owner');
    const item = (await listCounts()).find((x) => x.id === id)!;
    expect(item.stale).toBe(true);
    expect(item.staleReasons).toContain('age_threshold_exceeded');
    expect(item.staleReasons).not.toContain('stock_movement_detected');
    await expect(confirmCount(id)).rejects.toMatchObject({ status: 409, code: 'stale_count_unacknowledged' });
    expect((await confirmCount(id, { acknowledgeChangesSinceCount: true })).status).toBe('confirmed');
  });
});
