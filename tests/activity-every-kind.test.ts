import { describe, expect, it } from 'vitest';
import type { ActivityEntry, ActivityKind, Mutation, ProductWithUnits, StockEvent, Unit } from '@/lib/api/contract';
import type { OutboxEntry } from '@/lib/db/local-db';
import { eventEntry, logEntry, mutationLogItem, type ActivityContext } from '@/lib/activity/entries';
import { ACTIVITY_KINDS } from '@/lib/activity/feed';
import { localActivity } from '@/lib/activity/local';
import { project } from '@/lib/domain/projection';

/**
 * Batch 4 completion criterion (FRONTEND_REMEDIATION_PLAN, Batch 4): "every change shows user and time", shown for
 * EVERY event and mutation type, in the shop's list (FE-18.2 rules) and in this phone's unsent list (FE-18.3).
 * The samples are a Record over ActivityKind, so a new kind fails the typecheck until it is covered here.
 */

const kg: Unit = { id: 'u-kg', productId: 'p1', name: 'kg', factor: 1, isBase: true, isDefaultSale: true, allowFraction: true, sellPriceMinor: 120000 };
const garri: ProductWithUnits = { id: 'p1', name: 'Garri', category: 'Grains', reorderLevelBase: 0, isFavourite: false, updatedAt: '2026-12-01T00:00:00.000Z', units: [kg] };
const MAKER = 'u-att';
const READER = 'u-owner';
const at = (m: number) => new Date(Date.UTC(2026, 11, 13, 8, m)).toISOString();
const ev = (type: StockEvent['type'], m: number, payload: object) =>
  ({ id: `e-${type}`, type, businessId: 'b1', productId: 'p1', deviceId: 'd1', userId: MAKER, occurredAt: at(m), payload }) as StockEvent;

const EVENTS: Record<StockEvent['type'], StockEvent> = {
  stock_in: ev('stock_in', 1, { batchId: 'bt1', unitId: 'u-kg', qty: 10, qtyBase: 10, totalCostMinor: 900000 }),
  sale: ev('sale', 2, { unitId: 'u-kg', qty: 2, qtyBase: 2, unitPriceMinor: 120000, totalMinor: 240000 }),
  sale_void: ev('sale_void', 3, { voidsEventId: 'e-sale' }),
  spoilage: ev('spoilage', 4, { unitId: 'u-kg', qty: 1, qtyBase: 1, reason: 'spoiled' }),
  adjustment: ev('adjustment', 5, { qtyBaseDelta: -1, reason: 'other', note: 'spilt' }),
  count: ev('count', 6, { countSessionId: 'c1', expectedBase: 6, countedBase: 6, unitId: 'u-kg', countedQty: 6 }),
};

const MUTATIONS: Record<Mutation['kind'], Mutation> = {
  'units.replace': { kind: 'units.replace', productId: 'p1', units: [kg] },
  'product.update': { kind: 'product.update', productId: 'p1', patch: { isFavourite: true } },
  'product.create': { kind: 'product.create', productId: 'p2', product: { ...garri, id: 'p2', name: 'Egusi' } },
  'product.delete': { kind: 'product.delete', productId: 'p1' },
  'products.createMany': { kind: 'products.createMany', products: [{ ...garri, id: 'p3', name: 'Ofada rice' }, { ...garri, id: 'p4', name: 'Okra' }] },
  'audit.record': { kind: 'audit.record', record: { id: 'r1', at: at(20), deviceId: 'd1', businessId: 'b1', action: 'outbox.discard', byUserId: MAKER, byUserName: 'Amaka', byRole: 'attendant', ofUserId: MAKER, ofUserName: 'Amaka', counts: { sale: 1 }, items: [] } },
  'count.submit_for_review': { kind: 'count.submit_for_review', review: { id: 'cr1', businessId: 'b1', countedByUserId: MAKER, deviceId: 'd1', scope: 'partial', startedAt: at(21), submittedAt: at(22), lines: [{ productId: 'p1', unitId: 'u-kg', countedQty: '6', countedAt: at(21) } as never] } },
  'supplier.upsert': { kind: 'supplier.upsert', supplier: { id: 's1', name: 'Lagos Wholesale', leadTimeDays: 3, updatedAt: at(23) } },
  'po.upsert': { kind: 'po.upsert', purchaseOrder: { id: 'po1', supplierId: 's1', status: 'sent', lines: [], createdAt: at(24), updatedAt: at(24) } },
};

