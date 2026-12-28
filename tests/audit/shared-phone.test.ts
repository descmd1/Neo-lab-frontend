import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it, vi } from 'vitest';
import { getSession, markSessionExpired } from '@/lib/auth/session';
import { DiscardError, discardUnsent, heldForOthers, signIn, signOut, unsentSummary, UnsentChangesError } from '@/lib/auth/account';
import { db, kvSet } from '@/lib/db/local-db';
import { setNetworkSim } from '@/lib/api/mock/network';
import { pullChanges, pushOutbox, syncNow } from '@/lib/sync/engine';
import { recordSale, recordStockIn, updateProduct } from '@/lib/sync/actions';
import { loadLocalView } from '@/lib/sync/local-stock';
import { acct, registerAccountSetup, signInAs, uid } from './account-helpers';

registerAccountSetup();

/** Every event id the (mock) server received, with who sent it. */
function spyOnSends() {
  const sent: Array<{ id: string; userId: string; sentAs: string | undefined }> = [];
  const orig = acct.client.pushEvents.bind(acct.client);
  vi.spyOn(acct.client, 'pushEvents').mockImplementation(async (req) => {
    for (const e of req.events) sent.push({ id: e.id, userId: e.userId, sentAs: getSession()?.user.id });
    return orig(req);
  });
  return sent;
}

async function garri() {
  const v = await loadLocalView();
  const g = v.products.find((p) => p.name.startsWith('Garri'))!;
  return { g, cup: g.units.find((u) => u.name === 'cup')!, kg: g.units.find((u) => u.isBase)! };
}

describe('sync boundary: changes are never sent under another person (FE-04.5)', () => {
  it('AUD-SHARE-01 Amaka\'s queued changes are held while Ngozi is signed in, then sent when Amaka signs in again', async () => {
    const amaka = await signInAs('attendant');
    await pullChanges();
    const { g, cup } = await garri();
    setNetworkSim({ offline: true });
    const s1 = await recordSale(g, cup, 2);
    const s2 = await recordSale(g, cup, 1);
    await signOut('keep');
    setNetworkSim({ offline: false });

    const ngozi = await signInAs('owner');
    const sent = spyOnSends();
    await pullChanges();
    const { g: g2, cup: cup2 } = await garri();
    await recordSale(g2, cup2, 4); // Ngozi's own sale
    await syncNow();
    expect(sent.every((x) => x.userId === ngozi.user.id && x.sentAs === ngozi.user.id)).toBe(true);
    expect(sent.some((x) => x.id === s1.id || x.id === s2.id)).toBe(false);
    const held = await heldForOthers();
    expect(held).toEqual([expect.objectContaining({ userId: amaka.user.id, name: 'Amaka', total: 2, byKind: { sale: 2 } })]);

    await signOut('none'); // Ngozi has nothing unsent
    await signInAs('attendant');
    await syncNow();
    const amakaSent = sent.filter((x) => x.id === s1.id || x.id === s2.id);
    expect(amakaSent.map((x) => x.sentAs)).toEqual([amaka.user.id, amaka.user.id]);
    expect(await unsentSummary(amaka.user.id)).toMatchObject({ total: 0 });
  });

  it('AUD-SHARE-01b a queued product change (mutation) is held too', async () => {
    await signInAs('manager');
    await pullChanges();
    const { g } = await garri();
    setNetworkSim({ offline: true });
    await updateProduct(g.id, { isFavourite: !g.isFavourite });
    await signOut('keep');
    setNetworkSim({ offline: false });
    await signInAs('owner');
    const apply = vi.spyOn(acct.client, 'applyMutation');
    await syncNow();
    expect(apply).not.toHaveBeenCalled();
    expect((await heldForOthers())[0]).toMatchObject({ name: 'Tunde', byKind: { 'product.update': 1 } });
  });
});

