import type {
  ActivityEntry, ActivityKind, ActivityPage, ActivityQuery, Mutation, ProductWithUnits, StockEvent,
} from '../api/contract';
import { costOfAllocations, type ProjectionState } from '../domain/projection';
import { baseUnit } from '../domain/units';

/**
 * ACTIVITY LOG RULES (FE-18, DEF-007), in one place for every source: the demo backend now, and the phone's own
 * offline entries and discard records later (FE-18.3).
 *  - Shop-wide: every entry of the caller's shop; the caller's identity never filters or relabels entries.
 *  - The actor is the person who made the change, taken from the record itself, never the person reading it.
 *  - Money never goes into `summary`. The only financial field is `valueMinor`, removed for anyone without
 *    `cost.view` (decided by the effective permission, not the role).
 */

export const ACTIVITY_PAGE_DEFAULT = 50;
export const ACTIVITY_PAGE_MAX = 200;

/** Every field that only `cost.view` may receive. */
export const FINANCIAL_FIELDS = ['valueMinor'] as const;

/** A recorded change or decision that is not a stock event (a queued change, a conflict resolution, a returned count). */
export interface ActivityLogItem {
  id: string;
  businessId: string;
  at: string;
  kind: ActivityKind;
  /** the actor: the person who made the change */
  userId: string;
  deviceId?: string;
  productId?: string;
  /** plain words, never money */
  summary: string;
  qty?: number;
  unitName?: string;
}

export interface ActivityContext {
  /** the shop's products (archived ones included, so old entries keep their names) */
  products: Map<string, ProductWithUnits>;
  /** the shop's people by id, former staff included, so attribution survives a deactivation */
  names: Map<string, string>;
  /** the replay of the shop's events, to value a spoilage at cost */
  state?: ProjectionState;
}

/** Refused query (bad cursor or limit): the server answers 400. */
export class ActivityQueryError extends Error {}

const num = (n: number) => String(Math.round(n * 1e6) / 1e6);
const nameOf = (ctx: ActivityContext, userId: string) => ctx.names.get(userId) ?? 'Unknown person';
const unitName = (p: ProductWithUnits | undefined, unitId: string | undefined) => p?.units.find((u) => u.id === unitId)?.name;

/** One stock event as an activity entry, with its financial value when it has one (removed later if not allowed). */
export function eventEntry(e: StockEvent, ctx: ActivityContext): ActivityEntry {
  const p = ctx.products.get(e.productId);
  const base: ActivityEntry = {
    id: e.id, at: e.occurredAt, kind: e.type, userId: e.userId, userName: nameOf(ctx, e.userId), deviceId: e.deviceId,
    productId: e.productId, productName: p?.name, summary: '',
  };
  switch (e.type) {
    case 'sale': {
      const u = unitName(p, e.payload.unitId);
      return { ...base, summary: `Sold ${num(e.payload.qty)} ${u ?? ''}`.trim(), qty: e.payload.qty, unitName: u, valueMinor: e.payload.totalMinor };
    }
    case 'sale_void':
      return { ...base, summary: 'Undid a sale' };
    case 'stock_in': {
      const u = unitName(p, e.payload.unitId);
      return {
        ...base, summary: `Received ${num(e.payload.qty)} ${u ?? ''}`.trim(), qty: e.payload.qty, unitName: u,
        ...(e.payload.totalCostMinor != null ? { valueMinor: e.payload.totalCostMinor } : {}),
      };
    }
    case 'spoilage': {
      const u = unitName(p, e.payload.unitId);
      const allocs = ctx.state?.allocations.get(e.id);
      return {
        ...base, summary: `Recorded ${num(e.payload.qty)} ${u ?? ''} as ${e.payload.reason}`.replace('  ', ' '), qty: e.payload.qty, unitName: u,
        ...(allocs ? { valueMinor: costOfAllocations(allocs) } : {}),
      };
    }
    case 'adjustment': {
      const u = p ? baseUnit(p.units)?.name : undefined;
      const d = e.payload.qtyBaseDelta;
      return { ...base, summary: `Adjusted stock by ${d > 0 ? '+' : ''}${num(d)} ${u ?? ''} (${e.payload.reason})`.replace('  ', ' '), qty: d, unitName: u };
    }
    case 'count': {
      const u = unitName(p, e.payload.unitId);
      const counter = e.payload.countedByUserId;
      const confirmed = !!counter && counter !== e.userId;
      return {
        ...base, summary: confirmed ? `Confirmed a count of ${num(e.payload.countedQty)} ${u ?? ''}`.trim() : `Counted ${num(e.payload.countedQty)} ${u ?? ''}`.trim(),
        qty: e.payload.countedQty, unitName: u,
        ...(confirmed ? { countedBy: { id: counter, name: nameOf(ctx, counter) } } : {}),
      };
    }
  }
}

