import type { ProductWithUnits } from '../api/contract';
import type { OutboxEntry } from '../db/local-db';

/**
 * WHICH QUEUED CHANGES MUST WAIT FOR A NEW PRODUCT.
 *
 * The server refuses a sale of a product it does not have. So everything recorded for a product created on this
 * phone is held, in order, until the server has accepted the product. Changes for other products carry on.
 */

/** The new products this queued change asks the server to create. */
export function productsCreatedBy(o: OutboxEntry): ProductWithUnits[] {
  if (o.mutation?.kind === 'product.create') return [o.mutation.product];
  if (o.mutation?.kind === 'products.createMany') return o.mutation.products;
  return [];
}

/** The products that must already exist on the server for this change to be accepted. */
export function productsNeededBy(o: OutboxEntry): string[] {
  if (o.event) return [o.event.productId];
  const m = o.mutation;
  switch (m?.kind) {
    case 'units.replace': case 'product.update': case 'product.delete': return [m.productId];
    case 'count.submit_for_review': return m.review.lines.map((l) => l.productId);
    case 'po.upsert': return m.purchaseOrder.lines.map((l) => l.productId);
    default: return [];
  }
}

/** Ids of new products the server has not accepted yet; with `refusedOnly`, just those it refused. */
export function unacceptedProducts(outbox: OutboxEntry[], opts: { refusedOnly?: boolean } = {}): Set<string> {
  return new Set(outbox
    .filter((o) => (opts.refusedOnly ? o.status === 'rejected' : o.status !== 'acked'))
    .flatMap((o) => productsCreatedBy(o).map((p) => p.id)));
}

/** Everything still on the phone that depends on one of these products, oldest first (never the creation itself). */
export function dependentsOf(productIds: Iterable<string>, outbox: OutboxEntry[]): OutboxEntry[] {
  const ids = new Set(productIds);
  return outbox
    .filter((o) => o.status !== 'acked' && productsNeededBy(o).some((id) => ids.has(id)))
    .sort((a, b) => a.seq! - b.seq!);
}
