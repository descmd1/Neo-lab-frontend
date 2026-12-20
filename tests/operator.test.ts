import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearOperatorSession, createRegistrationInvite, getOperatorSession, listRegistrationInvites, operatorChangePassword,
  operatorConfirmEnrolment, operatorErrorMessage, operatorLogin, operatorLogout, operatorVerify, revokeRegistrationInvite,
  OperatorApiError, OperatorNetworkError,
} from '@/lib/operator/client';
import { ApiError, NetworkError } from '@/lib/api/contract';
import { REGISTRATION_CODE, registrationErrorMessage, suggestPassword } from '@/lib/domain/auth';
import { HttpApiClient } from '@/lib/api/http-client';
import { markPasswordChosen, getSession, setSession } from '@/lib/auth/session';

/**
 * Platform Operator client (backend PLATFORM_OPERATOR_FRONTEND_API_HANDOVER.md).
 * The operator token must live in memory only and be dropped on any 401.
 */

interface Call { url: string; method: string; headers: Record<string, string>; body: unknown; credentials?: string; cache?: string }
let calls: Call[] = [];
let replies: Array<{ status: number; body?: unknown }> = [];
const storageWrites: string[] = [];
const fakeStorage = () => ({ setItem: (k: string) => storageWrites.push(k), getItem: () => null, removeItem: () => undefined, clear: () => undefined, key: () => null, length: 0 });

