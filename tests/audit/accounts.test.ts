import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import { SessionExpiredError, type RegisterInput, type StockEvent } from '@/lib/api/contract';
import { mockAuth } from '@/lib/api/mock/auth';
import { mockServerFor } from '@/lib/api/mock/server';
import { can, getAuthState, getSession, setSession } from '@/lib/auth/session';
import { signIn } from '@/lib/auth/account';
import { localDate } from '@/lib/domain/dates';
import { pullChanges } from '@/lib/sync/engine';
import { loadLocalView } from '@/lib/sync/local-stock';
import { acct, loginAs, phone, registerAccountSetup, signInAs, uid } from './account-helpers';

registerAccountSetup();

const email = () => `${uid('owner')}@example.test`;
const registerReq = (over: Partial<RegisterInput> = {}): RegisterInput => ({
  registrationCode: 'PILOT-CODE', businessName: `Ada's Afro Shop ${uid('s')}`, currency: 'GBP', timezone: 'Europe/London',
  ownerName: 'Ada', email: email(), password: 'correct horse', ...over,
});
/** Owner invites an attendant; the person joins with the code. Returns their session and sign-in details. */
async function inviteAndJoin(displayName: string, password = `${displayName.toLowerCase()}-password`) {
  const invite = await acct.client.createInvite('attendant', displayName);
  const p = phone();
  const s = await acct.client.acceptInvite({ code: invite.code, displayName, phone: p, password });
  return { invite, s, phone: p, password };
}

