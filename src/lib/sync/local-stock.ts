import type { Batch, ProductWithUnits, StockEvent, StockLevel } from '../api/contract';
import { db, type OutboxEntry } from '../db/local-db';
import { allBatches, applyEvent, sortEvents, stateFromSnapshot, stockLevels, type ProjectionState } from '../domain/projection';

/**
 * What the shop sees: the last server snapshot + every event still on this device.
 * Uses the same projection (FEFO etc.) as the server, so numbers match after sync.
 */
export interface LocalView {
  products: ProductWithUnits[];
  levels: Map<string, StockLevel>;
  batches: Batch[];
  state: ProjectionState;
  unsyncedEvents: StockEvent[];
}

export function buildLocalView(products: ProductWithUnits[], stock: StockLevel[], batches: Batch[], outbox: OutboxEntry[]): LocalView {
  const state = stateFromSnapshot(stock, batches);
  const unsynced = sortEvents(
    outbox.filter((o) => o.kind === 'event' && o.status !== 'rejected' && o.event).map((o) => o.event!),
  );
  for (const e of unsynced) applyEvent(state, e);
  const levels = new Map(stockLevels(state).map((l) => [l.productId, l]));
  for (const p of products) if (!levels.has(p.id)) levels.set(p.id, { productId: p.id, qtyOnHandBase: 0, looseQtyBase: 0 });
  return {
    products: products.filter((p) => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name)),
    levels,
    batches: allBatches(state),
    state,
    unsyncedEvents: unsynced,
  };
}

export async function loadLocalView(): Promise<LocalView> {
  const d = db();
  const [products, stock, batches, outbox] = await Promise.all([
    d.products.toArray(), d.stock.toArray(), d.batches.toArray(), d.outbox.toArray(),
  ]);
  return buildLocalView(products, stock, batches, outbox);
}