beforeEach(() => {
  calls = [];
  replies = [];
  storageWrites.length = 0;
  clearOperatorSession();
  vi.stubGlobal('localStorage', fakeStorage());
  vi.stubGlobal('sessionStorage', fakeStorage());
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({
      url, method: init.method ?? 'GET', headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : undefined, credentials: init.credentials, cache: init.cache,
    });
    const r = replies.shift() ?? { status: 500 };
    return new Response(r.status === 204 ? null : JSON.stringify(r.body ?? {}), { status: r.status, headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

const active = { status: 'active', sessionToken: 'ops.active-token', expiresAt: '2026-12-19T20:00:00Z', idleExpiresAt: '2026-12-19T12:15:00Z' };

describe('operator sign-in', () => {
  it('password → code → active: each step uses the token from the previous one, and nothing is stored', async () => {
    replies.push({ status: 200, body: { status: 'mfa_required', sessionToken: 'ops.pending', expiresAt: '2026-12-19T12:05:00Z' } }, { status: 200, body: active });
    expect(await operatorLogin('  ops@example.com ', 'a long password 1')).toBe('mfa_required');
    expect(calls[0]).toMatchObject({ url: '/platform/operator/auth/login', method: 'POST', body: { email: 'ops@example.com', password: 'a long password 1' } });
    expect(calls[0]!.headers.Authorization).toBeUndefined();
    expect(getOperatorSession()).toMatchObject({ token: 'ops.pending', stage: 'mfa_required' });

    expect(await operatorVerify({ code: ' 123456 ' })).toBe('active');
    expect(calls[1]).toMatchObject({ url: '/platform/operator/auth/mfa/verify', body: { code: '123456' } });
    expect(calls[1]!.headers.Authorization).toBe('Bearer ops.pending');
    expect(getOperatorSession()).toMatchObject({ token: 'ops.active-token', stage: 'active' });

    expect(storageWrites).toEqual([]); // memory only: never localStorage / sessionStorage
    expect(calls.every((c) => c.credentials === 'omit' && c.cache === 'no-store')).toBe(true);
  });

  it('a recovery code replaces the authenticator: the next step is set-up, which returns new recovery codes', async () => {
    replies.push(
      { status: 200, body: { status: 'mfa_required', sessionToken: 'ops.p1', expiresAt: 'x' } },
      { status: 200, body: { status: 'mfa_enrolment_required', sessionToken: 'ops.p2', expiresAt: 'x' } },
      { status: 200, body: { ...active, recoveryCodes: Array.from({ length: 10 }, (_, i) => `code-${i}`) } },
    );
    await operatorLogin('ops@example.com', 'pw');
    expect(await operatorVerify({ recoveryCode: 'a1b2-c3d4-e5f6' })).toBe('mfa_enrolment_required');
    expect(calls[1]!.body).toEqual({ recoveryCode: 'a1b2-c3d4-e5f6' });
    expect(getOperatorSession()?.token).toBe('ops.p2');
    expect(await operatorConfirmEnrolment('654321')).toHaveLength(10);
    expect(calls[2]!.headers.Authorization).toBe('Bearer ops.p2');
    expect(getOperatorSession()?.stage).toBe('active');
  });

  it('changing the password ends the session (sign in again)', async () => {
    replies.push({ status: 200, body: { status: 'password_change_required', sessionToken: 'ops.p', expiresAt: 'x' } }, { status: 204 });
    await operatorLogin('ops@example.com', 'temporary');
    await operatorChangePassword({ currentPassword: 'temporary', newPassword: 'my own long password' });
    expect(calls[1]!.body).toEqual({ currentPassword: 'temporary', newPassword: 'my own long password' });
    expect(getOperatorSession()).toBeNull();
  });

  it('any 401 with a session drops the token; a wrong password at login keeps no session', async () => {
    replies.push({ status: 401, body: { code: 'invalid_credentials', message: 'x' } });
    await expect(operatorLogin('ops@example.com', 'wrong')).rejects.toBeInstanceOf(OperatorApiError);
    expect(getOperatorSession()).toBeNull();

    replies.push({ status: 200, body: { status: 'mfa_required', sessionToken: 'ops.p', expiresAt: 'x' } }, { status: 200, body: active }, { status: 401, body: { code: 'unauthenticated' } });
    await operatorLogin('ops@example.com', 'right');
    await operatorVerify({ code: '123456' });
    await expect(listRegistrationInvites()).rejects.toMatchObject({ status: 401 });
    expect(getOperatorSession()).toBeNull();
  });

  it('logout drops the token even when the server cannot be reached', async () => {
    replies.push({ status: 200, body: { status: 'mfa_required', sessionToken: 'ops.p', expiresAt: 'x' } }, { status: 200, body: active });
    await operatorLogin('ops@example.com', 'pw');
    await operatorVerify({ code: '123456' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    await expect(operatorLogout()).rejects.toBeInstanceOf(OperatorNetworkError);
    expect(getOperatorSession()).toBeNull();
  });
});

describe('registration invitations', () => {
  beforeEach(async () => {
    replies.push({ status: 200, body: { status: 'mfa_required', sessionToken: 'ops.p', expiresAt: 'x' } }, { status: 200, body: active });
    await operatorLogin('ops@example.com', 'pw');
    await operatorVerify({ code: '123456' });
    calls = [];
  });

  it('create sends only email, validityDays and a non-empty note, with the active token', async () => {
    replies.push({ status: 201, body: { id: 'i1', code: 'reg.x', email: 'owner@shop.ng', status: 'UNUSED' } });
    const c = await createRegistrationInvite({ email: ' owner@shop.ng ', validityDays: 14, note: '  ' });
    expect(c.code).toBe('reg.x');
    expect(calls[0]).toMatchObject({ url: '/platform/operator/registration-invites', method: 'POST', body: { email: 'owner@shop.ng', validityDays: 14 } });
    expect(calls[0]!.headers.Authorization).toBe('Bearer ops.active-token');
  });

  it('list uses page and pageSize; revoke is a POST to …/revoke', async () => {
    replies.push({ status: 200, body: { items: [], page: 2, pageSize: 20, total: 21 } }, { status: 200, body: { id: 'i1', status: 'REVOKED' } });
    await listRegistrationInvites(2, 20);
    await revokeRegistrationInvite('i1');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET /platform/operator/registration-invites?page=2&pageSize=20',
      'POST /platform/operator/registration-invites/i1/revoke',
    ]);
  });
});

describe('plain-language messages', () => {
  it('operator errors follow the handover status table', () => {
    expect(operatorErrorMessage(new OperatorApiError(401, 'invalid_credentials', 'x'), 'login')).toBe('The email or password is not correct.');
    expect(operatorErrorMessage(new OperatorApiError(400, 'invalid_code', 'x'), 'code')).toMatch(/wait for the next code/);
    expect(operatorErrorMessage(new OperatorApiError(409, 'conflict', 'x'), 'revoke')).toMatch(/can no longer be revoked/);
    expect(operatorErrorMessage(new OperatorApiError(503, 'service_unavailable', 'x'), 'login')).toMatch(/not set up on this server/);
    expect(operatorErrorMessage(new OperatorApiError(403, 'account_deactivated', 'x'), 'login')).toMatch(/disabled/);
    expect(operatorErrorMessage(new OperatorApiError(400, 'validation_failed', 'x', [{ message: 'email must be an email' }]), 'invite')).toBe('email must be an email');
  });

  it('registration errors use the agreed wording; a failed registration never spends the code', () => {
    expect(registrationErrorMessage(new ApiError(400, 'invalid_code', 'x'))).toBe('This code is not valid for this email address. Check both, or ask for a new code.');
    expect(registrationErrorMessage(new ApiError(410, 'code_used', 'x'))).toBe('This code has already been used.');
    expect(registrationErrorMessage(new ApiError(410, 'code_expired', 'x'))).toBe('This code has expired. Ask for a new one.');
    expect(registrationErrorMessage(new ApiError(409, 'conflict', 'x'))).toMatch(/already has an account/);
    expect(registrationErrorMessage(new NetworkError('Server 502'))).toMatch(/safe to try again/);
    expect(registrationErrorMessage(new ApiError(400, 'validation_failed', 'password too common'))).toBeNull(); // shown as the server says
  });

  it('recognises a registration code: "reg." + 43 characters', () => {
    expect(REGISTRATION_CODE.test(`reg.${'A1-_'.repeat(10)}abc`)).toBe(true);
    expect(REGISTRATION_CODE.test('123456')).toBe(false);
    expect(REGISTRATION_CODE.test(`reg.${'A'.repeat(42)}`)).toBe(false);
  });
});

describe('open sign-up and direct staff accounts (backend D-073)', () => {
  it('suggests a readable 14-character temporary password without look-alike characters', () => {
    const p = suggestPassword();
    expect(p).toMatch(/^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/);
    expect(suggestPassword(() => 0)).toBe('aaaa-aaaa-aaaa');
  });

  it('register sends no registrationCode when none is given; createStaff sends only the given contact', async () => {
    replies.push({ status: 400, body: { code: 'validation_failed' } }, { status: 201, body: { id: 's1', role: 'attendant' } }); // register stops at its first call
    const client = new HttpApiClient('');
    await client.register({ businessName: 'Shop', currency: 'NGN', timezone: 'Africa/Lagos', ownerName: 'Ada', email: 'ada@shop.ng', password: 'a long password 1' }).catch(() => undefined);
    expect(calls[0]).toMatchObject({ url: '/auth/register', method: 'POST' });
    expect(calls[0]!.body).not.toHaveProperty('registrationCode');
    setSession({ accessToken: 'jwt.a.b', refreshToken: 'r', expiresAt: Date.now() + 600_000, user: { id: 'u', name: 'Ada', role: 'owner' }, business: { id: 'b', name: 'Shop', currency: 'NGN', createdAt: '' } });
    await client.createStaff({ role: 'attendant', displayName: ' Tolu ', phone: '+2348012345678', email: '  ', temporaryPassword: 'tolu-temp-pass' });
    expect(calls[1]).toMatchObject({ url: '/staff', method: 'POST', body: { role: 'attendant', displayName: 'Tolu', phone: '+2348012345678', temporaryPassword: 'tolu-temp-pass' } });
    expect(calls[1]!.body).not.toHaveProperty('email');
    setSession(null);
  });

  it('markPasswordChosen clears the "choose your password" flag on the saved profile', () => {
    setSession({ accessToken: 'jwt.a.b', refreshToken: 'r', expiresAt: Date.now() + 600_000, user: { id: 'u', name: 'Tolu', role: 'attendant', mustChangePassword: true }, business: { id: 'b', name: 'Shop', currency: 'NGN', createdAt: '' } });
    expect(getSession()!.user.mustChangePassword).toBe(true);
    markPasswordChosen();
    expect(getSession()!.user.mustChangePassword).toBe(false);
    setSession(null);
  });
});