describe('sign-out keeps or discards unsent changes only by explicit choice', () => {
  it('AUD-SHARE-02 sign-out with unsent changes is refused until a choice is made', async () => {
    await signInAs('owner');
    await pullChanges();
    const { g, cup } = await garri();
    setNetworkSim({ offline: true });
    await recordSale(g, cup, 1);
    await expect(signOut('none')).rejects.toBeInstanceOf(UnsentChangesError);
    expect(getSession()).not.toBeNull();
    expect(await db().outbox.count()).toBe(1);
  });

  it('AUD-SHARE-03 "keep": signed out, cached shop data wiped, the change stays and is sent at the next sign-in', async () => {
    const me = await signInAs('owner');
    await pullChanges();
    const { g, cup } = await garri();
    setNetworkSim({ offline: true });
    const sale = await recordSale(g, cup, 1);
    await signOut('keep');
    expect(getSession()).toBeNull();
    expect(await db().products.count()).toBe(0);
    expect(await db().batches.count()).toBe(0);
    expect(await db().kv.count()).toBe(0);
    expect((await db().outbox.toArray()).map((o) => o.id)).toEqual([sale.id]);
    setNetworkSim({ offline: false });
    await signInAs('owner');
    await syncNow();
    expect(await unsentSummary(me.user.id)).toMatchObject({ total: 0 });
  });

  it('AUD-SHARE-04 "discard": changes thrown away, audit record kept on the phone (no cost) and delivered to the server', async () => {
    const me = await signInAs('owner');
    await pullChanges();
    const { g, cup, kg } = await garri();
    setNetworkSim({ offline: true });
    await recordSale(g, cup, 2);
    await recordStockIn({ product: g, unit: kg, qty: 10, costPerUnitMinor: 99_999, expiryDate: '2030-01-01' });
    setNetworkSim({ offline: false, latencyMs: 0 });
    // discard while signed in, so the audit record can be sent straight away
    const [record] = await discardUnsent({ ofUserId: me.user.id });
    expect(record).toMatchObject({ action: 'outbox.discard', byUserId: me.user.id, ofUserId: me.user.id, counts: { sale: 1, stock_in: 1 } });
    expect(record.items).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'sale', productName: g.name, qty: 2, unitName: 'cup' })]));
    expect(JSON.stringify(record)).not.toMatch(/cost|Minor|99999/i);
    expect(await db().deviceAudit.count()).toBe(1);
    expect((await db().outbox.toArray()).map((o) => o.mutation?.kind)).toEqual(['audit.record']);
    await syncNow();
    expect((await acct.server.auditRecords()).map((r) => r.id)).toEqual([record.id]);
    expect(await unsentSummary(me.user.id)).toMatchObject({ total: 0 });
  });

  it('AUD-SHARE-04b signOut("discard") throws changes away, keeps the audit trail, and signs out', async () => {
    const me = await signInAs('owner');
    await pullChanges();
    const { g, cup } = await garri();
    setNetworkSim({ offline: true });
    await recordSale(g, cup, 1);
    await signOut('discard');
    expect(getSession()).toBeNull();
    expect(await db().deviceAudit.count()).toBe(1);
    // offline: the audit record waits, held for the person who discarded, until they sign in again
    expect((await db().outbox.toArray()).map((o) => [o.mutation?.kind, o.userId])).toEqual([['audit.record', me.user.id]]);
  });

  it('AUD-SHARE-05 only an owner or manager may throw away someone else\'s changes; the mock server checks too', async () => {
    const amaka = await signInAs('attendant');
    await pullChanges();
    const { g, cup } = await garri();
    setNetworkSim({ offline: true });
    await recordSale(g, cup, 1);
    await signOut('keep');
    const ngozi = await signInAs('owner');
    await signOut('none');
    await signInAs('manager');
    setNetworkSim({ offline: false });
    // a manager CAN; an attendant can't (checked below via a second attendant-held change)
    const [rec] = await discardUnsent({ ofUserId: amaka.user.id, ofUserName: 'Amaka' });
    expect(rec).toMatchObject({ byRole: 'manager', ofUserId: amaka.user.id, ofUserName: 'Amaka' });
    await syncNow();
    expect((await acct.server.auditRecords()).some((r) => r.id === rec.id)).toBe(true);

    // attendant tries to discard the owner's change
    await signOut('none');
    await signInAs('owner');
    await pullChanges();
    setNetworkSim({ offline: true });
    const { g: g2, cup: cup2 } = await garri();
    await recordSale(g2, cup2, 1);
    await signOut('keep');
    await signInAs('attendant');
    await expect(discardUnsent({ ofUserId: ngozi.user.id })).rejects.toBeInstanceOf(DiscardError);
    // and directly at the mock service: an attendant's audit record about someone else is refused
    setNetworkSim({ offline: false });
    await expect(acct.client.applyMutation(uid('m'), { kind: 'audit.record', record: { ...rec, id: uid('r'), byUserId: amaka.user.id, byUserName: 'Amaka', byRole: 'attendant', ofUserId: ngozi.user.id } })).rejects.toMatchObject({ status: 403 });
  });

  it('AUD-SHARE-06 the device audit trail survives sign-out and switching person', async () => {
    const me = await signInAs('owner');
    await pullChanges();
    const { g, cup } = await garri();
    setNetworkSim({ offline: true });
    await recordSale(g, cup, 1);
    await discardUnsent({ ofUserId: me.user.id });
    await signOut('keep'); // the queued audit record is kept
    await signInAs('attendant');
    await signOut('none');
    expect(await db().deviceAudit.count()).toBe(1);
  });
});

