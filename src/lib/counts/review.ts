import { api } from '../api';
import { NetworkError, SessionExpiredError, type CountReview, type CountReviewLine, type CountReviewRequest, type CountStaleReason } from '../api/contract';
import { can, getSession } from '../auth/session';
import { db, deviceId, type CountSession, type OutboxEntry } from '../db/local-db';
import { toDecimalString } from '../domain/decimal';
import { enqueueMutation } from '../sync/actions';
import { requestSync } from '../sync/engine';
import { CountPermissionError } from './errors';

export { CountPermissionError } from './errors';

/**
 * STOCK COUNT REVIEW: SERVICE LAYER (DEF-028, FE-13).
 *
 * Owner's decision (7 Dec 2026), enforced HERE (not only in the screens) and again by the server:
 *  - Owners and managers can view and confirm counts made by other people in the same shop.
 *  - Attendants can create and view their own counts, and cannot view or confirm anyone else's
 *    (nor confirm their own: D-012 gives them no count.submit).
 *  - The counter's identity and the confirmer's identity are both kept.
 *  - Unsent changes are never submitted under another person's identity: a count sent for review is queued
 *    under the person who counted, and is HELD on a shared phone while someone else is signed in. Only the counter
 *    can send it. A held count is shown to the counter (as waiting_to_send) and to an owner or manager of the
 *    same shop (as held, read-only); never to another attendant or to anyone from another shop.
 *  - Every state is explicit (CountReviewState below).
 *  - Staleness is the server's call: the phone shows `stale`, `staleReasons` and `staleThresholdHours` and never
 *    keeps a threshold of its own.
 *
 * The approach and acceptance criteria are in docs/FRONTEND_REMEDIATION_PLAN.md §10 (DEF-028).
 */

/**
 * What the signed-in person sees for a count:
 *  - draft                 being counted on this phone (local only)
 *  - waiting_to_send       sent for review by the person signed in, still in this phone's outbox; they can send it
 *  - held                  (owner/manager view only) sent for review by someone else of this shop on this phone,
 *                          not yet sent: only that person can send it; nobody can confirm it yet
 *  - awaiting_confirmation on the server, waiting for an owner or manager
 *  - confirmed             confirmed (who and when are shown); stock was set
 *  - returned              sent back by an owner or manager, with a reason; stock unchanged
 */
export type CountReviewState = 'draft' | 'waiting_to_send' | 'held' | 'awaiting_confirmation' | 'confirmed' | 'returned';

export interface CountReviewItem {
  id: string;
  state: CountReviewState;
  countedBy: { id: string; name: string };
  confirmedBy?: { id: string; name: string };
  confirmedAt?: string;
  returnedBy?: { id: string; name: string };
  returnedAt?: string;
  returnReason?: string;
  startedAt?: string;
  submittedAt?: string;
  label?: string;
  lines: CountReviewLine[];
  /** true only for an owner or manager, only once the count is on the server and awaiting confirmation */
  canConfirm: boolean;
  /** the server says stock moved since counting (or the count is old): confirming needs explicit acknowledgement */
  stale?: boolean;
  staleReasons?: CountStaleReason[];
  /** from the server's central setting; the phone has no threshold of its own */
  staleThresholdHours?: number;
}

/** Outbox entries that have not reached the server yet. */
const UNSENT: OutboxEntry['status'][] = ['pending', 'sending', 'rejected'];

type ReviewEntry = OutboxEntry & { mutation: { kind: 'count.submit_for_review'; review: CountReviewRequest } };
const isReviewEntry = (o: OutboxEntry): o is ReviewEntry => o.kind === 'mutation' && o.mutation?.kind === 'count.submit_for_review';

async function queuedReviewEntries(countId?: string): Promise<ReviewEntry[]> {
  return (await db().outbox.where('kind').equals('mutation').toArray())
    .filter(isReviewEntry)
    .filter((o) => countId === undefined || o.mutation.review.id === countId);
}

function signedIn() {
  const s = getSession();
  if (!s) throw new CountPermissionError('Not signed in.');
  return s;
}

