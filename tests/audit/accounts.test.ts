import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import { SessionExpiredError, type StockEvent } from '@/lib/api/contract';
import { mockAuth } from '@/lib/api/mock/auth';
import { mockServerFor } from '@/lib/api/mock/server';
import { getAuthState, getSession, setSession } from '@/lib/auth/session';
import { signIn } from '@/lib/auth/account';
import { localDate } from '@/lib/domain/dates';
import { pullChanges } from '@/lib/sync/engine';
import { loadLocalView } from '@/lib/sync/local-stock';
import { acct, loginAs, phone, registerAccountSetup, signInAs, uid } from './account-helpers';

registerAccountSetup();

const signupReq = (over: Partial<Parameters<ReturnType<typeof mockAuth>['signup']>[0]> = {}) => ({
  ownerName: 'Ada', phone: phone(), password: 'correct horse', businessName: `Ada's Afro Shop ${uid('s')}`, currency: 'GBP' as const, ...over,
});

describe('sign-up, sign-in and invites (FE-05, mock implementation of PENDING endpoints)', () => {
  it('AUD-ACCT-01 sign-up creates a new shop with its own empty data and chosen currency', async () => {
    const s = await acct.client.signup(signupReq());
    expect(s.user.role).toBe('owner');
    expect(s.business.currency).toBe('GBP');
    await signIn(s);
    const pull = await pullChanges();
    expect(pull.products).toEqual([]); // nothing from the demo shop
    expect(JSON.stringify(pull)).not.toContain('Mama Ngozi');
    expect(pull.users.map((u) => u.name)).toEqual(['Ada']);
  });

  it('AUD-ACCT-02 sign-up refuses a phone number already in use, and bad input', async () => {
    const req = signupReq();
    await acct.client.signup(req);
    await expect(acct.client.signup({ ...req, businessName: 'Other' })).rejects.toMatchObject({ status: 409, code: 'phone_in_use' });
    await expect(acct.client.signup(signupReq({ phone: '0801 234 5678' }))).rejects.toMatchObject({ status: 400, code: 'invalid_phone' });
    await expect(acct.client.signup(signupReq({ password: 'short' }))).rejects.toMatchObject({ status: 400, code: 'weak_password' });
  });

  it('AUD-ACCT-03 sign-in checks the password and accepts the phone number in any common format', async () => {
    await expect(acct.client.login('+2348000000001', 'wrong-password')).rejects.toMatchObject({ status: 401, code: 'invalid_credentials' });
    const s = await acct.client.login('+234 800 000 0001', 'demo1234');
    expect(s.user.name).toBe('Ngozi');
  });

  it('AUD-ACCT-04 owner invites an attendant; the code + phone create their account in the same shop, once', async () => {
    await signInAs('owner');
    const p = phone();
    const invite = await acct.client.createInvite({ name: 'Kemi', phone: p, role: 'attendant' });
    expect(invite.code).toMatch(/^\d{6}$/);
    expect((await acct.client.listStaff()).find((x) => x.id === invite.id)?.status).toBe('invited');
    const s = await acct.client.acceptInvite({ code: invite.code, phone: p, password: 'kemi-password' });
    expect(s.user).toMatchObject({ name: 'Kemi', role: 'attendant' });
    expect(s.business.id).toBe(getSession()!.business.id);
    expect((await acct.client.listStaff()).some((x) => x.name === 'Kemi' && x.status === 'active')).toBe(true);
    await expect(acct.client.acceptInvite({ code: invite.code, phone: p, password: 'again-again' })).rejects.toMatchObject({ status: 400, code: 'invalid_code' });
  });

  it('AUD-ACCT-05 an expired code or the wrong phone number is refused', async () => {
    await signInAs('owner');
    const p = phone();
    const invite = await acct.client.createInvite({ name: 'Late', phone: p, role: 'attendant' });
    await expect(acct.client.acceptInvite({ code: invite.code, phone: phone(), password: 'whatever1' })).rejects.toMatchObject({ code: 'invalid_code' });
    await mockAuth().__expireInvite(invite.id);
    await expect(acct.client.acceptInvite({ code: invite.code, phone: p, password: 'whatever1' })).rejects.toMatchObject({ status: 410, code: 'code_expired' });
  });
});

