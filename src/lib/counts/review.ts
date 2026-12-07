import type { CountReview, CountReviewLine, CountStaleReason } from '../api/contract';

/**
 * STOCK COUNT REVIEW: SERVICE LAYER (DEF-028, FE-13). INTERFACE ONLY: not built yet.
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
 *
 * The approach and acceptance criteria are in docs/FRONTEND_REMEDIATION_PLAN.md (DEF-028). The regression tests
 * (tests/audit/count-review.test.ts) are expected failures until this module is implemented and approved.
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
  returnReason?: string;
  submittedAt?: string;
  lines: CountReviewLine[];
  /** true only for an owner or manager, only once the count is on the server and awaiting confirmation */
  canConfirm: boolean;
  /** the server says stock moved since counting (or the count is old): confirming needs explicit acknowledgement */
  stale?: boolean;
  staleReasons?: CountStaleReason[];
  /** from the server's central setting; the phone has no threshold of its own */
  staleThresholdHours?: number;
}

/** Refused by the service layer (before any network call): wrong role, someone else's count, or not on the server yet. */
export class CountPermissionError extends Error {}

class NotBuiltError extends Error {
  constructor() { super('Stock count review (DEF-028) is not built yet.'); }
}

/**
 * Queue the signed-in person's OWN finished count for review (any role), or send their own held one. Stock is not
 * changed. Anyone else's count is refused (CountPermissionError): authorship is never transferred.
 */
export async function sendCountForReview(countSessionId: string): Promise<void> {
  void countSessionId;
  throw new NotBuiltError();
}

/** The counts the signed-in person may see: owner/manager the shop's; attendant their own only. */
export async function listCounts(): Promise<CountReviewItem[]> {
  throw new NotBuiltError();
}

/**
 * Owner/manager: confirm a count that is on the server and awaiting confirmation. A stale count (stock moved since
 * counting) is confirmed only with `acknowledgeChangesSinceCount: true`, sent after the person has seen the counting
 * date, the changes since and the warning, and confirmed explicitly.
 */
export async function confirmCount(id: string, opts: { acknowledgeChangesSinceCount?: boolean } = {}): Promise<CountReview> {
  void id; void opts;
  throw new NotBuiltError();
}

/** Owner/manager: send a count back with a reason. */
export async function returnCount(id: string, reason: string): Promise<CountReview> {
  void id; void reason;
  throw new NotBuiltError();
}