/** The phone's count as the API's request: quantities as exact decimal strings (D-055). */
function toRequest(c: CountSession, businessId: string, submittedAt: string): CountReviewRequest {
  return {
    id: c.id, businessId, countedByUserId: c.userId, deviceId: deviceId(), scope: c.scope, label: c.label,
    startedAt: c.startedAt, submittedAt, lines: localLines(c),
  };
}

function localLines(c: CountSession): CountReviewLine[] {
  return Object.values(c.lines).map((l) => ({
    productId: l.productId, unitId: l.unitId, countedQty: toDecimalString(l.qty), countedBase: toDecimalString(l.countedBase),
    expectedBase: toDecimalString(l.expectedBase), countedAt: l.countedAt,
  }));
}

/**
 * Queue the signed-in person's OWN finished count for review (any role with `count.request_review`), or send their
 * own held one. Stock is not changed. Anyone else's count is refused (CountPermissionError): authorship is never
 * transferred. Sending an already-queued count again never makes a second copy.
 */
export async function sendCountForReview(countSessionId: string): Promise<void> {
  const s = signedIn();
  const d = db();
  const count = await d.counts.get(countSessionId);
  const queued = await queuedReviewEntries(countSessionId);
  const counterId = count?.userId ?? queued[0]?.userId;
  if (!counterId) throw new CountPermissionError('This count is not on this phone.');
  // Only the person who counted may send it: never re-queued or sent under anyone else.
  if (counterId !== s.user.id || queued.some((o) => o.userId !== s.user.id)) {
    throw new CountPermissionError('Only the person who made this count can send it for review.');
  }
  if (!can(s.user.role, 'requestCountReview')) throw new CountPermissionError('You cannot send counts for review.');

  if (queued.length || count?.sentForReviewAt) {
    // Already sent for review: send what is waiting (a refused one is tried again), never a second copy.
    const refused = queued.filter((o) => o.status === 'rejected');
    if (refused.length) await d.outbox.bulkUpdate(refused.map((o) => ({ key: o.seq!, changes: { status: 'pending' as const, lastError: undefined } })));
    requestSync(0);
    return;
  }
  if (!count || count.status !== 'counting') throw new Error('Only a count still in progress on this phone can be sent for review.');
  if (!Object.keys(count.lines).length) throw new Error('Count at least one item before sending it for review.');

  const now = new Date().toISOString();
  await d.transaction('rw', d.outbox, d.counts, async () => {
    await enqueueMutation({ kind: 'count.submit_for_review', review: toRequest(count, s.business.id, now) });
    await d.counts.update(count.id, { status: 'submitted', submittedAt: now, sentForReviewAt: now, userName: s.user.name, businessId: s.business.id });
  });
}

/** The server's reviews, or null when the server cannot be reached (offline, or signed out of the server). */
async function serverReviews(): Promise<CountReview[] | null> {
  try {
    return await api().listCountReviews();
  } catch (e) {
    if (e instanceof NetworkError || e instanceof SessionExpiredError) return null;
    throw e;
  }
}

function fromServer(r: CountReview, mayConfirm: boolean): CountReviewItem {
  return {
    id: r.id, state: r.status, countedBy: r.countedBy, confirmedBy: r.confirmedBy, confirmedAt: r.confirmedAt,
    returnedBy: r.returnedBy, returnedAt: r.returnedAt, returnReason: r.returnReason, startedAt: r.startedAt,
    submittedAt: r.submittedAt, label: r.label, lines: r.lines,
    canConfirm: mayConfirm && r.status === 'awaiting_confirmation',
    stale: r.stale, staleReasons: r.staleReasons, staleThresholdHours: r.staleThresholdHours,
  };
}

/**
 * The counts the signed-in person may see: owner/manager the shop's (plus counts held on this phone, read-only);
 * attendant their own only. Works offline with what is on the phone.
 */
