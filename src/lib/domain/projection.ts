import type { Batch, StockEvent, StockLevel } from '../api/contract';
import { round4 } from './units';

/**
 * Event projection with FEFO (first-expiry-first-out).
 *
 * The SAME code runs in two places:
 *  - on the device, to show stock = server snapshot + events still waiting to sync (optimistic UI);
 *  - in the mock server, to rebuild stock from the full event log (what BE-11/BE-16 do in Nest.js).
 * Keeping one implementation means the device and the server never disagree about FEFO rules.
 * The backend team can port this file 1:1 and reuse tests/projection.test.ts as acceptance tests.
 */

export interface Allocation {
  batchId: string | null; // null = loose stock (no batch)
  qtyBase: number;
  costPerBaseMinor?: number;
}

export interface ProductState {
  batches: Batch[];
  looseQtyBase: number;
  lastCostPerBaseMinor?: number;
}

export interface StockIssue {
  kind: 'negative_stock';
  productId: string;
  eventId: string;
  shortByBase: number;
}

export interface ProjectionState {
  products: Map<string, ProductState>;
  /** sale/spoilage/count event id → where the stock came from (for cost of sales, waste value, voids) */
  allocations: Map<string, Allocation[]>;
  voidedSales: Set<string>;
  issues: StockIssue[];
}

export function emptyState(): ProjectionState {
  return { products: new Map(), allocations: new Map(), voidedSales: new Set(), issues: [] };
}

/** Seed state from a server snapshot (device side). */
export function stateFromSnapshot(stock: StockLevel[], batches: Batch[]): ProjectionState {
  const s = emptyState();
  for (const lvl of stock) {
    s.products.set(lvl.productId, {
      batches: [],
      looseQtyBase: lvl.looseQtyBase,
      lastCostPerBaseMinor: lvl.lastCostPerBaseMinor,
    });
  }
  for (const b of batches) {
    if (b.qtyRemainingBase <= 0) continue;
    const p = getProduct(s, b.productId);
    p.batches.push({ ...b });
  }
  return s;
}

function getProduct(s: ProjectionState, productId: string): ProductState {
  let p = s.products.get(productId);
  if (!p) {
    p = { batches: [], looseQtyBase: 0 };
    s.products.set(productId, p);
  }
  return p;
}

/** FEFO order: earliest expiry first; batches without expiry last; ties by received time. */
export function fefoOrder(batches: Batch[]): Batch[] {
  return [...batches].sort((a, b) => {
    if (a.expiryDate && b.expiryDate && a.expiryDate !== b.expiryDate) return a.expiryDate < b.expiryDate ? -1 : 1;
    if (a.expiryDate && !b.expiryDate) return -1;
    if (!a.expiryDate && b.expiryDate) return 1;
    return a.receivedAt < b.receivedAt ? -1 : a.receivedAt > b.receivedAt ? 1 : 0;
  });
}

function deduct(s: ProjectionState, p: ProductState, productId: string, eventId: string, qtyBase: number, flagShortage: boolean): Allocation[] {
  const allocs: Allocation[] = [];
  let need = round4(qtyBase);
  for (const b of fefoOrder(p.batches)) {
    if (need <= 0) break;
    if (b.qtyRemainingBase <= 0) continue;
    const take = Math.min(b.qtyRemainingBase, need);
    b.qtyRemainingBase = round4(b.qtyRemainingBase - take);
    need = round4(need - take);
    allocs.push({ batchId: b.id, qtyBase: take, costPerBaseMinor: b.costPerBaseMinor });
  }
  if (need > 0) {
    const before = p.looseQtyBase;
    p.looseQtyBase = round4(p.looseQtyBase - need);
    allocs.push({ batchId: null, qtyBase: need, costPerBaseMinor: p.lastCostPerBaseMinor });
    const shortBy = round4(Math.min(need, need - Math.max(before, 0)));
    if (flagShortage && p.looseQtyBase < 0 && shortBy > 0) {
      s.issues.push({ kind: 'negative_stock', productId, eventId, shortByBase: shortBy });
    }
  }
  p.batches = p.batches.filter((b) => b.qtyRemainingBase > 0);
  return allocs;
}

export function onHand(p: ProductState | undefined): number {
  if (!p) return 0;
  return round4(p.batches.reduce((t, b) => t + b.qtyRemainingBase, 0) + p.looseQtyBase);
}

