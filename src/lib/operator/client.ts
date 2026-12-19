import { API_URL } from '../api';

/**
 * Platform Operator API (backend PLATFORM_OPERATOR_FRONTEND_API_HANDOVER.md, D-070 to D-072).
 *
 * Deliberately separate from the business session:
 *  - the operator token is an opaque `ops.…` bearer token with no refresh;
 *  - it lives in MEMORY ONLY (this module): never localStorage, sessionStorage, cookies or IndexedDB,
 *    so closing or reloading the tab signs the operator out;
 *  - any 401 from an operator route drops it, and the screen goes back to sign-in (never auto-retried).
 */

export type OperatorStage = 'password_change_required' | 'mfa_enrolment_required' | 'mfa_required' | 'active';

export interface OperatorSession {
  token: string;
  stage: OperatorStage;
  /** pending step deadline, or the active session's absolute end */
  expiresAt: string;
  /** active only: ends after 15 minutes without use (each request extends it) */
  idleExpiresAt?: string;
}

export interface OperatorMe {
  operatorId: string;
  handle: string;
  displayName: string;
  stage: 'password_change' | 'mfa_enrolment' | 'mfa_required' | 'active';
  expiresAt: string;
  idleExpiresAt: string;
}

export type InviteStatus = 'UNUSED' | 'USED' | 'EXPIRED' | 'REVOKED';

export interface RegistrationInvite {
  id: string;
  email: string;
  status: InviteStatus;
  note: string;
  issuedBy: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
}

/** `code` exists ONLY in the create response: show it once, never store it. */
export interface CreatedRegistrationInvite extends RegistrationInvite {
  code: string;
}

export interface RegistrationInvitePage {
  items: RegistrationInvite[];
  page: number;
  pageSize: number;
  total: number;
}

export interface FieldDetail { field?: string; rule?: string; message?: string }

/** A 4xx/5xx answer from an operator route, with the server's `code` and field `details`. */
export class OperatorApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details: FieldDetail[] = []) {
    super(message);
    this.name = 'OperatorApiError';
  }
}

/** The server could not be reached (offline, asleep, timeout). */
export class OperatorNetworkError extends Error {
  constructor() {
    super('Cannot reach the server. It may be starting up — wait a moment and try again.');
    this.name = 'OperatorNetworkError';
  }
}

// ---------- in-memory session (never persisted) ----------

let current: OperatorSession | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function getOperatorSession(): OperatorSession | null {
  return current;
}

export function onOperatorSessionChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function setSession(s: OperatorSession | null): void {
  current = s;
  emit();
}

/** Drops the operator token from memory (sign-out, 401, password changed). */
export function clearOperatorSession(): void {
  setSession(null);
}

// ---------- transport ----------

const TIMEOUT_MS = 60_000; // a sleeping free-tier server can take most of a minute to wake

