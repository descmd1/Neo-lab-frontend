import { api } from '../api';
import type { DeviceAuditRecord, Session, StockEvent } from '../api/contract';
import { db, deviceId, type OutboxEntry } from '../db/local-db';
import { ensureDataBelongsTo, wipeCachedShopData } from '../sync/isolation';
import { uuid } from '../domain/ids';
import { enqueueMutation } from '../sync/actions';
import { cancelScheduledSync, syncNow } from '../sync/engine';
import { can, getRefreshStore, getSession, setSession } from './session';
import { releasePushForPersonChange } from '../push/push';

/**
 * ACCOUNTS ON A SHARED PHONE (Batch 2: FE-05.4, FE-04.5, FE-10.2).
 *
 *  - Cached shop data (products, stock, batches with cost, reports, catalogue, sale journal…) belongs to
 *    ONE person + shop + role. When that changes, it is wiped and pulled again, so one person's cached
 *    data (including cost) never shows in another person's session.
 *  - Unsent changes (the outbox) and the device audit trail are NEVER wiped by sign-out or switching.
 *    The sync engine only sends the signed-in person's own changes; anyone else's are held.
 *  - Throwing changes away needs an explicit choice, and leaves an audit record (on the phone, plus a
 *    copy queued for the server under the person who threw them away).
 */

export { ensureDataBelongsTo, wipeCachedShopData } from '../sync/isolation';

/** Sign someone in on this phone (login, sign-up, joining with a code, or switching person). */
export async function signIn(session: Session): Promise<{ wiped: boolean }> {
  cancelScheduledSync();
  // FE-15: notifications registered for the previous person are turned off first (while their session can
  // still tell the server), so their alerts never reach the next person on this phone.
  await releasePushForPersonChange(session.user.id).catch(() => undefined);
  const wiped = await ensureDataBelongsTo({ user: session.user, business: session.business });
  setSession(session);
  return { wiped };
}

const UNSENT: OutboxEntry['status'][] = ['pending', 'sending', 'rejected'];
const kindOf = (o: OutboxEntry) => (o.kind === 'event' ? o.event!.type : o.mutation!.kind);

export interface UnsentSummary { total: number; sending: number; byKind: Record<string, number> }

/** Changes of `userId` that the server doesn't have yet (waiting, being sent, or refused). */
export async function unsentSummary(userId: string): Promise<UnsentSummary> {
  const entries = (await db().outbox.where('userId').equals(userId).toArray()).filter((o) => UNSENT.includes(o.status));
  const byKind: Record<string, number> = {};
  for (const o of entries) byKind[kindOf(o)] = (byKind[kindOf(o)] ?? 0) + 1;
  return { total: entries.length, sending: entries.filter((o) => o.status === 'sending').length, byKind };
}

export interface HeldGroup { userId: string; name: string; total: number; byKind: Record<string, number> }

/** Unsent changes on this phone that belong to OTHER people of this shop (held, never sent by us). */
export async function heldForOthers(): Promise<HeldGroup[]> {
  const s = getSession();
  if (!s) return [];
  const entries = (await db().outbox.toArray()).filter((o) => o.userId !== s.user.id && UNSENT.includes(o.status) && (o.businessId ?? o.event?.businessId) === s.business.id);
  const names = new Map((await db().users.toArray()).map((u) => [u.id, u.name]));
  const groups = new Map<string, HeldGroup>();
  for (const o of entries) {
    const g = groups.get(o.userId) ?? { userId: o.userId, name: names.get(o.userId) ?? 'Someone', total: 0, byKind: {} };
    g.total += 1;
    g.byKind[kindOf(o)] = (g.byKind[kindOf(o)] ?? 0) + 1;
    groups.set(o.userId, g);
  }
  return [...groups.values()];
}

export class DiscardError extends Error {}

/**
 * Throw away `ofUserId`'s unsent changes on this phone, with an audit record.
 *  - Your own: anyone. Someone else's: owner or manager only.
 *  - Never while some of them are being sent right now (try again in a moment).
 * The audit record holds what was thrown away (type, product, quantity, unit, time) and never cost.
 */
