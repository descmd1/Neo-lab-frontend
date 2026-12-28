import type {
  AdjustmentReason, Mutation, ProductPatch, ProductWithUnits, PurchaseOrder, SaleEvent, SpoilageReason, StockEvent, Supplier, Unit,
} from '../api/contract';
import { PRODUCTS_BULK_MAX } from '../api/contract';
import { can, getSession } from '../auth/session';
import { CountPermissionError } from '../counts/errors';
import { db, deviceId, type CountSession } from '../db/local-db';
import { uuid } from '../domain/ids';
import { round4, toBase } from '../domain/units';
import { rebuildRecord } from './discard-records';
import { requestSync } from './engine';
import { productsCreatedBy } from './holds';

/**
 * WRITE API for every screen (FE-04). Each call appends to the outbox and returns immediately —
 * works with no connection. Pascal's screens (stock-in FE-11, spoilage FE-12, products FE-06)
 * call these too; nobody writes to the server directly.
 */

type Draft<T extends StockEvent> = Pick<T, 'type' | 'productId' | 'payload'> & { occurredAt?: string };

function envelope<T extends StockEvent>(draft: Draft<T>): T {
  const s = getSession();
  if (!s) throw new Error('Not signed in');
  return {
    id: uuid(),
    businessId: s.business.id,
    deviceId: deviceId(),
    userId: s.user.id,
    occurredAt: draft.occurredAt ?? new Date().toISOString(),
    ...draft,
  } as T;
}

async function enqueueEvents(events: StockEvent[]): Promise<void> {
  const now = new Date().toISOString();
  // FE-04.5: the entry belongs to whoever made the event (event.userId comes from the signed-in person).
  await db().outbox.bulkAdd(events.map((event) => ({ id: event.id, kind: 'event' as const, status: 'pending' as const, createdAt: now, attempts: 0, event, userId: event.userId, businessId: event.businessId })));
  requestSync();
}

/** Queue a non-event change, owned by the person signed in now (FE-04.5). Exported for the shared-phone audit record. */
export async function enqueueMutation(mutation: Mutation): Promise<string> {
  const s = getSession();
  if (!s) throw new Error('Not signed in');
  const id = uuid();
  await db().outbox.add({ id, kind: 'mutation', status: 'pending', createdAt: new Date().toISOString(), attempts: 0, mutation, userId: s.user.id, businessId: s.business.id });
  requestSync();
  return id;
}

// ---------- stock events ----------

export async function recordSale(product: ProductWithUnits, unit: Unit, qty: number): Promise<StockEvent> {
  if (!(qty > 0)) throw new Error('Quantity must be above 0');
  if (unit.sellPriceMinor == null) throw new Error(`${unit.name} has no price`);
  const e = envelope<SaleEvent>({ type: 'sale', productId: product.id, payload: { unitId: unit.id, qty, qtyBase: toBase(qty, unit), unitPriceMinor: unit.sellPriceMinor, totalMinor: Math.round(unit.sellPriceMinor * qty) } });
  await enqueueEvents([e]);
  const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString();
  await db().journal.put({ id: e.id, productId: product.id, productName: product.name, unitName: unit.name, qty, totalMinor: e.payload.totalMinor, occurredAt: e.occurredAt });
  await db().journal.where('occurredAt').below(cutoff).delete();
  return e;
}

/**
 * Undo a sale (FE-04.2 / DEF-003).
 *  - 'removed': the sale never reached the server (still waiting on the phone, or refused by the
 *    server). It is deleted here and nothing is ever sent.
 *  - 'voided':  the sale is being sent, or the server already has it. A `sale_void` is queued, so the
 *    server ends up with the sale AND its cancellation. Never reports "removed" for a sale the
 *    server may have recorded.
 * The check and the delete happen in one IndexedDB transaction, and the sync engine claims entries
 * ('pending' → 'sending') in a transaction too, so the two can't interleave.
 */
export async function undoSale(saleEventId: string, productId: string): Promise<'removed' | 'voided'> {
  const d = db();
  const removed = await d.transaction('rw', d.outbox, async () => {
    const entry = await d.outbox.where('id').equals(saleEventId).first();
    if (entry && (entry.status === 'pending' || entry.status === 'rejected')) { await d.outbox.delete(entry.seq!); return true; }
    return false;
  });
  await d.journal.update(saleEventId, { voided: true });
  if (removed) return 'removed';
  await enqueueEvents([envelope({ type: 'sale_void', productId, payload: { saleEventId } })]);
  return 'voided';
}