describe('register, sign-in and invites (FE-05; mock with the real API shapes)', () => {
  it('AUD-ACCT-01 registering creates a new shop with its own empty data and chosen currency', async () => {
    const s = await acct.client.register(registerReq());
    expect(s.user.role).toBe('owner');
    expect(s.business.currency).toBe('GBP');
    expect(s.timezone).toBe('Europe/London');
    await signIn(s);
    const pull = await pullChanges();
    expect(pull.products).toEqual([]); // nothing from the demo shop
    expect(JSON.stringify(pull)).not.toContain('Mama Ngozi');
    expect(pull.users.map((u) => u.name)).toEqual(['Ada']);
  });

  it('AUD-ACCT-02 registering needs no code (open sign-up, D-073) but refuses an email already in use and bad input', async () => {
    const req = registerReq();
    await acct.client.register(req);
    await expect(acct.client.register({ ...req, businessName: 'Other' })).rejects.toMatchObject({ status: 409, code: 'email_in_use' });
    const { registrationCode: _none, ...noCode } = registerReq();
    expect((await acct.client.register(noCode)).user.role).toBe('owner');
    await expect(acct.client.register(registerReq({ email: 'not-an-email' }))).rejects.toMatchObject({ status: 400, code: 'invalid_email' });
    await expect(acct.client.register(registerReq({ password: 'short' }))).rejects.toMatchObject({ status: 400, code: 'weak_password' });
  });

  it('AUD-ACCT-07 owner adds an admin and staff directly (D-073); they must choose a password at first sign-in', async () => {
    await signInAs('owner');
    const adminPhone = phone();
    const admin = await acct.client.createStaff({ role: 'manager', displayName: 'Bisi', phone: adminPhone, temporaryPassword: 'bisi-temp-pass' });
    expect(admin).toMatchObject({ role: 'manager', displayName: 'Bisi', phone: adminPhone, awaitingFirstSignIn: true });
    const staff = await acct.client.createStaff({ role: 'attendant', displayName: 'Tolu', email: `${uid('tolu')}@example.test`, temporaryPassword: 'tolu-temp-pass' });
    expect(staff.role).toBe('attendant');

    // first sign-in: flagged; changing the password clears the flag and the old password stops working
    const s = await acct.client.login(adminPhone, 'bisi-temp-pass');
    expect(s.user.mustChangePassword).toBe(true);
    await signIn(s);
    await expect(acct.client.changePassword('wrong-temp-pass', 'bisi-own-password')).rejects.toMatchObject({ status: 401 });
    await acct.client.changePassword('bisi-temp-pass', 'bisi-own-password');
    expect((await acct.client.login(adminPhone, 'bisi-own-password')).user.mustChangePassword).toBe(false);
    await expect(acct.client.login(adminPhone, 'bisi-temp-pass')).rejects.toMatchObject({ status: 401 });
  });

  it('AUD-ACCT-08 an admin adds staff but not admins; staff add nobody; a phone or email is required', async () => {
    await signInAs('manager');
    await expect(acct.client.createStaff({ role: 'manager', displayName: 'No', phone: phone(), temporaryPassword: 'some-temp-pass' })).rejects.toMatchObject({ status: 403 });
    expect((await acct.client.createStaff({ role: 'attendant', displayName: 'Yes', phone: phone(), temporaryPassword: 'some-temp-pass' })).role).toBe('attendant');
    await expect(acct.client.createStaff({ role: 'attendant', displayName: 'Nobody', temporaryPassword: 'some-temp-pass' })).rejects.toMatchObject({ status: 400 });
    await signInAs('attendant');
    await expect(acct.client.createStaff({ role: 'attendant', displayName: 'No', phone: phone(), temporaryPassword: 'some-temp-pass' })).rejects.toMatchObject({ status: 403 });
  });

  it('AUD-ACCT-03 sign-in checks the password and accepts an email, or a phone number in any common format', async () => {
    await expect(acct.client.login('+2348000000001', 'wrong-password')).rejects.toMatchObject({ status: 401, code: 'invalid_credentials' });
    expect((await acct.client.login('+234 800 000 0001', 'demo1234')).user.name).toBe('Ngozi');
    const req = registerReq();
    await acct.client.register(req);
    expect((await acct.client.login(req.email.toUpperCase(), req.password)).user.name).toBe('Ada');
  });

  it('AUD-ACCT-04 owner invites an attendant; the code creates their account in the same shop, once', async () => {
    await signInAs('owner');
    const invite = await acct.client.createInvite('attendant', 'Kemi');
    expect(invite.code).toMatch(/^\d{6}$/);
    expect((await acct.client.listInvites()).find((x) => x.id === invite.id)?.status).toBe('pending');
    const p = phone();
    const s = await acct.client.acceptInvite({ code: invite.code, displayName: 'Kemi', phone: p, password: 'kemi-password' });
    expect(s.user).toMatchObject({ name: 'Kemi', role: 'attendant', phone: p });
    expect(s.business.id).toBe(getSession()!.business.id);
    expect((await acct.client.listStaff()).some((x) => x.displayName === 'Kemi' && x.status === 'active')).toBe(true);
    expect((await acct.client.listInvites()).find((x) => x.id === invite.id)?.status).toBe('accepted');
    await expect(acct.client.acceptInvite({ code: invite.code, displayName: 'Again', phone: phone(), password: 'again-again' })).rejects.toMatchObject({ status: 400, code: 'invalid_code' });
  });

  it('AUD-ACCT-05 an expired or revoked code is refused, and joining needs a phone or an email', async () => {
    await signInAs('owner');
    const invite = await acct.client.createInvite('attendant', 'Late');
    await expect(acct.client.acceptInvite({ code: invite.code, displayName: 'Late', password: 'whatever12' })).rejects.toMatchObject({ code: 'missing_contact' });
    await mockAuth().__expireInvite(invite.id);
    await expect(acct.client.acceptInvite({ code: invite.code, displayName: 'Late', phone: phone(), password: 'whatever12' })).rejects.toMatchObject({ status: 410, code: 'code_expired' });
    const other = await acct.client.createInvite('attendant');
    await acct.client.revokeInvite(other.id);
    await expect(acct.client.acceptInvite({ code: other.code, displayName: 'X', phone: phone(), password: 'whatever12' })).rejects.toMatchObject({ code: 'invalid_code' });
  });

  it('AUD-ACCT-06 a reset code from the owner sets a new password, once', async () => {
    await signInAs('owner');
    const { s, phone: p } = await inviteAndJoin('Bisi');
    const { code } = await acct.client.issueResetCode(s.user.id);
    await acct.client.resetPassword(code, 'brand-new-password');
    expect((await acct.client.login(p, 'brand-new-password')).user.id).toBe(s.user.id);
    await expect(acct.client.login(p, 'bisi-password')).rejects.toMatchObject({ status: 401 });
    await expect(acct.client.resetPassword(code, 'another-password')).rejects.toMatchObject({ code: 'invalid_code' });
  });
});