export async function discardUnsent(opts: { ofUserId: string; ofUserName?: string }): Promise<DeviceAuditRecord> {
  const s = getSession();
  if (!s) throw new DiscardError('Not signed in');
  const own = opts.ofUserId === s.user.id;
  if (!own && !can(s.user.role, 'deleteRecords')) throw new DiscardError("Only the owner or a manager can throw away someone else's changes.");
  const d = db();
  return d.transaction('rw', [d.outbox, d.deviceAudit, d.products, d.journal], async () => {
    const mine = (await d.outbox.where('userId').equals(opts.ofUserId).toArray())
      .filter((o) => UNSENT.includes(o.status) && (o.businessId ?? o.event?.businessId) === s.business.id);
    if (mine.some((o) => o.status === 'sending')) throw new DiscardError('Some of these changes are being sent right now. Try again in a moment.');
    if (!mine.length) throw new DiscardError('There is nothing to throw away.');
    const products = new Map((await d.products.toArray()).map((p) => [p.id, p]));
    const counts: Record<string, number> = {};
    const items: DeviceAuditRecord['items'] = mine.map((o) => {
      counts[kindOf(o)] = (counts[kindOf(o)] ?? 0) + 1;
      if (o.kind === 'event') {
        const e = o.event as StockEvent;
        const p = products.get(e.productId);
        const unitId = 'unitId' in e.payload ? e.payload.unitId : undefined;
        const qty = 'qty' in e.payload ? e.payload.qty : e.type === 'count' ? e.payload.countedQty : e.type === 'adjustment' ? e.payload.qtyBaseDelta : undefined;
        return { kind: e.type, id: e.id, productName: p?.name, qty, unitName: p?.units.find((u) => u.id === unitId)?.name, occurredAt: e.occurredAt };
      }
      const m = o.mutation!;
      const name = m.kind === 'product.create' ? m.product.name : m.kind === 'products.createMany' ? m.products.map((p) => p.name).join(', ') : 'productId' in m ? products.get(m.productId)?.name : undefined;
      return { kind: m.kind, id: o.id, productName: name, occurredAt: o.createdAt };
    });
    const record: DeviceAuditRecord = {
      id: uuid(), at: new Date().toISOString(), deviceId: deviceId(), businessId: s.business.id, action: 'outbox.discard',
      byUserId: s.user.id, byUserName: s.user.name, byRole: s.user.role, ofUserId: opts.ofUserId, ofUserName: own ? s.user.name : opts.ofUserName,
      counts, items,
    };
    await d.deviceAudit.add(record);
    await d.outbox.bulkDelete(mine.map((o) => o.seq!));
    for (const o of mine) {
      if (o.mutation?.kind === 'product.create') await d.products.delete(o.mutation.productId); // optimistic product goes too
      if (o.mutation?.kind === 'products.createMany') await d.products.bulkDelete(o.mutation.products.map((p) => p.id));
      if (o.event?.type === 'sale') await d.journal.update(o.event.id, { voided: true });
    }
    await enqueueMutation({ kind: 'audit.record', record }); // reaches the server under the person who threw them away
    return record;
  });
}

export type SignOutChoice = 'none' | 'keep' | 'discard';

export class UnsentChangesError extends Error {
  constructor(public summary: UnsentSummary) { super(`${summary.total} changes are not sent yet`); }
}

/**
 * Sign out of this phone.
 *  - With unsent changes you must choose: 'keep' (stay on the phone, sent next time YOU sign in) or
 *    'discard' (thrown away, audit record kept). 'none' with unsent changes throws UnsentChangesError.
 *  - Revokes the server session (best effort), wipes cached shop data, keeps the outbox and audit trail.
 */
export async function signOut(choice: SignOutChoice = 'none'): Promise<void> {
  const s = getSession();
  if (!s) return;
  const summary = await unsentSummary(s.user.id);
  if (summary.total && choice === 'none') throw new UnsentChangesError(summary);
  if (summary.total && choice === 'discard') {
    await discardUnsent({ ofUserId: s.user.id });
    // Try to deliver the audit record now; if offline it stays queued for this person's next sign-in.
    await Promise.race([syncNow().catch(() => undefined), new Promise((r) => setTimeout(r, 4000))]);
  }
  // Revoke on the server (best effort, bounded), then END THE SESSION FIRST and only then wipe: if the app
  // is closed half-way, the person is already signed out, and any leftover cached data is wiped by the
  // ownership check at the next sign-in (ensureDataBelongsTo).
  await releasePushForPersonChange(null).catch(() => undefined); // FE-15: this phone stops receiving their alerts
  await Promise.race([api().logout().catch(() => undefined), new Promise((r) => setTimeout(r, 3000))]);
  cancelScheduledSync();
  setSession(null);
  await wipeCachedShopData();
}

/**
 * Real-backend builds only (start-up). A session left in this browser by the DEMO version (same site, before
 * production builds always used the real API) is never shown: it is signed out and its cached shop data
 * wiped. Unsent demo changes stay in the outbox, held under the demo person and never sent (they belong
 * to another shop and another person). Returns true if a demo session was found.
 */
export async function discardDemoSession(): Promise<boolean> {
  const token = getRefreshStore().get();
  if (!getSession() || !token?.startsWith('mock-refresh.')) return false;
  cancelScheduledSync();
  setSession(null);
  await wipeCachedShopData();
  return true;
}
