import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setApi } from '@/lib/api';
import { HttpApiClient } from '@/lib/api/http-client';
import { NetworkError, type DeviceAuditRecord, type ProductWithUnits, type Session } from '@/lib/api/contract';
import { discardUnsent, DiscardError, heldForOthers, signOut, unsentSummary } from '@/lib/auth/account';
import { setSession } from '@/lib/auth/session';
import { db, LocalDb, setDb } from '@/lib/db/local-db';
import { createProducts, recordSale, retryRejected } from '@/lib/sync/actions';
import { MAX_RECORD_ITEMS } from '@/lib/sync/discard-records';
import { cancelScheduledSync, PUT_OFF_MS, pushOutbox } from '@/lib/sync/engine';

/** Discard records within the limits of backend PR #15 (FRONTEND_HANDOVER.md §4), and never in the way of a sale. */
const realFetch = globalThis.fetch;
const session = (id = 'u1', over: Partial<Session> = {}) => ({
  accessToken: 'access', refreshToken: 'refresh', expiresAt: Date.now() + 3 * 86_400_000, timezone: 'Africa/Lagos',
  user: { id, name: id, role: 'owner' }, business: { id: 'b1', name: 'Shop', currency: 'NGN' }, ...over,
}) as unknown as Session;
const product = (id: string, name = id, unit = 'cup'): ProductWithUnits => ({
  id, name, category: 'Grains', reorderLevelBase: 0, isFavourite: false, updatedAt: '2026-12-01T00:00:00.000Z',
  units: [{ id: `${id}-u`, productId: id, name: unit, factor: 1, isBase: true, sellPriceMinor: 100, isDefaultSale: true, allowFraction: true }],
});
const garri = product('garri', 'Garri');

let calls: string[];
let sent: DeviceAuditRecord[];
let records: () => Response;
let n = 0;

beforeEach(async () => {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) });
  calls = []; sent = [];
  records = () => new Response(null, { status: 204 });
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const path = String(url).replace('http://api.test', '');
    calls.push(path);
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    if (path === '/audit/device-records') { const r = records(); if (r.ok) sent.push(body); return r; }
    if (path === '/auth/refresh') return new Response('{}', { status: 429 });
    if (path === '/sync/events') return new Response(JSON.stringify({ accepted: body.events.map((e: { id: string }) => e.id), duplicates: [], rejected: [] }));
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  setDb(new LocalDb(`discard-${++n}`));
  setSession(session());
  setApi(new HttpApiClient('http://api.test', { renewRetryDelaysMs: [] }));
  await db().products.put(garri);
});
afterEach(() => { cancelScheduledSync(); globalThis.fetch = realFetch; setSession(null); vi.unstubAllGlobals(); vi.useRealTimers(); });

const queued = async () => (await db().outbox.orderBy('seq').toArray()).map((o) => [o.mutation?.kind ?? o.event!.type, o.status]);
const sales = async (count: number, p = garri) => {
  const first = await recordSale(p, p.units[0]!, 1);
  const [entry] = await db().outbox.where('id').equals(first.id).toArray();
  const { seq: _seq, ...rest } = entry!;
  await db().outbox.bulkAdd(Array.from({ length: count - 1 }, (_, i) => ({ ...rest, id: `s-${i}`, event: { ...rest.event!, id: `s-${i}` } })));
};
const discard = () => discardUnsent({ ofUserId: 'u1' });
const tooMany = () => new Response(JSON.stringify({ code: 'rate_limited', message: 'Try again tomorrow.' }), { status: 429 });