/** What to tell the person after an undo. */
export function undoMessage(how: 'removed' | 'voided'): string {
  return how === 'removed' ? 'Sale undone.' : 'Sale undone. The cancellation will be sent with your next sync.';
}

export async function recordStockIn(args: { product: ProductWithUnits; unit: Unit; qty: number; costPerUnitMinor?: number; expiryDate?: string; supplierId?: string; purchaseOrderId?: string }): Promise<StockEvent> {
  const { product, unit, qty, costPerUnitMinor } = args;
  const e = envelope({
    type: 'stock_in', productId: product.id,
    payload: {
      batchId: uuid(), unitId: unit.id, qty, qtyBase: toBase(qty, unit), costPerUnitMinor,
      totalCostMinor: costPerUnitMinor != null ? Math.round(costPerUnitMinor * qty) : undefined,
      expiryDate: args.expiryDate || undefined, supplierId: args.supplierId, purchaseOrderId: args.purchaseOrderId,
    },
  });
  await enqueueEvents([e]);
  return e;
}

export async function recordSpoilage(product: ProductWithUnits, unit: Unit, qty: number, reason: SpoilageReason, note?: string): Promise<StockEvent> {
  const e = envelope({ type: 'spoilage', productId: product.id, payload: { unitId: unit.id, qty, qtyBase: toBase(qty, unit), reason, note } });
  await enqueueEvents([e]);
  return e;
}

export async function recordAdjustment(productId: string, qtyBaseDelta: number, reason: AdjustmentReason, note?: string): Promise<StockEvent> {
  const e = envelope({ type: 'adjustment', productId, payload: { qtyBaseDelta: round4(qtyBaseDelta), reason, note } });
  await enqueueEvents([e]);
  return e;
}

/**
 * FE-13: one `count` event per counted product, timed when that line was counted. This direct path sets stock, so
 * (DEF-028) it is for an owner or manager confirming THEIR OWN count only: attendants send theirs for review
 * (src/lib/counts/review.ts), and nobody confirms someone else's count here. Refused before anything is queued.
 */
export async function submitCount(session: CountSession): Promise<number> {
  const s = getSession();
  if (!s) throw new Error('Not signed in');
  if (!can(s.user.role, 'submitCount')) throw new CountPermissionError('Only an owner or manager can confirm a count. Send it for review instead.');
  if (session.userId !== s.user.id) throw new CountPermissionError("This count was made by someone else. It can only be confirmed after they send it for review.");
  const events = Object.values(session.lines).map((l) =>
    envelope({ type: 'count', productId: l.productId, occurredAt: l.countedAt, payload: { countSessionId: session.id, expectedBase: l.expectedBase, countedBase: l.countedBase, unitId: l.unitId, countedQty: l.qty } }),
  );
  const d = db();
  await d.transaction('rw', d.outbox, d.counts, async () => {
    await enqueueEvents(events);
    await d.counts.update(session.id, { status: 'submitted', submittedAt: new Date().toISOString() });
  });
  return events.length;
}

// ---------- catalogue / supplier mutations (optimistic) ----------

export async function replaceUnits(productId: string, units: Unit[]): Promise<void> {
  const d = db();
  await d.transaction('rw', d.products, d.outbox, async () => {
    await d.products.update(productId, { units, updatedAt: new Date().toISOString() });
    await enqueueMutation({ kind: 'units.replace', productId, units });
  });
}

/** FE-06/07: new product, usable straight away offline. Its id is generated on the phone. */
export async function createProduct(product: ProductWithUnits): Promise<void> {
  const d = db();
  await d.transaction('rw', d.products, d.outbox, async () => {
    await d.products.add(product);
    await enqueueMutation({ kind: 'product.create', productId: product.id, product });
  });
}

/**
 * FE-07.2 (DEF-011): several products in one go (catalogue picker), usable straight away offline. Sent as ONE
 * `products.createMany` change per PRODUCTS_BULK_MAX products (pending POST /products/bulk), not one per product.
 */
export async function createProducts(products: ProductWithUnits[]): Promise<void> {
  if (!products.length) return;
  const d = db();
  await d.transaction('rw', d.products, d.outbox, async () => {
    await d.products.bulkAdd(products);
    for (let i = 0; i < products.length; i += PRODUCTS_BULK_MAX) {
      await enqueueMutation({ kind: 'products.createMany', products: products.slice(i, i + PRODUCTS_BULK_MAX) });
    }
  });
}

