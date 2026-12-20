import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import type { AuditEntry, ProductWithUnits } from '@/lib/api/contract';
import { describeAudit } from '@/lib/domain/audit';
import { acct, phone, registerAccountSetup, signInAs, uid } from './account-helpers';

registerAccountSetup();

const entry = (over: Partial<AuditEntry>): AuditEntry => ({
  id: 'a1', at: '2026-12-20T10:00:00.000Z', action: 'auth.signed_in', outcome: 'success',
  actor: { id: 'u1', name: 'Ada' }, target: null, details: {}, ...over,
});

describe('describeAudit: plain sentences for the audit log', () => {
  it('names people, roles (Admin/Staff) and products', () => {
    expect(describeAudit(entry({ details: { via: 'email' } }))).toEqual({ title: 'Ada signed in', detail: 'With email' });
    expect(describeAudit(entry({ action: 'staff.created', target: { id: 'u2', name: 'Bisi' }, details: { role: 'manager' } })))
      .toEqual({ title: 'Ada added Bisi', detail: 'As Admin' });
    expect(describeAudit(entry({ action: 'staff.updated', target: { id: 'u2', name: 'Bisi' }, details: { fromRole: 'manager', toRole: 'attendant', fromStatus: 'active', toStatus: 'deactivated', renamed: false } })))
      .toEqual({ title: 'Ada updated Bisi', detail: 'Role Admin → Staff · Deactivated' });
    expect(describeAudit(entry({ action: 'product.updated', details: { productId: 'p1', fields: 'name,reorderLevelBase' } }), (id) => (id === 'p1' ? 'Garri' : undefined)))
      .toEqual({ title: 'Ada edited “Garri”', detail: 'Changed name, low-stock level' });
    expect(describeAudit(entry({ action: 'product.deleted', details: { productId: 'gone' } })).title).toBe('Ada deleted a product');
  });

  it('a failed sign-in names the account, not a signed-in person', () => {
    expect(describeAudit(entry({ action: 'auth.sign_in_failed', outcome: 'denied', actor: null, target: { id: 'u2', name: 'Bisi' }, details: { reason: 'bad_password' } })))
      .toEqual({ title: 'Failed sign-in for Bisi', detail: 'wrong password' });
  });

  it('an unknown action still reads sensibly', () => {
    expect(describeAudit(entry({ action: 'thing.happened' })).title).toBe('Ada: thing happened');
  });
});

describe('demo backend audit log (same shapes as GET /audit)', () => {
  it('records staff, sign-ins and product changes once each, newest first, and filters by category', async () => {
    const owner = await signInAs('owner');
    const p = phone();
    await acct.client.createStaff({ role: 'attendant', displayName: 'Tolu', phone: p, temporaryPassword: 'tolu-temp-pass' });
    await acct.client.login(p, 'wrong-password-here').catch(() => undefined);

    const id = uid('prod');
    const product: ProductWithUnits = {
      id, name: 'Audit Yam', category: 'Tubers', reorderLevelBase: '0', isFavourite: false, updatedAt: new Date().toISOString(),
      units: [{ id: uid('unit'), productId: id, name: 'piece', factor: '1', isBase: true, sellPrice: '1.00' }],
    } as unknown as ProductWithUnits;
    await signInAs('owner');
    await acct.client.applyMutation(`m-${id}`, { kind: 'product.create', productId: id, product });
    await acct.client.applyMutation(`m-${id}`, { kind: 'product.create', productId: id, product }); // resent: recorded once

    const all = await acct.client.listAudit({ pageSize: 100 });
    const actions = all.entries.map((e) => e.action);
    expect(actions).toContain('staff.created');
    expect(actions).toContain('auth.sign_in_failed');
    expect(all.entries.filter((e) => e.action === 'product.created' && e.details.productId === id)).toHaveLength(1);
    const times = all.entries.map((e) => e.at);
    expect([...times].sort().reverse()).toEqual(times);
    expect(all.entries.find((e) => e.action === 'staff.created')?.actor?.name).toBe(owner.user.name);

    const access = await acct.client.listAudit({ category: 'access', pageSize: 100 });
    expect(access.entries.every((e) => e.action.startsWith('auth.') || e.action.startsWith('password.') || e.action.startsWith('session.'))).toBe(true);
  });

  it('staff (attendants) cannot read it', async () => {
    await signInAs('attendant');
    await expect(acct.client.listAudit()).rejects.toMatchObject({ status: 403 });
  });
});
