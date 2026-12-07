import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import { setNetworkSim } from '@/lib/api/mock/network';
import { signIn } from '@/lib/auth/account';
import { loadAlerts, localAlerts, markAlertsRead, savedAlerts, unreadAlertCount } from '@/lib/alerts/alerts';
import { pullChanges } from '@/lib/sync/engine';
import { recordSale } from '@/lib/sync/actions';
import { loadLocalView } from '@/lib/sync/local-stock';
import { acct, registerAccountSetup, signInAs, uid } from './account-helpers';

/** FE-15.1 regression tests: alerts centre online/offline, isolation, roles. Mock backend only. */
registerAccountSetup();

describe('alerts centre: current when online, saved (worked out on the phone) when offline', () => {
  it('AUD-ALRT-01 alerts worked out on the phone match the shop\'s exactly (same ids and wording)', async () => {
    await signInAs('owner');
    await pullChanges();
    const shop = await acct.client.listAlerts();
    const phoneSide = await localAlerts();
    expect(shop.length).toBeGreaterThan(0);
    const norm = (xs: typeof shop) => xs.map(({ id, kind, productId, message }) => ({ id, kind, productId, message })).sort((a, b) => a.id.localeCompare(b.id));
    expect(norm(phoneSide)).toEqual(norm(shop));
  });

  it('AUD-ALRT-02 online: "current"; offline: "saved" with the last check time; reconnecting: "current" again', async () => {
    await signInAs('owner');
    await pullChanges();
    const online = await loadAlerts();
    expect(online).toMatchObject({ source: 'current' });
    setNetworkSim({ offline: true });
    const offline = await loadAlerts();
    expect(offline).toMatchObject({ source: 'saved', reason: 'offline', checkedAt: online.checkedAt });
    expect(offline.alerts.map((a) => a.id).sort()).toEqual(online.alerts.map((a) => a.id).sort());
    setNetworkSim({ offline: false });
    expect(await loadAlerts()).toMatchObject({ source: 'current' });
  });

  it('AUD-ALRT-02b the instant saved list (shown while asking the shop) is labelled "checking" and carries the last check time', async () => {
    await signInAs('owner');
    await pullChanges();
    const first = await loadAlerts();
    const saved = await savedAlerts();
    expect(saved).toMatchObject({ source: 'saved', checking: true, checkedAt: first.checkedAt });
    expect(saved.alerts.map((a) => a.id).sort()).toEqual(first.alerts.map((a) => a.id).sort());
  });

  it('AUD-ALRT-03 offline, the saved list includes this phone\'s own unsent changes', async () => {
    await signInAs('owner');
    await pullChanges();
    const view = await loadLocalView();
    const p = view.products.find((x) => x.reorderLevelBase > 0 && (view.levels.get(x.id)?.qtyOnHandBase ?? 0) > x.reorderLevelBase)!;
    const base = p.units.find((u) => u.isBase)!;
    const qty = view.levels.get(p.id)!.qtyOnHandBase;
    setNetworkSim({ offline: true });
    expect((await loadAlerts()).alerts.some((a) => a.id.startsWith(`low:${p.id}:`))).toBe(false);
    await recordSale(p, base, qty); // sell it all, offline
    const saved = await loadAlerts();
    expect(saved.source).toBe('saved');
    expect(saved.alerts.find((a) => a.id.startsWith(`low:${p.id}:`))?.message).toBe(`${p.name}: none left`);
  });

  it('AUD-ALRT-04 read marks and the alerts cache belong to the person: gone after switching', async () => {
    await signInAs('owner');
    await pullChanges();
    const all = await loadAlerts();
    expect(await unreadAlertCount()).toBe(all.alerts.length);
    await markAlertsRead(all.alerts.map((a) => a.id));
    expect(await unreadAlertCount()).toBe(0);
    await signInAs('manager');
    await pullChanges();
    expect(await unreadAlertCount()).toBe(all.alerts.length); // nothing carried over
    setNetworkSim({ offline: true });
    expect((await loadAlerts()).checkedAt).toBeUndefined(); // the owner's last check isn't shown to the manager
  });
});

describe('isolation and roles', () => {
  it('AUD-ALRT-05 another shop never sees the demo shop\'s alerts, online or offline', async () => {
    await signInAs('owner');
    await pullChanges();
    expect((await loadAlerts()).alerts.length).toBeGreaterThan(0);
    const b = await acct.client.register({ registrationCode: 'PILOT-CODE', ownerName: 'Bisi', email: `${uid('bisi')}@example.test`, password: 'bisi-password', businessName: `Bisi ${uid('s')}`, currency: 'NGN', timezone: 'Africa/Lagos' });
    await signIn(b);
    await pullChanges();
    expect(await loadAlerts()).toMatchObject({ source: 'current', alerts: [] });
    setNetworkSim({ offline: true });
    expect(await loadAlerts()).toMatchObject({ source: 'saved', alerts: [] });
    expect(await unreadAlertCount()).toBe(0);
  });

  it('AUD-ALRT-06 an attendant gets stock alerts but never cost', async () => {
    await signInAs('attendant');
    await pullChanges();
    const r = await loadAlerts();
    expect(r.alerts.length).toBeGreaterThan(0);
    expect(JSON.stringify(r)).not.toMatch(/cost|Minor|value/i);
  });
});