/** The refused change that should have created this product, if the server refused it. */
async function refusedCreate(productId: string) {
  return (await db().outbox.where('status').equals('rejected').toArray()).find((o) => productsCreatedBy(o).some((p) => p.id === productId));
}

/** Soft delete: hidden everywhere; sales recorded for it on other phones are flagged by the server. */
export async function deleteProduct(productId: string): Promise<void> {
  const d = db();
  if (await refusedCreate(productId)) throw new Error('This product was never accepted. Open Sync to throw it away.');
  const now = new Date().toISOString();
  await d.transaction('rw', d.products, d.outbox, async () => {
    await d.products.update(productId, { deletedAt: now, updatedAt: now });
    await enqueueMutation({ kind: 'product.delete', productId });
  });
}

/**
 * Change a product's details. If the server refused to create it (say, the name is taken), nothing was stored there:
 * the change goes into the product being created, which is then sent again with the same product id, so the sales
 * held for it follow. A creation that may have reached the server is never altered; the edit is sent after it.
 */
export async function updateProduct(productId: string, patch: ProductPatch): Promise<void> {
  const d = db();
  await d.transaction('rw', d.products, d.outbox, async () => {
    await d.products.update(productId, { ...patch, updatedAt: new Date().toISOString() });
    const refused = await refusedCreate(productId);
    if (!refused) { await enqueueMutation({ kind: 'product.update', productId, patch }); return; }
    // Edits queued before the refusal go in too, or an older name would be sent after the new one.
    const queued = (await d.outbox.orderBy('seq').toArray()).filter((o) => o.mutation?.kind === 'product.update' && o.mutation.productId === productId);
    const all: ProductPatch = Object.assign({}, ...queued.map((o) => (o.mutation as { patch: ProductPatch }).patch), patch);
    const fix = (p: ProductWithUnits): ProductWithUnits => (p.id === productId ? { ...p, ...all, sku: (all.sku ?? p.sku) || undefined, photoUrl: (all.photoUrl ?? p.photoUrl) || undefined } : p);
    const m = refused.mutation!;
    const mutation: Mutation = m.kind === 'product.create' ? { ...m, product: fix(m.product) } : m.kind === 'products.createMany' ? { ...m, products: m.products.map(fix) } : m;
    await d.outbox.bulkDelete(queued.map((o) => o.seq!));
    await d.outbox.update(refused.seq!, { mutation, status: 'pending', lastError: undefined, refusal: undefined });
  });
  requestSync();
}

export async function upsertSupplier(s: Supplier): Promise<void> {
  const d = db();
  await d.transaction('rw', d.suppliers, d.outbox, async () => {
    await d.suppliers.put(s);
    await enqueueMutation({ kind: 'supplier.upsert', supplier: s });
  });
}

export async function upsertPurchaseOrder(po: PurchaseOrder): Promise<void> {
  const d = db();
  await d.transaction('rw', d.purchaseOrders, d.outbox, async () => {
    await d.purchaseOrders.put(po);
    await enqueueMutation({ kind: 'po.upsert', purchaseOrder: po });
  });
}

/** A refused change: try it again unchanged (e.g. after a role change). To throw it away, see refused.ts. */
export async function retryRejected(seq: number): Promise<void> {
  const d = db();
  await d.transaction('rw', d.outbox, d.products, d.deviceAudit, async () => {
    const entry = await d.outbox.get(seq);
    if (entry?.status !== 'rejected') return;
    if (entry.mutation?.kind === 'audit.record') {
      // Sending a refused discard record again unchanged cannot help: make it again, within the server's limits.
      const old = entry.mutation.record;
      const records = rebuildRecord(old);
      if (!records.length) return;
      await d.deviceAudit.delete(old.id);
      await d.deviceAudit.bulkAdd(records);
      await d.outbox.delete(seq);
      const { seq: _seq, lastError: _error, refusal: _refusal, ...rest } = entry;
      await d.outbox.bulkAdd(records.map((record) => ({ ...rest, id: uuid(), status: 'pending' as const, attempts: 0, mutation: { kind: 'audit.record' as const, record } })));
      return;
    }
    // Earlier versions of the app removed a refused product from the phone: put it back.
    for (const p of productsCreatedBy(entry)) if (!(await d.products.get(p.id))) await d.products.put(p);
    await d.outbox.update(seq, { status: 'pending', lastError: undefined, refusal: undefined });
  });
  requestSync(0);
}
