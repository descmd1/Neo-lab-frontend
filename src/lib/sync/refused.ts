import type { DeviceAuditRecord, ProductWithUnits, Unit } from '../api/contract';
import { getSession, type SessionProfile } from '../auth/session';
import { db, type OutboxEntry } from '../db/local-db';
import { toBase } from '../domain/units';
import { enqueueMutation } from './actions';
import { buildDiscardRecords, isDiscardRecord } from './discard-records';
import { requestSync } from './engine';
import { dependentsOf, productsCreatedBy } from './holds';

/**
 * WAYS OUT OF A REFUSED CHANGE (Sync screen). Nothing here happens without the person choosing it.
 *  - Change the name or code: updateProduct() in actions.ts.
 *  - Use the product the shop already has: planUseExisting() to show what will move, then moveToExistingProduct().
 *  - Throw it away: throwAwayList() to show everything that would be lost, then discardRejected().
 */

/** Removes entries from the phone and keeps the record of them (several if it is long), here and queued for the server. Call in a transaction. */
export async function dropWithRecord(s: SessionProfile, entries: OutboxEntry[], of: { id: string; name?: string }): Promise<DeviceAuditRecord[]> {
  const d = db();
  const records = buildDiscardRecords(s, entries, new Map((await d.products.toArray()).map((p) => [p.id, p])), of);
  await d.deviceAudit.bulkAdd(records);
  await d.outbox.bulkDelete(entries.map((o) => o.seq!));
  await d.products.bulkDelete(entries.flatMap(productsCreatedBy).map((p) => p.id)); // new products go with their creation
  for (const o of entries) if (o.event?.type === 'sale') await d.journal.update(o.event.id, { voided: true });
  for (const record of records) await enqueueMutation({ kind: 'audit.record', record });
  return records;
}

/** A refused change and, for a new product, everything recorded for it: they are thrown away together or not at all. */
export function throwAwayList(entry: OutboxEntry, outbox: OutboxEntry[]): OutboxEntry[] {
  return [entry, ...dependentsOf(productsCreatedBy(entry).map((p) => p.id), outbox).filter((o) => o.seq !== entry.seq)];
}

/** Throw away a refused change. The caller has shown throwAwayList() and the person confirmed. */
export async function discardRejected(seq: number): Promise<void> {
  const s = getSession();
  if (!s) throw new Error('Not signed in');
  const d = db();
  await d.transaction('rw', [d.outbox, d.deviceAudit, d.products, d.journal], async () => {
    const entry = await d.outbox.get(seq);
    if (entry?.status !== 'rejected') return;
    // The record of what was thrown away is the only copy: it can be sent again, never dropped.
    if (isDiscardRecord(entry)) throw new Error('This note is kept until the shop has it.');
    const list = throwAwayList(entry, await d.outbox.toArray());
    if (list.some((o) => o.userId !== s.user.id)) throw new Error("Some of these changes are someone else's.");
    if (list.some((o) => o.status === 'sending')) throw new Error('Some of these changes are being sent right now. Try again in a moment.');
    await dropWithRecord(s, list, { id: s.user.id, name: s.user.name });
  });
}

export type UseExistingPlan =
  | {
    ok: true;
    local: ProductWithUnits;
    existing: ProductWithUnits;
    /** sales, deliveries and so on that will be recorded for the existing product */
    move: OutboxEntry[];
    /** counts of the local product: never carried over, the person counts again */
    recount: OutboxEntry[];
    /** edits of the local product, and its creation: no longer needed */
    drop: OutboxEntry[];
    /** local unit id → the existing product's unit of the same size */
    units: Map<string, Unit>;
  }
  | { ok: false; reason: string };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Can what was recorded for a refused new product move to the product the shop already has? Only when every unit has
 * one of the same size there, and both keep stock in the same unit: "1" must mean the same amount on both sides.
 */