describe('cached data never crosses people or shops (FE-10.2)', () => {
  it('AUD-SHARE-07 owner\'s cached data (costs, sales list, report and catalogue caches) is gone for the attendant', async () => {
    await signInAs('owner');
    await pullChanges();
    const { g, cup, kg } = await garri();
    await recordSale(g, cup, 1); // journal entry with amount
    await kvSet('report:week', { costOfSalesMinor: 123 });
    await kvSet('catalogueTemplates', [{ key: 'x' }]);
    setNetworkSim({ offline: true });
    await recordStockIn({ product: g, unit: kg, qty: 5, costPerUnitMinor: 77_700 }); // held owner delivery with cost
    await signOut('keep');
    setNetworkSim({ offline: false });

    await signInAs('attendant');
    expect(await db().journal.count()).toBe(0);
    expect(await db().kv.get('report:week')).toBeUndefined();
    expect(await db().kv.get('catalogueTemplates')).toBeUndefined();
    await pullChanges();
    expect((await db().batches.toArray()).every((b) => b.costPerBaseMinor == null)).toBe(true);
    expect((await db().stock.toArray()).every((s) => s.valueMinor == null && s.lastCostPerBaseMinor == null)).toBe(true);
    // the owner's held delivery still counts towards stock, but its cost never reaches the attendant's view
    const view = await loadLocalView();
    expect(view.batches.every((b) => b.costPerBaseMinor == null)).toBe(true);
    expect([...view.levels.values()].every((l) => l.valueMinor == null && l.lastCostPerBaseMinor == null)).toBe(true);
  });

  it('AUD-SHARE-08 another shop\'s held changes are invisible: not shown, not counted, not discardable', async () => {
    await signInAs('owner');
    await pullChanges();
    const { g, cup } = await garri();
    const before = (await loadLocalView()).levels.get(g.id)!.qtyOnHandBase;
    setNetworkSim({ offline: true });
    await recordSale(g, cup, 4);
    await signOut('keep');
    setNetworkSim({ offline: false });
    const other = await acct.client.register({ registrationCode: 'PILOT-CODE', ownerName: 'Bola', email: `${uid('bola')}@example.test`, password: 'bola-password', businessName: `Bola ${uid('b')}`, currency: 'NGN', timezone: 'Africa/Lagos' });
    await signIn(other);
    await pullChanges();
    const view = await loadLocalView();
    expect(view.products).toEqual([]);
    expect(view.unsyncedEvents).toEqual([]);
    expect(await heldForOthers()).toEqual([]);
    expect(before).toBeGreaterThan(0);
  });

  it('AUD-SHARE-09 expired session, then someone else signs in: the first person\'s changes stay held, never sent', async () => {
    const ngozi = await signInAs('owner');
    await pullChanges();
    const { g, cup } = await garri();
    setNetworkSim({ offline: true });
    const sale = await recordSale(g, cup, 1);
    markSessionExpired();
    setNetworkSim({ offline: false });
    const sent = spyOnSends();
    await signInAs('manager'); // from the "sign in again" sheet, as someone else
    await syncNow();
    expect(sent.some((x) => x.id === sale.id)).toBe(false);
    expect((await heldForOthers())[0]).toMatchObject({ userId: ngozi.user.id, total: 1 });
    await signOut('none');
    await signInAs('owner');
    await syncNow();
    expect(sent.filter((x) => x.id === sale.id).map((x) => x.sentAs)).toEqual([ngozi.user.id]);
  });

  it('AUD-SHARE-10 pushing directly while signed in as someone else still never sends the held change', async () => {
    await signInAs('attendant');
    await pullChanges();
    const { g, cup } = await garri();
    setNetworkSim({ offline: true });
    const sale = await recordSale(g, cup, 1);
    await signOut('keep');
    setNetworkSim({ offline: false });
    await signInAs('owner');
    const sent = spyOnSends();
    await pushOutbox();
    await pushOutbox();
    expect(sent.some((x) => x.id === sale.id)).toBe(false);
    expect((await db().outbox.toArray()).find((o) => o.id === sale.id)?.status).toBe('pending');
  });
});