const names = new Map([[MAKER, 'Amaka'], [READER, 'Ngozi']]);
const ctx: ActivityContext = { products: new Map([[garri.id, garri]]), names, state: project(Object.values(EVENTS)) };

/** Every kind as the shop's list builds it (events, queued changes, and the server's own decisions). */
const SERVER: Record<ActivityKind, ActivityEntry> = {
  ...(Object.fromEntries(Object.values(EVENTS).map((e) => [e.type, eventEntry(e, ctx)])) as Record<StockEvent['type'], ActivityEntry>),
  ...(Object.fromEntries(Object.values(MUTATIONS).map((m, i) => [m.kind, logEntry(mutationLogItem(`m-${m.kind}`, m, { userId: MAKER, businessId: 'b1' }, at(30 + i)), ctx)])) as Record<Mutation['kind'], ActivityEntry>),
  'conflict.resolve': logEntry({ id: 'resolve:c1', businessId: 'b1', at: at(40), kind: 'conflict.resolve', userId: MAKER, productId: 'p1', summary: 'Sorted out a sale with no stock left: accepted' }, ctx),
  'count.return': logEntry({ id: 'return:cr1', businessId: 'b1', at: at(41), kind: 'count.return', userId: MAKER, productId: 'p1', summary: 'Sent back a count for review (counted by Amaka)' }, ctx),
};

const showsUserAndTime = (e: ActivityEntry) => {
  expect(e.userId, e.kind).toBe(MAKER);
  expect(e.userName, e.kind).toBe('Amaka'); // the maker, never the reader
  expect(Number.isNaN(Date.parse(e.at)), e.kind).toBe(false);
  expect(e.summary, e.kind).not.toBe('');
};

describe('Batch 4: every change shows user and time, for every event and mutation type', () => {
  it('covers every kind the contract can return', () => {
    expect(new Set(Object.keys(SERVER))).toEqual(new Set(ACTIVITY_KINDS));
  });

  it.each(ACTIVITY_KINDS)('the shop\'s list: %s', (kind) => {
    const e = SERVER[kind];
    expect(e.kind).toBe(kind);
    showsUserAndTime(e);
  });

  it('this phone\'s unsent list: every event and queued-change type, read by someone else (the maker stays the actor)', () => {
    let seq = 0;
    const outbox: OutboxEntry[] = [
      ...Object.values(EVENTS).map((e) => ({ seq: ++seq, id: e.id, kind: 'event' as const, status: 'pending' as const, createdAt: e.occurredAt, attempts: 0, userId: MAKER, businessId: 'b1', event: e })),
      ...Object.values(MUTATIONS).map((m, i) => ({ seq: ++seq, id: `m-${m.kind}`, kind: 'mutation' as const, status: 'pending' as const, createdAt: at(30 + i), attempts: 0, userId: MAKER, businessId: 'b1', mutation: m })),
    ];
    const { unsent, discards } = localActivity({
      me: { userId: READER, userName: 'Ngozi', businessId: 'b1' }, outbox, deviceAudit: [(MUTATIONS['audit.record'] as Extract<Mutation, { kind: 'audit.record' }>).record],
      products: [garri], state: ctx.state, names, canViewCost: true, canSeeOthersDetails: true,
    });
    const kinds = new Set(unsent.map((e) => e.kind));
    for (const k of [...Object.keys(EVENTS), ...Object.keys(MUTATIONS)].filter((k) => k !== 'audit.record')) expect(kinds, k).toContain(k);
    for (const e of unsent) showsUserAndTime(e);
    // a discard is shown once, as its record, under the person who threw the changes away
    expect(discards).toHaveLength(1);
    showsUserAndTime(discards[0]);
  });
});