/** A recorded change or decision as an activity entry (it never carries money). */
export function logEntry(item: ActivityLogItem, ctx: ActivityContext): ActivityEntry {
  const p = item.productId ? ctx.products.get(item.productId) : undefined;
  return {
    id: item.id, at: item.at, kind: item.kind, userId: item.userId, userName: nameOf(ctx, item.userId),
    ...(item.deviceId ? { deviceId: item.deviceId } : {}),
    ...(item.productId ? { productId: item.productId, productName: p?.name } : {}),
    summary: item.summary,
    ...(item.qty != null ? { qty: item.qty, unitName: item.unitName } : {}),
  };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const FIELD_WORDS: Record<string, string> = { name: 'name', category: 'category', sku: 'code', reorderLevelBase: 'reorder level', isFavourite: 'favourite', photoUrl: 'photo' };

/**
 * The activity record of a queued change, made by `userId` (the person the change belongs to, which the server has
 * already checked against the caller). No prices, costs or amounts are copied into it.
 */
export function mutationLogItem(id: string, m: Mutation, actor: { userId: string; businessId: string; deviceId?: string }, at: string): ActivityLogItem {
  const base = { id, businessId: actor.businessId, at, kind: m.kind, userId: actor.userId, ...(actor.deviceId ? { deviceId: actor.deviceId } : {}) };
  switch (m.kind) {
    case 'units.replace': return { ...base, productId: m.productId, summary: 'Changed the units' };
    case 'product.update': {
      const fields = Object.keys(m.patch).map((k) => FIELD_WORDS[k] ?? k);
      return { ...base, productId: m.productId, summary: fields.length ? `Edited the ${fields.join(', ')}` : 'Edited the product' };
    }
    case 'product.create': return { ...base, productId: m.productId, summary: 'Added the product' };
    case 'product.delete': return { ...base, productId: m.productId, summary: 'Deleted the product' };
    case 'products.createMany': {
      const n = m.products.length;
      return { ...base, ...(n === 1 ? { productId: m.products[0].id } : {}), summary: n === 1 ? 'Added the product' : `Added ${plural(n, 'product')} from the list` };
    }
    case 'supplier.upsert': return { ...base, summary: `Saved supplier ${m.supplier.name}` };
    case 'po.upsert': return { ...base, summary: `Saved a purchase order (${m.purchaseOrder.status})` };
    case 'audit.record': {
      const n = m.record.items.length;
      const whose = m.record.ofUserId === m.record.byUserId ? 'their own' : `${m.record.ofUserName ?? 'someone else'}'s`;
      return { ...base, summary: `Threw away ${plural(n, 'unsent change')} (${whose}) on a shared phone` };
    }
    case 'count.submit_for_review': {
      const lines = m.review.lines;
      return { ...base, ...(lines.length === 1 ? { productId: lines[0].productId } : {}), summary: `Sent a count of ${plural(lines.length, 'item')} for review` };
    }
  }
}

/** Removes every financial field (callers without `cost.view`). */
export function withoutFinancials(e: ActivityEntry): ActivityEntry {
  const out = { ...e };
  for (const f of FINANCIAL_FIELDS) delete out[f];
  return out;
}

const encodeCursor = (e: ActivityEntry) => btoa(`${e.at}|${e.id}`);
function decodeCursor(c: string): { at: string; id: string } {
  let raw: string;
  try { raw = atob(c); } catch { throw new ActivityQueryError('This page link is not valid.'); }
  const i = raw.indexOf('|');
  const at = raw.slice(0, i);
  const id = raw.slice(i + 1);
  if (i < 1 || !id || Number.isNaN(Date.parse(at))) throw new ActivityQueryError('This page link is not valid.');
  return { at, id };
}

/** Newest first; entries at the same moment by id, descending. */
const newestFirst = (a: ActivityEntry, b: ActivityEntry) => (a.at === b.at ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : a.at < b.at ? 1 : -1);

/**
 * One page of a shop's activity for one caller: filters, then newest-first paging, then the financial fields are
 * removed unless `canViewCost`. The caller only decides `canViewCost`; it never narrows or relabels entries.
 */
export function activityPage(all: ActivityEntry[], q: ActivityQuery, canViewCost: boolean): ActivityPage {
  const limit = q.limit ?? ACTIVITY_PAGE_DEFAULT;
  if (!Number.isInteger(limit) || limit < 1 || limit > ACTIVITY_PAGE_MAX) throw new ActivityQueryError(`limit must be a whole number from 1 to ${ACTIVITY_PAGE_MAX}.`);
  const after = q.before ? decodeCursor(q.before) : undefined;
  const matching = all
    .filter((e) => (!q.productId || e.productId === q.productId) && (!q.userId || e.userId === q.userId) && (!q.type || e.kind === q.type))
    .map((e) => ({ ...e, at: new Date(e.at).toISOString() }))
    .sort(newestFirst)
    .filter((e) => !after || e.at < after.at || (e.at === after.at && e.id < after.id));
  const page = matching.slice(0, limit);
  const entries = canViewCost ? page : page.map(withoutFinancials);
  return { entries, ...(matching.length > limit ? { next: encodeCursor(page[page.length - 1]) } : {}) };
}