describe('what a record holds', () => {
  it(`more than ${MAX_RECORD_ITEMS} changes become several records, nothing left out or repeated`, async () => {
    await sales(MAX_RECORD_ITEMS + 1);
    const made = await discard();
    expect(made.map((r) => r.items.length)).toEqual([MAX_RECORD_ITEMS, 1]);
    expect(made.map((r) => r.counts)).toEqual([{ sale: MAX_RECORD_ITEMS }, { sale: 1 }]);
    expect(new Set(made.map((r) => r.id)).size).toBe(2);
    expect(new Set(made.flatMap((r) => r.items.map((i) => i.id))).size).toBe(MAX_RECORD_ITEMS + 1);
    expect(await db().deviceAudit.count()).toBe(2);
    await pushOutbox();
    expect(sent.map((r) => r.id)).toEqual(made.map((r) => r.id));
  });

  it('long names split a record sooner, so that no request passes 128 KiB', async () => {
    const long = product('long', 'ẹ̀'.repeat(60));
    await db().products.put(long);
    await sales(MAX_RECORD_ITEMS, long);
    const made = await discard();
    expect(made.length).toBeGreaterThan(1);
    expect(made.flatMap((r) => r.items)).toHaveLength(MAX_RECORD_ITEMS);
    for (const r of made) expect(new TextEncoder().encode(JSON.stringify(r)).length).toBeLessThan(128 * 1024);
  });

  it('a bulk add is one item per product, with its id and name', async () => {
    await createProducts([product('p1', 'Rice'), product('p2', 'Beans')]);
    const [record] = await discard();
    expect(record!.items.map((i) => [i.kind, i.productId, i.productName])).toEqual([['product.create', 'p1', 'Rice'], ['product.create', 'p2', 'Beans']]);
    expect(record!.counts).toEqual({ 'product.create': 2 });
  });

  it('text the server would refuse is cleaned: control characters, long names, half an emoji', async () => {
    const odd = product('odd', `Ogi\t${'x'.repeat(75)}🌽`, 'u'.repeat(60));
    await db().products.put(odd);
    await sales(1, odd);
    const [record] = await discard();
    expect(record!.items[0]!.productName).toBe(`Ogi ${'x'.repeat(75)}`); // the emoji would pass 80, so it is left out whole
    expect(record!.items[0]!.unitName).toHaveLength(50);
  });
});

describe('the daily limit', () => {
  it('429 puts the records off, and the changes behind them still go', async () => {
    await sales(MAX_RECORD_ITEMS + 1);
    await discard();
    await recordSale(garri, garri.units[0]!, 2);
    records = tooMany;
    await pushOutbox(); // does not throw, so the sync goes on to pull
    expect(calls).toEqual(['/sync/events', '/audit/device-records']); // the sale first; one try, not one per record
    expect(await queued()).toEqual([['audit.record', 'pending'], ['audit.record', 'pending'], ['sale', 'acked']]);
    calls = [];
    await recordSale(garri, garri.units[0]!, 1);
    await pushOutbox();
    expect(calls).toEqual(['/sync/events']); // not asked again on the next sync

    records = () => new Response(null, { status: 204 });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + PUT_OFF_MS + 1000 });
    await pushOutbox();
    expect(sent).toHaveLength(2);
  });

  it('a server without the route yet (404) is asked again later, not shown as a refusal', async () => {
    await sales(1);
    await discard();
    records = () => new Response('{}', { status: 404 });
    await pushOutbox();
    expect(await queued()).toEqual([['audit.record', 'pending']]);
  });

  it('a 429 on the sign-in renewal is not the daily limit: the record is not put off', async () => {
    await sales(1);
    await discard();
    setSession(session('u1', { expiresAt: Date.now() - 1000 }));
    await expect(pushOutbox()).rejects.toBeInstanceOf(NetworkError);
    expect((await db().outbox.toArray())[0]!.notBefore).toBeUndefined();
  });
});

describe('a record is never lost', () => {
  it('throwing changes away again leaves the earlier record alone', async () => {
    await sales(2);
    const [first] = await discard();
    await expect(discard()).rejects.toBeInstanceOf(DiscardError); // nothing else to throw away
    await sales(1);
    await discard();
    await pushOutbox();
    expect(sent.map((r) => r.counts)).toEqual([{ sale: 2 }, { sale: 1 }]);
    expect(sent[0]!.id).toBe(first!.id);
  });

  it('it is not offered for discarding at sign-out, nor to the next person, and waits for its maker', async () => {
    await sales(1);
    await discard();
    expect(await unsentSummary('u1')).toMatchObject({ total: 0 });
    await signOut('none');
    setSession(session('u2'));
    expect(await heldForOthers()).toEqual([]);
    await pushOutbox();
    expect(sent).toHaveLength(0);
    setSession(session('u1'));
    await pushOutbox();
    expect(sent).toHaveLength(1);
  });

  it('"Try again" on a refused record makes it again within the limits', async () => {
    await sales(1);
    const [record] = await discard();
    const old = { ...record!, items: Array.from({ length: 501 }, () => record!.items[0]!), counts: { sale: 501 } }; // as an earlier version made it
    const [entry] = await db().outbox.toArray();
    await db().outbox.update(entry!.seq!, { status: 'rejected', mutation: { kind: 'audit.record', record: old }, lastError: 'too many items' });
    await retryRejected(entry!.seq!);
    await pushOutbox();
    expect(sent.map((r) => [r.items.length, r.counts.sale, r.at])).toEqual([[500, 500, old.at], [1, 1, old.at]]);
    expect((await db().deviceAudit.toArray()).map((r) => r.id).sort()).toEqual(sent.map((r) => r.id).sort());
  });
});