export function applyEvent(s: ProjectionState, e: StockEvent): void {
  const p = getProduct(s, e.productId);
  switch (e.type) {
    case 'stock_in': {
      const { qtyBase, totalCostMinor, costPerUnitMinor, qty } = e.payload;
      const total = totalCostMinor ?? (costPerUnitMinor != null ? costPerUnitMinor * qty : undefined);
      const costPerBase = total != null && qtyBase > 0 ? total / qtyBase : undefined;
      const batch: Batch = {
        id: e.payload.batchId,
        productId: e.productId,
        receivedAt: e.occurredAt,
        expiryDate: e.payload.expiryDate,
        qtyReceivedBase: qtyBase,
        qtyRemainingBase: qtyBase,
        costPerBaseMinor: costPerBase,
        supplierId: e.payload.supplierId,
      };
      // Stock sold before the delivery was recorded came from this delivery.
      if (p.looseQtyBase < 0) {
        const cover = Math.min(-p.looseQtyBase, batch.qtyRemainingBase);
        batch.qtyRemainingBase = round4(batch.qtyRemainingBase - cover);
        p.looseQtyBase = round4(p.looseQtyBase + cover);
      }
      if (costPerBase != null) p.lastCostPerBaseMinor = costPerBase;
      if (batch.qtyRemainingBase > 0) p.batches.push(batch);
      break;
    }
    case 'sale':
      s.allocations.set(e.id, deduct(s, p, e.productId, e.id, e.payload.qtyBase, true));
      break;
    case 'spoilage':
      s.allocations.set(e.id, deduct(s, p, e.productId, e.id, e.payload.qtyBase, false));
      break;
    case 'adjustment': {
      const d = e.payload.qtyBaseDelta;
      if (d < 0) s.allocations.set(e.id, deduct(s, p, e.productId, e.id, -d, false));
      else p.looseQtyBase = round4(p.looseQtyBase + d);
      break;
    }
    case 'count': {
      const delta = round4(e.payload.countedBase - onHand(p));
      if (delta < 0) s.allocations.set(e.id, deduct(s, p, e.productId, e.id, -delta, false));
      else if (delta > 0) p.looseQtyBase = round4(p.looseQtyBase + delta);
      // a count settles any oversell on this product
      s.issues = s.issues.filter((i) => !(i.productId === e.productId));
      break;
    }
    case 'sale_void': {
      const target = e.payload.saleEventId;
      if (s.voidedSales.has(target)) break;
      const allocs = s.allocations.get(target);
      if (!allocs) break; // sale not seen (yet); server reprojects in order so this resolves
      s.voidedSales.add(target);
      for (const a of allocs) {
        const b = a.batchId ? p.batches.find((x) => x.id === a.batchId) : undefined;
        if (b) b.qtyRemainingBase = round4(b.qtyRemainingBase + a.qtyBase);
        else if (a.batchId) {
          // batch was fully used; bring it back with what we return
          p.batches.push({
            id: a.batchId, productId: e.productId, receivedAt: e.occurredAt, qtyReceivedBase: a.qtyBase,
            qtyRemainingBase: a.qtyBase, costPerBaseMinor: a.costPerBaseMinor,
          });
        } else p.looseQtyBase = round4(p.looseQtyBase + a.qtyBase);
      }
      s.issues = s.issues.filter((i) => i.eventId !== target);
      break;
    }
  }
}

/** Deterministic order used everywhere: occurredAt, then id. */
export function sortEvents<T extends Pick<StockEvent, 'occurredAt' | 'id'>>(events: T[]): T[] {
  return [...events].sort((a, b) =>
    a.occurredAt < b.occurredAt ? -1 : a.occurredAt > b.occurredAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
}

export function project(events: StockEvent[], initial: ProjectionState = emptyState()): ProjectionState {
  for (const e of sortEvents(events)) applyEvent(initial, e);
  return initial;
}

export function stockLevels(s: ProjectionState): StockLevel[] {
  const out: StockLevel[] = [];
  for (const [productId, p] of s.products) {
    const expiries = p.batches.filter((b) => b.qtyRemainingBase > 0 && b.expiryDate).map((b) => b.expiryDate!).sort();
    const batchValue = p.batches.reduce((t, b) => t + b.qtyRemainingBase * (b.costPerBaseMinor ?? p.lastCostPerBaseMinor ?? 0), 0);
    const looseValue = Math.max(p.looseQtyBase, 0) * (p.lastCostPerBaseMinor ?? 0);
    out.push({
      productId,
      qtyOnHandBase: onHand(p),
      looseQtyBase: p.looseQtyBase,
      nearestExpiry: expiries[0],
      valueMinor: Math.round(batchValue + looseValue),
      lastCostPerBaseMinor: p.lastCostPerBaseMinor,
    });
  }
  return out;
}

export function allBatches(s: ProjectionState): Batch[] {
  return [...s.products.values()].flatMap((p) => p.batches);
}

/** False when any part of what was taken has no recorded cost: the cost is then unknown, not zero. */
export function costIsKnown(allocs: Allocation[] | undefined): boolean {
  return !!allocs && allocs.every((a) => a.costPerBaseMinor != null);
}

export function costOfAllocations(allocs: Allocation[] | undefined): number {
  return Math.round((allocs ?? []).reduce((t, a) => t + a.qtyBase * (a.costPerBaseMinor ?? 0), 0));
}