async function call<T>(method: string, path: string, body?: unknown, opts: { token?: string | null } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = opts.token === undefined ? current?.token ?? null : opts.token;
  if (token) headers.Authorization = `Bearer ${token}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
      cache: 'no-store',
      credentials: 'omit', // the operator token is a bearer token; no cookies are involved
    });
  } catch {
    throw new OperatorNetworkError();
  } finally {
    clearTimeout(timer);
  }
  if (res.ok) {
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }
  let code = 'error';
  let message = res.statusText || 'Something went wrong.';
  let details: FieldDetail[] = [];
  try {
    const j = (await res.json()) as { code?: string; message?: string; details?: FieldDetail[] };
    code = j.code ?? code;
    message = j.message ?? message;
    details = Array.isArray(j.details) ? j.details : [];
  } catch { /* not JSON */ }
  // A 401 on any call made WITH a session means it ended (expired, revoked, wrong stage, disabled).
  if (res.status === 401 && token) clearOperatorSession();
  throw new OperatorApiError(res.status, code, message, details);
}

// ---------- sign-in steps ----------

interface LoginResponse { status: Exclude<OperatorStage, 'active'>; sessionToken: string; expiresAt: string }
interface ActiveResponse { status: 'active'; sessionToken: string; expiresAt: string; idleExpiresAt: string }

/** Step 1: email and password. Returns the next step; the token returned is a PENDING token for that step only. */
export async function operatorLogin(email: string, password: string): Promise<OperatorStage> {
  const r = await call<LoginResponse>('POST', '/platform/operator/auth/login', { email: email.trim(), password }, { token: null });
  setSession({ token: r.sessionToken, stage: r.status, expiresAt: r.expiresAt });
  return r.status;
}

/**
 * First sign-in with a temporary password (pending session), or later from the dashboard (active
 * session, which also needs the current authenticator `code` or a `recoveryCode`). Either way every
 * session ends: the operator signs in again with the new password.
 */
export async function operatorChangePassword(input: { currentPassword: string; newPassword: string; code?: string; recoveryCode?: string }): Promise<void> {
  await call<void>('POST', '/platform/operator/auth/password/change', input);
  clearOperatorSession();
}

/** Authenticator set-up, step 1: the secret and the otpauth:// address to show as a QR code. */
export function operatorStartEnrolment(): Promise<{ secret: string; otpauthUri: string }> {
  return call('POST', '/platform/operator/auth/mfa/enrol');
}

/** Authenticator set-up, step 2: the first 6-digit code. Returns the 10 recovery codes (shown ONCE). */
export async function operatorConfirmEnrolment(code: string): Promise<string[]> {
  const r = await call<ActiveResponse & { recoveryCodes: string[] }>('POST', '/platform/operator/auth/mfa/enrol/confirm', { code: code.trim() });
  setSession({ token: r.sessionToken, stage: 'active', expiresAt: r.expiresAt, idleExpiresAt: r.idleExpiresAt });
  return r.recoveryCodes;
}

/**
 * The 6-digit authenticator code, or a recovery code (exactly one). With an authenticator code the
 * session becomes active. A recovery code REPLACES the authenticator: the answer is
 * 'mfa_enrolment_required' and the operator must set up an authenticator again.
 */
export async function operatorVerify(input: { code: string } | { recoveryCode: string }): Promise<OperatorStage> {
  const body = 'code' in input ? { code: input.code.trim() } : { recoveryCode: input.recoveryCode.trim() };
  const r = await call<{ status: 'active' | 'mfa_enrolment_required'; sessionToken: string; expiresAt: string; idleExpiresAt?: string }>(
    'POST', '/platform/operator/auth/mfa/verify', body,
  );
  setSession({ token: r.sessionToken, stage: r.status, expiresAt: r.expiresAt, idleExpiresAt: r.idleExpiresAt });
  return r.status;
}

export async function operatorMe(): Promise<OperatorMe> {
  const me = await call<OperatorMe>('GET', '/platform/operator/me');
  if (current) setSession({ ...current, expiresAt: me.expiresAt, idleExpiresAt: me.idleExpiresAt });
  return me;
}

/** Signs this session out. The token is dropped even if the server can't be reached. */
export async function operatorLogout(): Promise<void> {
  try { await call<void>('POST', '/platform/operator/auth/logout'); } finally { clearOperatorSession(); }
}

/** "Sign out everywhere": ends every session of this operator, this one included. */
export async function operatorRevokeAll(): Promise<void> {
  try { await call<void>('POST', '/platform/operator/auth/sessions/revoke-all'); } finally { clearOperatorSession(); }
}

// ---------- registration invitations (active session) ----------

export function createRegistrationInvite(input: { email: string; validityDays?: number; note?: string }): Promise<CreatedRegistrationInvite> {
  const body: Record<string, unknown> = { email: input.email.trim() };
  if (input.validityDays !== undefined) body.validityDays = input.validityDays;
  if (input.note?.trim()) body.note = input.note.trim();
  return call('POST', '/platform/operator/registration-invites', body);
}

export function listRegistrationInvites(page = 1, pageSize = 20): Promise<RegistrationInvitePage> {
  return call('GET', `/platform/operator/registration-invites?page=${page}&pageSize=${pageSize}`);
}

export function getRegistrationInvite(id: string): Promise<RegistrationInvite> {
  return call('GET', `/platform/operator/registration-invites/${encodeURIComponent(id)}`);
}

export function revokeRegistrationInvite(id: string): Promise<RegistrationInvite> {
  return call('POST', `/platform/operator/registration-invites/${encodeURIComponent(id)}/revoke`);
}

// ---------- plain-language errors ----------

/** What to tell the operator for an error, per the handover's status table. */
export function operatorErrorMessage(e: unknown, step: 'login' | 'code' | 'password' | 'invite' | 'revoke' | 'other' = 'other'): string {
  if (e instanceof OperatorNetworkError) return e.message;
  if (!(e instanceof OperatorApiError)) return e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.';
  const fields = e.details.map((d) => d.message).filter(Boolean);
  switch (e.status) {
    case 400:
      if (e.code === 'invalid_code') {
        return step === 'password'
          ? 'That authenticator or recovery code is not right. Check it and try again.'
          : 'That code is not right. Check it, or wait for the next code (each code works once).';
      }
      return fields.length ? [...new Set(fields)].join(' ') : e.message;
    case 401:
      if (step === 'login') return 'The email or password is not correct.';
      if (step === 'password') return 'Your current password is not correct, or your session ended. Sign in again if this keeps happening.';
      return 'Your operator session has ended. Sign in again.';
    case 403:
      return 'This operator account has been disabled. Ask another operator for help.';
    case 404:
      return 'That invitation was not found.';
    case 409:
      return step === 'revoke'
        ? 'This invitation can no longer be revoked: it was already used, revoked or has expired.'
        : 'That step has already been done. Sign in again.';
    case 429:
      return 'Too many attempts. Wait a little and try again.';
    case 503:
      return 'Operator sign-in is not set up on this server yet. The backend needs its operator settings (OPERATOR_MFA_KEY) and the latest database upgrade.';
    default:
      return e.status >= 500 ? 'The server had a problem. Please try again in a moment.' : e.message;
  }
}