describe('role restrictions enforced by the mock service (FE-10 / BE-05, D-012)', () => {
  it('AUD-ROLE-01 staff rules: attendants none; managers attendants only; nobody changes the owner or themselves', async () => {
    await signInAs('attendant');
    await expect(acct.client.listStaff()).rejects.toMatchObject({ status: 403 });
    await expect(acct.client.createInvite('attendant')).rejects.toMatchObject({ status: 403 });
    await signInAs('manager');
    await expect(acct.client.createInvite('manager')).rejects.toMatchObject({ status: 403 });
    await expect(acct.client.createInvite('attendant', 'Z')).resolves.toMatchObject({ role: 'attendant' });
    const staff = await acct.client.listStaff();
    const owner = staff.find((x) => x.role === 'owner')!;
    const attendant = staff.find((x) => x.role === 'attendant')!;
    await expect(acct.client.updateStaff(owner.id, { status: 'deactivated' })).rejects.toMatchObject({ status: 403 });
    await expect(acct.client.updateStaff(getSession()!.user.id, { status: 'deactivated' })).rejects.toMatchObject({ status: 403 });
    await expect(acct.client.updateStaff(attendant.id, { role: 'manager' })).rejects.toMatchObject({ status: 403 }); // owner only
    await expect(acct.client.issueResetCode(owner.id)).rejects.toMatchObject({ status: 403 });
  });

  it('AUD-ROLE-02 the role comes from the mock registry, not from what the phone claims', async () => {
    const att = await loginAs('attendant');
    // A tampered phone: profile says "owner" (with owner permissions) for the attendant's account.
    setSession({ ...att, user: { ...att.user, role: 'owner' }, permissions: ['cost.view', 'report.view', 'staff.manage_attendants'] });
    await expect(acct.client.getReportSummary({ from: localDate(), to: localDate() })).rejects.toMatchObject({ status: 403 });
    const pull = await acct.client.pull(null);
    expect(JSON.stringify(pull)).not.toContain('"costPerBaseMinor"');
    await expect(acct.client.listStaff()).rejects.toMatchObject({ status: 403 });
  });

  it('AUD-ROLE-03 a deactivated person loses access at once: their calls end the session, and they cannot sign in until reactivated', async () => {
    await signInAs('owner');
    const { s: temp, phone: p, password } = await inviteAndJoin('Temp');
    await acct.client.updateStaff(temp.user.id, { status: 'deactivated' }); // still the owner signed in
    expect((await acct.client.listStaff()).find((x) => x.id === temp.user.id)?.status).toBe('deactivated');
    await signIn(temp);
    await expect(acct.client.listAlerts()).rejects.toBeInstanceOf(SessionExpiredError);
    expect(getAuthState()).toBe('expired');
    await expect(acct.client.login(p, password)).rejects.toMatchObject({ status: 403, code: 'deactivated' });
    await signInAs('owner');
    await acct.client.updateStaff(temp.user.id, { status: 'active' });
    expect((await acct.client.login(p, password)).user.id).toBe(temp.user.id);
  });

  it('AUD-ROLE-04 D-012: attendants cannot record deliveries or confirm counts, on the phone or on the server', async () => {
    const att = await signInAs('attendant');
    expect(can('attendant', 'recordDelivery')).toBe(false);
    expect(can('attendant', 'submitCount')).toBe(false);
    expect(can('owner', 'submitCount')).toBe(true);
    await pullChanges();
    const p = (await loadLocalView()).products[0];
    const base = { businessId: att.business.id, productId: p.id, deviceId: 'x', userId: att.user.id, occurredAt: new Date().toISOString() };
    const res = await acct.client.pushEvents({ deviceId: 'x', events: [
      { ...base, id: uid('evt'), type: 'stock_in', payload: { batchId: uid('batch'), unitId: p.units[0].id, qty: 1, qtyBase: 1 } } as StockEvent,
      { ...base, id: uid('evt'), type: 'count', payload: { countSessionId: uid('count'), expectedBase: 1, countedBase: 1, unitId: p.units[0].id, countedQty: 1 } } as StockEvent,
    ] });
    expect(res.rejected.map((r) => r.code)).toEqual(['forbidden', 'forbidden']);
  });
});

describe('cross-user and cross-shop access on the mock server (FE-10.2 / readiness A9)', () => {
  it('AUD-ISO-01 a shop never sees or receives another shop\'s data', async () => {
    const b = await acct.client.register(registerReq());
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
