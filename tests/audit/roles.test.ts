import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import { demoSession } from '@/lib/api/mock/server';
import { ApiError, type ConflictResolution, type Role } from '@/lib/api/contract';
import { setSession } from '@/lib/auth/session';
import { db, setDb } from '@/lib/db/local-db';
import { setNetworkSim } from '@/lib/api/mock/network';
import { localDate } from '@/lib/domain/dates';
import { pullChanges, pushOutbox } from '@/lib/sync/engine';
import { deleteProduct, recordSale } from '@/lib/sync/actions';
import { client, ctx, freshDevice, garriAndCup, serverQty, registerAuditSetup } from './helpers';

registerAuditSetup();

/** Two devices oversell garri offline → an open negative_stock conflict on the mock server. */
async function makeConflict() {
  const a = await freshDevice();
  const b = await freshDevice();
  setDb(a.d);
  const { garri, kg } = await garriAndCup();
  const qty = await serverQty(garri.id);
  setNetworkSim({ offline: true });
  setDb(a.d); await recordSale(garri, kg, qty);
  setDb(b.d); await recordSale(garri, kg, qty);
  setNetworkSim({ offline: false });
  setDb(a.d); await pushOutbox();
  setDb(b.d); await pushOutbox();
  const conflict = (await ctx.server.pull(null, 'owner')).conflicts.find((c) => c.kind === 'negative_stock' && c.status === 'open')!;
  expect(conflict).toBeDefined();
  return { conflict, garri };
}

describe('AUD-RBAC: attendant restrictions enforced by the (mock) API, not just hidden UI (BE-05 / FE-10)', () => {
  it('AUD-RBAC-01 attendant pull has no cost fields anywhere', async () => {
    const pull = await ctx.server.pull(null, 'attendant');
    const json = JSON.stringify(pull);
    for (const f of ['costPerBaseMinor', 'valueMinor', 'lastCostPerBaseMinor', 'expectedCostPerUnitMinor']) expect(json).not.toContain(`"${f}"`);
  });

  it('AUD-RBAC-02 attendant cannot read reports or any CSV export', async () => {
    ctx.role = 'attendant';
    const q = { from: localDate(), to: localDate() };
    await expect(client().getReportSummary(q)).rejects.toMatchObject({ status: 403 });
    for (const k of ['summary', 'sales', 'stock'] as const) await expect(client().exportCsv(k, q)).rejects.toMatchObject({ status: 403 });
    expect(await client().getCostHistory()).toEqual([]);
  });

  it('AUD-RBAC-03 attendant cannot delete products or edit catalogue (mutations rejected)', async () => {
    await freshDevice();
    const { garri } = await garriAndCup();
    ctx.role = 'attendant';
    await deleteProduct(garri.id);
    await pushOutbox();
    expect((await db().outbox.toArray()).map((o) => o.status)).toEqual(['rejected']);
  });

  it('AUD-RBAC-04 attendant may void only their own sale within 10 minutes', async () => {
    const owner = demoSession('owner').user;
    const att = demoSession('attendant').user;
    const p = (await ctx.server.pull(null, 'owner')).products[0];
    const base = { businessId: demoSession('owner').business.id, deviceId: 'x', productId: p.id };
    const unit = p.units[0];
    const t0 = new Date(Date.now() - 20 * 60_000).toISOString();
    const sale = (id: string, userId: string, at: string) => ({ ...base, id, type: 'sale' as const, userId, occurredAt: at, payload: { unitId: unit.id, qty: 1, qtyBase: unit.factor, unitPriceMinor: 100, totalMinor: 100 } });
    const vd = (id: string, saleEventId: string, at: string) => ({ ...base, id, type: 'sale_void' as const, userId: att.id, occurredAt: at, payload: { saleEventId } });
    // Each person's sales are sent by that person (Batch 2: the server checks who made each event).
    await ctx.server.pushEvents({ deviceId: 'x', events: [sale('s-owner', owner.id, t0)] }, 'owner', owner.id);
    await ctx.server.pushEvents({ deviceId: 'x', events: [sale('s-old', att.id, t0), sale('s-new', att.id, new Date().toISOString())] }, 'attendant', att.id);
    const r = await ctx.server.pushEvents({ deviceId: 'x', events: [vd('v1', 's-owner', new Date().toISOString()), vd('v2', 's-old', new Date().toISOString()), vd('v3', 's-new', new Date().toISOString())] }, 'attendant', att.id);
    expect({ accepted: r.accepted, rejected: r.rejected.map((x) => x.id) }).toEqual({ accepted: ['v3'], rejected: ['v1', 'v2'] });
  });

  it('AUD-RBAC-05 attendant cannot resolve a conflict by voiding a sale or adjusting stock (DEF-004)', async () => {
    const { conflict } = await makeConflict();
    ctx.role = 'attendant';
    let error: unknown = null;
    try { await client().resolveConflict(conflict.id, { action: 'adjust', qtyBase: 999 }); } catch (e) { error = e; }
    // EXPECTED: 403. Attendants can't adjust stock or delete (void) records.
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError | null)?.status).toBe(403);
  });

  it('AUD-RBAC-05b direct calls to the mock service: every resolution action is refused for attendants and nothing changes', async () => {
    const { conflict, garri } = await makeConflict();
    const att = demoSession('attendant').user.id;
    const before = await serverQty(garri.id);
    const actions: ConflictResolution[] = [{ action: 'accept' }, { action: 'adjust', qtyBase: 999 }, { action: 'void' }];
    for (const r of actions) {
      await expect(ctx.server.resolveConflict(conflict.id, r, att, 'attendant')).rejects.toMatchObject({ status: 403, code: 'forbidden' });
    }
    const after = await ctx.server.pull(null, 'owner');
    expect(after.conflicts.find((c) => c.id === conflict.id)?.status).toBe('open');
    expect(await serverQty(garri.id)).toBe(before);
  });

  it.each<Role>(['owner', 'manager'])('AUD-RBAC-05c a %s can still resolve conflicts', async (role) => {
    const { conflict } = await makeConflict();
    ctx.role = role;
    const res = await client().resolveConflict(conflict.id, { action: 'accept' });
    expect(res.status).toBe('resolved');
  });

  // DEF-005: fixed in Batch 2 (FE-10.2: data ownership is checked before every pull). Body unchanged since the audit.
  it('AUD-RBAC-06 after an owner used this phone, an attendant session must not keep cost data on the device', async () => {
    await freshDevice(); // owner pull stores costs locally
    expect((await db().batches.toArray()).some((b) => b.costPerBaseMinor != null)).toBe(true);
    ctx.role = 'attendant';
    setSession(demoSession('attendant')); // what a sign-in on a shared phone would do today
    await pullChanges(); // normal (delta) pull
    const leftover = (await db().batches.toArray()).filter((b) => b.costPerBaseMinor != null).length
      + (await db().stock.toArray()).filter((s) => s.valueMinor != null || s.lastCostPerBaseMinor != null).length;
    expect(leftover).toBe(0);
  });
});