describe('role restrictions enforced by the mock service (FE-10 / BE-05)', () => {
  it('AUD-ROLE-01 staff rules: attendants none; managers attendants only; nobody removes the owner or themselves', async () => {
    await signInAs('attendant');
    await expect(acct.client.listStaff()).rejects.toMatchObject({ status: 403 });
    await expect(acct.client.createInvite({ name: 'X', phone: phone(), role: 'attendant' })).rejects.toMatchObject({ status: 403 });
    await signInAs('manager');
    await expect(acct.client.createInvite({ name: 'Y', phone: phone(), role: 'manager' })).rejects.toMatchObject({ status: 403 });
    await expect(acct.client.createInvite({ name: 'Z', phone: phone(), role: 'attendant' })).resolves.toMatchObject({ role: 'attendant' });
    const staff = await acct.client.listStaff();
    const owner = staff.find((x) => x.role === 'owner')!;
    const otherManager = staff.find((x) => x.role === 'manager' && x.id !== getSession()!.user.id);
    await expect(acct.client.revokeStaff(owner.id)).rejects.toMatchObject({ status: 403 });
    await expect(acct.client.revokeStaff(getSession()!.user.id)).rejects.toMatchObject({ status: 403 });
    if (otherManager) await expect(acct.client.revokeStaff(otherManager.id)).rejects.toMatchObject({ status: 403 });
  });

  it('AUD-ROLE-02 the role comes from the mock registry, not from what the phone claims', async () => {
    const att = await loginAs('attendant');
    // A tampered phone: profile says "owner" for the attendant's account.
    setSession({ ...att, user: { ...att.user, role: 'owner' } });
    await expect(acct.client.getReportSummary({ from: localDate(), to: localDate() })).rejects.toMatchObject({ status: 403 });
    const pull = await acct.client.pull(null);
    expect(JSON.stringify(pull)).not.toContain('"costPerBaseMinor"');
    await expect(acct.client.listStaff()).rejects.toMatchObject({ status: 403 });
  });

  it('AUD-ROLE-03 a removed person loses access at once: their calls end the session, and they cannot sign in', async () => {
    await signInAs('owner');
    const p = phone();
    const inv = await acct.client.createInvite({ name: 'Temp', phone: p, role: 'attendant' });
    const temp = await acct.client.acceptInvite({ code: inv.code, phone: p, password: 'temp-password' });
    await acct.client.revokeStaff(temp.user.id); // still the owner signed in
    await signIn(temp);
    await expect(acct.client.listAlerts()).rejects.toBeInstanceOf(SessionExpiredError);
    expect(getAuthState()).toBe('expired');
    await expect(acct.client.login(p, 'temp-password')).rejects.toMatchObject({ status: 403, code: 'removed' });
  });
});

describe('cross-user and cross-shop access on the mock server (FE-10.2 / readiness A9)', () => {
  it('AUD-ISO-01 a shop never sees or receives another shop\'s data', async () => {
    const b = await acct.client.signup(signupReq());
    await signInAs('owner'); // demo shop A
    await pullChanges();
    const aProduct = (await loadLocalView()).products[0];
    // Shop B's owner tries to send an event for shop A's product, stamped with shop A's id.
    await signIn(b);
    const forged: StockEvent = { id: uid('evt'), type: 'sale', businessId: (await loginAs('owner')).business.id, productId: aProduct.id, deviceId: 'x', userId: b.user.id, occurredAt: new Date().toISOString(), payload: { unitId: aProduct.units[0].id, qty: 1, qtyBase: 1, unitPriceMinor: 1, totalMinor: 1 } };
    const res = await acct.client.pushEvents({ deviceId: 'x', events: [forged] });
    expect(res.rejected.map((r) => r.code)).toEqual(['wrong_business']);
    expect((await acct.client.pull(null)).products).toEqual([]);
    const bServer = mockServerFor(b.business);
    expect(bServer.business.id).toBe(b.business.id);
  });

  it('AUD-ISO-02 the server refuses an event made by someone other than the sender', async () => {
    const owner = await signInAs('owner');
    await pullChanges();
    const p = (await loadLocalView()).products[0];
    const att = await loginAs('attendant');
    const e: StockEvent = { id: uid('evt'), type: 'sale', businessId: owner.business.id, productId: p.id, deviceId: 'x', userId: att.user.id, occurredAt: new Date().toISOString(), payload: { unitId: p.units[0].id, qty: 1, qtyBase: p.units[0].factor, unitPriceMinor: 1, totalMinor: 1 } };
    const res = await acct.client.pushEvents({ deviceId: 'x', events: [e] });
    expect(res.rejected.map((r) => r.code)).toEqual(['user_mismatch']);
  });

});
