import type { DeviceAuditRecord, ProductWithUnits, StockEvent } from '../api/contract';
import type { SessionProfile } from '../auth/session';
import { deviceId, type OutboxEntry } from '../db/local-db';
import { uuid } from '../domain/ids';

/**
 * DISCARD RECORDS (FE-04.5): what was thrown away on this phone before the shop ever had it, by whom and when. Never
 * any cost. The server refuses a record that is too big (backend PR #15), so a big discard makes several.
 */
export const MAX_RECORD_ITEMS = 500;
/** The server refuses a request over 128 KiB. This leaves room for the rest of the record. */
export const MAX_RECORD_ITEM_BYTES = 100 * 1024;
const MAX_PRODUCT_NAME = 80;
const MAX_UNIT_NAME = 50;

type Item = DeviceAuditRecord['items'][number];

/** Text the server accepts: no control characters or broken emoji, not blank, not too long. */
function clean(text: string | undefined, max: number): string | undefined {
  let out = '';
  for (const ch of (text ?? '').replace(/[\p{Cc}\p{Cs}]/gu, ' ').trim()) {
    if (out.length + ch.length > max) break;
    out += ch;
  }
  return out.trim() || undefined;
}
const cleanItem = (i: Item): Item => ({ ...i, productName: clean(i.productName, MAX_PRODUCT_NAME), unitName: clean(i.unitName, MAX_UNIT_NAME) });

/** What one unsent change says in the record. A bulk add is one item per product. */
function itemsOf(o: OutboxEntry, products: Map<string, ProductWithUnits>): Item[] {
  if (o.kind === 'event') {
    const e = o.event as StockEvent;
    const p = products.get(e.productId);
    const unitId = 'unitId' in e.payload ? e.payload.unitId : undefined;
    const qty = 'qty' in e.payload ? e.payload.qty : e.type === 'count' ? e.payload.countedQty : e.type === 'adjustment' ? e.payload.qtyBaseDelta : undefined;
    return [{ kind: e.type, id: e.id, productId: e.productId, productName: p?.name, qty, unitName: p?.units.find((u) => u.id === unitId)?.name, occurredAt: e.occurredAt }];
  }
  const m = o.mutation!;
  if (m.kind === 'products.createMany') return m.products.map((p) => ({ kind: 'product.create', id: o.id, productId: p.id, productName: p.name, occurredAt: o.createdAt }));
  const productId = 'productId' in m ? m.productId : undefined;
  const productName = m.kind === 'product.create' ? m.product.name : productId ? products.get(productId)?.name : undefined;
  return [{ kind: m.kind, id: o.id, productId, productName, occurredAt: o.createdAt }];
}

/** Items in groups the server accepts, by number and by size. */
function split(items: Item[]): Item[][] {
  const size = new TextEncoder();
  const groups: Item[][] = [];
  let bytes = 0;
  for (const item of items) {
    const n = size.encode(JSON.stringify(item)).length + 1;
    const last = groups.at(-1);
    if (last && last.length < MAX_RECORD_ITEMS && bytes + n <= MAX_RECORD_ITEM_BYTES) { last.push(item); bytes += n; }
    else { groups.push([item]); bytes = n; }
  }
  return groups;
}

function toRecords(base: Omit<DeviceAuditRecord, 'id' | 'counts' | 'items'>, items: Item[]): DeviceAuditRecord[] {
  return split(items.map(cleanItem)).map((group) => {
    const counts: Record<string, number> = {};
    for (const i of group) counts[i.kind] = (counts[i.kind] ?? 0) + 1;
    return { ...base, id: uuid(), counts, items: group };
  });
}

/** The records of these unsent changes being thrown away: usually one. */
export function buildDiscardRecords(s: SessionProfile, entries: OutboxEntry[], products: Map<string, ProductWithUnits>, of: { id: string; name?: string }): DeviceAuditRecord[] {
  return toRecords({
    at: new Date().toISOString(), deviceId: deviceId(), businessId: s.business.id, action: 'outbox.discard',
    byUserId: s.user.id, byUserName: s.user.name, byRole: s.user.role, ofUserId: of.id, ofUserName: of.name,
  }, entries.flatMap((o) => itemsOf(o, products)));
}

/** A record the server refused, made again within its limits (earlier versions of the app could make one too big). */
export function rebuildRecord({ id: _id, counts: _counts, items, ...base }: DeviceAuditRecord): DeviceAuditRecord[] {
  return toRecords(base, items);
}

/** The queued copy of a discard record. It is the shop's only trace of what was lost, so it is never thrown away itself. */
export const isDiscardRecord = (o: OutboxEntry): boolean => o.mutation?.kind === 'audit.record';

/** Put off until later: the server takes only so many records a day. */
export const isPutOff = (o: OutboxEntry, now = Date.now()): boolean => o.status === 'pending' && (o.notBefore ?? 0) > now;
