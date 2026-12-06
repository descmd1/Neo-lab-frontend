import type { Batch, ProductWithUnits, StockEvent, StockLevel } from '../api/contract';
import { db, type OutboxEntry } from '../db/local-db';
import { can, getSession } from '../auth/session';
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

/**
 * Batch 2 (FE-10.2): only events of the signed-in shop are projected. Changes held for another person of the
 * same shop still count towards stock (the goods really moved), but for someone who can't see cost, the
 * cost on those held deliveries is dropped before projecting.
 */
export interface ViewScope { businessId?: string; canViewCost?: boolean }

function scopedEvents(outbox: OutboxEntry[], scope: ViewScope): StockEvent[] {
  return outbox
    .filter((o) => o.kind === 'event' && o.status !== 'rejected' && o.event && (!scope.businessId || o.event.businessId === scope.businessId))
    .map((o) => {
      const e = o.event!;
      if (scope.canViewCost !== false || e.type !== 'stock_in') return e;
      const { costPerUnitMinor: _c, totalCostMinor: _t, ...payload } = e.payload;
      return { ...e, payload } as StockEvent;
    });
}

export function buildLocalView(products: ProductWithUnits[], stock: StockLevel[], batches: Batch[], outbox: OutboxEntry[], scope: ViewScope = {}): LocalView {
  const state = stateFromSnapshot(stock, batches);
  const unsynced = sortEvents(scopedEvents(outbox, scope));
  for (const e of unsynced) applyEvent(state, e);
  const hideCost = scope.canViewCost === false;
  // No cost fields at all in the view for people who may not see cost (defence in depth after the server's stripping).
  const levels = new Map(stockLevels(state).map((l) => {
    if (!hideCost) return [l.productId, l];
    const { valueMinor: _v, lastCostPerBaseMinor: _c, ...rest } = l;
    return [l.productId, rest];
  }));
  for (const p of products) if (!levels.has(p.id)) levels.set(p.id, { productId: p.id, qtyOnHandBase: 0, looseQtyBase: 0 });
  return {
    products: products.filter((p) => !p.deletedAt).sort((a, b) => a.name.localeCompare(b.name)),
    levels,
    batches: hideCost ? allBatches(state).map(({ costPerBaseMinor: _c, ...b }) => b) : allBatches(state),
    state,
    unsyncedEvents: unsynced,
  };
}

export async function loadLocalView(): Promise<LocalView> {
  const d = db();
  const [products, stock, batches, outbox] = await Promise.all([
    d.products.toArray(), d.stock.toArray(), d.batches.toArray(), d.outbox.toArray(),
  ]);
  const session = getSession();
  return buildLocalView(products, stock, batches, outbox, { businessId: session?.business.id, canViewCost: can(session?.user.role, 'viewCost') });
}