export async function listCounts(): Promise<CountReviewItem[]> {
  const s = getSession();
  if (!s) return [];
  const me = s.user.id;
  const reviewer = can(s.user.role, 'submitCount');
  const d = db();
  const names = new Map((await d.users.toArray()).map((u) => [u.id, u.name]));
  const counts = new Map((await d.counts.toArray()).map((c) => [c.id, c]));
  const items = new Map<string, CountReviewItem>();

  // 1. Drafts: the signed-in person's own counts in progress.
  for (const c of counts.values()) {
    if (c.status !== 'counting' || c.userId !== me) continue;
    items.set(c.id, { id: c.id, state: 'draft', countedBy: { id: me, name: s.user.name }, startedAt: c.startedAt, label: c.label, lines: localLines(c), canConfirm: false });
  }

  // 2. Sent for review on this phone but not on the server yet: the counter's own, or (owner/manager) held.
  for (const o of await queuedReviewEntries()) {
    if (!UNSENT.includes(o.status)) continue;
    const r = o.mutation.review;
    if ((o.businessId ?? r.businessId) !== s.business.id) continue; // another shop's: never shown
    const own = o.userId === me;
    if (!own && !reviewer) continue; // another attendant's held count: not listed at all
    const name = own ? s.user.name : counts.get(r.id)?.userName ?? names.get(o.userId) ?? 'Someone';
    items.set(r.id, {
      id: r.id, state: own ? 'waiting_to_send' : 'held', countedBy: { id: o.userId, name },
      startedAt: r.startedAt, submittedAt: r.submittedAt, label: r.label, lines: r.lines, canConfirm: false,
    });
  }

  // 3. The server's reviews (authoritative once there). Filtered here too, not only by the server.
  const fromApi = await serverReviews();
  for (const r of fromApi ?? []) {
    if (r.businessId !== s.business.id) continue;
    if (!reviewer && r.countedBy.id !== me) continue;
    items.set(r.id, fromServer(r, reviewer));
  }

  // 4. Offline: own counts sent earlier and already on the server keep showing (state as last known: awaiting).
  if (!fromApi) {
    for (const c of counts.values()) {
      if (!c.sentForReviewAt || items.has(c.id) || c.userId !== me || (c.businessId && c.businessId !== s.business.id)) continue;
      items.set(c.id, { id: c.id, state: 'awaiting_confirmation', countedBy: { id: me, name: s.user.name }, startedAt: c.startedAt, submittedAt: c.submittedAt, label: c.label, lines: localLines(c), canConfirm: false });
    }
  }

  const when = (i: CountReviewItem) => i.submittedAt ?? i.startedAt ?? '';
  return [...items.values()].sort((a, b) => (when(a) < when(b) ? 1 : -1));
}

/** Refuse before any network call: wrong role, or a count that is not on the server yet. */
async function assertReviewable(id: string, action: 'confirm' | 'return'): Promise<void> {
  const s = signedIn();
  if (!can(s.user.role, 'submitCount')) throw new CountPermissionError(`Only an owner or manager can ${action} a count.`);
  const unsent = (await queuedReviewEntries(id)).some((o) => UNSENT.includes(o.status));
  const draft = (await db().counts.get(id))?.status === 'counting';
  if (unsent || draft) throw new CountPermissionError(`This count has not been sent by the person who made it yet, so it cannot be ${action === 'confirm' ? 'confirmed' : 'returned'}.`);
}

/**
 * Owner/manager: confirm a count that is on the server and awaiting confirmation. A stale count is confirmed only
 * with `acknowledgeChangesSinceCount: true`, sent after the person has seen the counting date, the changes since and
 * the warning, and confirmed explicitly (the server refuses otherwise: 409 `stale_count_unacknowledged`).
 */
export async function confirmCount(id: string, opts: { acknowledgeChangesSinceCount?: boolean } = {}): Promise<CountReview> {
  await assertReviewable(id, 'confirm');
  const review = await api().confirmCountReview(id, {
    ...(opts.acknowledgeChangesSinceCount ? { acknowledgeChangesSinceCount: true } : {}),
    deviceId: deviceId(), confirmedAt: new Date().toISOString(),
  });
  requestSync(0); // pull the stock the confirmation set
  return review;
}

/** Owner/manager: send a count back with a reason. Stock is not changed. */
export async function returnCount(id: string, reason: string): Promise<CountReview> {
  await assertReviewable(id, 'return');
  const why = reason.trim();
  if (!why) throw new Error('Say why the count is being sent back.');
  return api().returnCountReview(id, { reason: why });
}