export async function planUseExisting(seq: number): Promise<UseExistingPlan> {
  const d = db();
  const no = (reason: string): UseExistingPlan => ({ ok: false, reason });
  const entry = await d.outbox.get(seq);
  const m = entry?.mutation;
  if (entry?.status !== 'rejected' || m?.kind !== 'product.create' || !entry.refusal?.existingProductId) return no('There is no matching product to use.');
  const existing = await d.products.get(entry.refusal.existingProductId);
  if (!existing || existing.deletedAt) return no('The other product is not on this phone yet. Sync, then try again.');
  const local = (await d.products.get(m.productId)) ?? m.product;

  const deps = dependentsOf([m.productId], await d.outbox.toArray());
  if (deps.some((o) => o.status === 'sending' || o.userId !== entry.userId)) return no('Some changes for this product cannot be moved right now.');
  if (deps.some((o) => o.mutation?.kind === 'count.submit_for_review' || o.mutation?.kind === 'po.upsert')) return no('A stock count or order that includes this product is waiting to be sent.');
  if ((await d.counts.where('status').equals('counting').toArray()).some((c) => c.productIds.includes(m.productId))) return no('This product is in a stock count. Finish or cancel the count first.');

  // Units the product had when it was created count too: an early sale may use one that was changed since.
  const mine = new Map([...m.product.units, ...local.units].map((u) => [u.id, u]));
  for (const o of deps) if (o.mutation?.kind === 'units.replace') for (const u of o.mutation.units) mine.set(u.id, u);
  const base = existing.units.find((u) => u.isBase);
  const units = new Map<string, Unit>();
  for (const u of mine.values()) {
    const sized = existing.units.filter((x) => x.factor === u.factor);
    const match = u.isBase ? (base && same(base.name, u.name) ? base : undefined) : sized.find((x) => same(x.name, u.name)) ?? sized[0];
    if (!match) return no(`The other product has no unit the same size as "${u.name}".`);
    units.set(u.id, match);
  }
  const events = deps.filter((o) => o.event);
  if (events.some((o) => 'unitId' in o.event!.payload && !units.has(o.event!.payload.unitId))) return no('A change uses a unit that no longer exists.');
  return {
    ok: true, local, existing, units,
    move: events.filter((o) => o.event!.type !== 'count'), recount: events.filter((o) => o.event!.type === 'count'),
    drop: [entry, ...deps.filter((o) => o.mutation)],
  };
}

/** Record everything waiting for the refused product against the shop's existing one. The person has confirmed the plan. */
export async function moveToExistingProduct(seq: number): Promise<void> {
  const s = getSession();
  if (!s) throw new Error('Not signed in');
  const d = db();
  await d.transaction('rw', [d.outbox, d.products, d.counts, d.journal, d.deviceAudit], async () => {
    const plan = await planUseExisting(seq); // worked out again: something may have changed since it was shown
    if (!plan.ok) throw new Error(plan.reason);
    const { existing, units } = plan;
    for (const o of plan.move) {
      const event = structuredClone(o.event!);
      event.productId = existing.id;
      let unitName: string | undefined;
      if ('unitId' in event.payload && 'qty' in event.payload) {
        const unit = units.get(event.payload.unitId)!;
        unitName = unit.name;
        event.payload.unitId = unit.id;
        event.payload.qtyBase = toBase(event.payload.qty, unit);
      }
      await d.outbox.update(o.seq!, { event, status: 'pending', lastError: undefined, refusal: undefined });
      if (event.type === 'sale') await d.journal.update(event.id, { productId: existing.id, productName: existing.name, unitName });
    }
    // The counts are not carried over, so they leave a record like anything else thrown away.
    if (plan.recount.length) await dropWithRecord(s, plan.recount, { id: s.user.id, name: s.user.name });
    await d.outbox.bulkDelete(plan.drop.map((o) => o.seq!));
    await d.products.delete(plan.local.id);
  });
  requestSync(0);
}
