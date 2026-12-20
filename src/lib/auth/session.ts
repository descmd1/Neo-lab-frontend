import type { Business, Role, Session, User } from '../api/contract';

/**
 * SESSION AND TOKEN STORE (FE-05.1). See docs/SESSION_SECURITY.md.
 *
 * Three parts, held differently on purpose:
 *  - Access token: MEMORY ONLY. Never written to localStorage or IndexedDB. Lost on restart.
 *  - Session profile (user, role, business, currency): no secrets. Saved so the shop can keep
 *    working offline after a restart, using data already on the phone.
 *  - Refresh credential: behind RefreshCredentialStore, so it can move to an HttpOnly cookie.
 *    The localStorage store is TEMPORARY. It is not the production security decision.
 *
 * Auth states:
 *  - 'signed-out'  no profile. Nobody is using the app.
 *  - 'active'      profile + valid access token: the server session is confirmed.
 *  - 'unconfirmed' profile but no valid access token (e.g. after a restart or while offline). The app
 *                  works on data on this phone; the next server call renews the session first.
 *  - 'expired'     the server refused renewal. Data on this phone is KEPT. Changes wait in the outbox
 *                  until the same person signs in again.
 */

export interface SessionProfile {
  user: User;
  business: Business;
  /** Real backend: what this person may do (GET /me, backend names such as 'cost.view'). Not a secret. */
  permissions?: string[];
  /** Real backend: the business's IANA time zone. */
  timezone?: string;
  /** Real backend: the server's id for this device. */
  deviceId?: string;
}

export type AuthState = 'signed-out' | 'active' | 'unconfirmed' | 'expired';

/** Where the refresh credential lives. Swap the implementation without touching callers. */
export interface RefreshCredentialStore {
  readonly kind: 'storage' | 'cookie';
  /** The token, if JavaScript can see it. Always null for the cookie store. */
  get(): string | null;
  set(token: string | null): void;
  /** Could a refresh credential exist? The cookie store can't tell, so it answers true. */
  has(): boolean;
}

const PROFILE_KEY = 'afroinv.profile';
const REFRESH_KEY = 'afroinv.refresh';
const EXPIRED_KEY = 'afroinv.authExpired';
/** Pre-FE-05.1 key that held the whole Session, access token included. Migrated and removed. */
const LEGACY_KEY = 'afroinv.session';
/** Treat an access token as expired this long before its real expiry. */
const EXPIRY_SKEW_MS = 30_000;

const storage = (): Storage | undefined => {
  try { return globalThis.localStorage; } catch { return undefined; }
};

/**
 * TEMPORARY: refresh token in localStorage. Any injected script can read it (XSS).
 * Used in mock mode and until the backend offers an HttpOnly refresh cookie.
 */
export class LocalStorageRefreshStore implements RefreshCredentialStore {
  readonly kind = 'storage' as const;
  private memory: string | null = null;
  get(): string | null {
    try { return storage()?.getItem(REFRESH_KEY) ?? this.memory; } catch { return this.memory; }
  }
  set(token: string | null): void {
    this.memory = token;
    try {
      if (token) storage()?.setItem(REFRESH_KEY, token);
      else storage()?.removeItem(REFRESH_KEY);
    } catch { /* storage blocked: memory only */ }
  }
  has(): boolean { return !!this.get(); }
}

/**
 * PREFERRED for production: the server keeps the refresh token in an HttpOnly, Secure, SameSite cookie.
 * JavaScript never sees it; refresh/logout requests are sent with credentials: 'include'.
 * Pending backend support (BACKEND_INTEGRATION_READINESS_REPORT.md §4, A8).
 */
export class HttpOnlyCookieStore implements RefreshCredentialStore {
  readonly kind = 'cookie' as const;
  get(): string | null { return null; }
  set(): void { /* never store: the browser holds the cookie */ }
  has(): boolean { return true; }
}

function defaultRefreshStore(): RefreshCredentialStore {
  return process.env.NEXT_PUBLIC_AUTH_REFRESH === 'cookie' ? new HttpOnlyCookieStore() : new LocalStorageRefreshStore();
}

let refreshStore: RefreshCredentialStore = defaultRefreshStore();
let profile: SessionProfile | null | undefined; // undefined = not loaded yet
let access: { token: string; expiresAt: number } | null = null;
let expired: boolean | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function loadProfile(): SessionProfile | null {
  const s = storage();
  try {
    const legacy = s?.getItem(LEGACY_KEY);
    if (legacy) {
      // Migrate the old all-in-one session: keep profile + refresh token, drop the stored access token.
      const old = JSON.parse(legacy) as Session;
      s?.removeItem(LEGACY_KEY);
      if (old?.user && old?.business) {
        const p: SessionProfile = { user: old.user, business: old.business };
        s?.setItem(PROFILE_KEY, JSON.stringify(p));
        if (old.refreshToken && refreshStore.kind === 'storage') refreshStore.set(old.refreshToken);
        return p;
      }
    }
    const raw = s?.getItem(PROFILE_KEY);
    return raw ? (JSON.parse(raw) as SessionProfile) : null;
  } catch {
    return null;
  }
}

/** The signed-in person and business (no tokens). Stable object between changes. */
export function getSession(): SessionProfile | null {
  if (profile === undefined) profile = loadProfile();
  return profile;
}

function isExpiredFlag(): boolean {
  if (expired === undefined) {
    try { expired = storage()?.getItem(EXPIRED_KEY) === '1'; } catch { expired = false; }
  }
  return expired;
}

function setExpiredFlag(v: boolean) {
  expired = v;
  try {
    if (v) storage()?.setItem(EXPIRED_KEY, '1');
    else storage()?.removeItem(EXPIRED_KEY);
  } catch { /* ignore */ }
}

/**
 * Sign in (or apply a renewed session from the server). Pass null to sign out of the auth layer.
 * Note: wiping data on the phone when the user changes is FE-10.2 (Batch 2).
 */
export function setSession(s: Session | null): void {
  if (!s) {
    profile = null;
    access = null;
    refreshStore.set(null);
    setExpiredFlag(false);
    try { storage()?.removeItem(PROFILE_KEY); storage()?.removeItem(LEGACY_KEY); } catch { /* ignore */ }
    emit();
    return;
  }
  const p: SessionProfile = { user: s.user, business: s.business, permissions: s.permissions, timezone: s.timezone, deviceId: s.deviceId };
  profile = p;
  access = s.accessToken ? { token: s.accessToken, expiresAt: s.expiresAt } : null;
  if (s.refreshToken) refreshStore.set(s.refreshToken);
  setExpiredFlag(false);
  try { storage()?.setItem(PROFILE_KEY, JSON.stringify(p)); } catch { /* ignore */ }
  emit();
}

/** D-073: the person chose their own password; the app opens normally from now on. */
export function markPasswordChosen(): void {
  const p = getSession();
  if (!p || !p.user.mustChangePassword) return;
  profile = { ...p, user: { ...p.user, mustChangePassword: false } };
  try { storage()?.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch { /* ignore */ }
  emit();
}

/** A usable access token, or null if there is none or it is (nearly) expired. */
export function getAccessToken(now = Date.now()): string | null {
  if (!access) return null;
  return access.expiresAt - EXPIRY_SKEW_MS > now ? access.token : null;
}

export function getRefreshStore(): RefreshCredentialStore {
  return refreshStore;
}

/**
 * The server refused to renew the session. Drop the tokens, KEEP the profile and all data on the phone
 * (products, stock, the outbox of unsent changes). The person must sign in again to sync.
 */
export function markSessionExpired(): void {
  access = null;
  refreshStore.set(null);
  setExpiredFlag(true);
  emit();
}

export function getAuthState(now = Date.now()): AuthState {
  if (!getSession()) return 'signed-out';
  if (isExpiredFlag()) return 'expired';
  return getAccessToken(now) ? 'active' : 'unconfirmed';
}

export function onSessionChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Tests only: swap the refresh store, or simulate an app restart (memory lost, storage kept). */
export function __setRefreshStoreForTests(store: RefreshCredentialStore): void {
  refreshStore = store;
}
export function __simulateRestartForTests(): void {
  profile = undefined;
  access = null;
  expired = undefined;
}

// ---------- permissions (mirror of the backend's D-012 matrix; UI hides, server enforces) ----------

export type Permission =
  | 'viewCost' // cost price, stock value, margin
  | 'viewReports'
  | 'adjustStock' // adjustments, resolve conflicts
  | 'editProducts' // products, units, reorder levels
  | 'manageSuppliers'
  | 'deleteRecords' // void any sale, delete
  | 'recordDelivery'
  | 'submitCount' // confirm or return a stock count (sets stock)
  | 'requestCountReview' // DEF-028: send your own count for an owner or manager to confirm (all roles)
  | 'manageStaff'; // see staff, invite, deactivate (FE-05.3); managers: attendants only

/** UI permission → backend permission (GET /me returns the backend names). */
const SERVER_PERMISSION: Record<Permission, string> = {
  viewCost: 'cost.view',
  viewReports: 'report.view',
  adjustStock: 'stock.adjust',
  editProducts: 'catalogue.write',
  manageSuppliers: 'catalogue.write',
  deleteRecords: 'record.archive',
  recordDelivery: 'stock.in',
  submitCount: 'count.submit',
  requestCountReview: 'count.request_review',
  manageStaff: 'staff.manage_attendants',
};

const ALL: Permission[] = ['viewCost', 'viewReports', 'adjustStock', 'editProducts', 'manageSuppliers', 'deleteRecords', 'recordDelivery', 'submitCount', 'requestCountReview', 'manageStaff'];

/** Fallback when the server's list is not known (mock mode). Attendants: sell, record spoilage, count, send counts for review. */
const MATRIX: Record<Role, Permission[]> = {
  owner: ALL,
  manager: ALL,
  attendant: ['requestCountReview'],
};

export function can(role: Role | undefined, p: Permission): boolean {
  if (!role) return false;
  const s = getSession();
  if (s?.permissions && s.user.role === role) return s.permissions.includes(SERVER_PERMISSION[p]);
  return MATRIX[role].includes(p);
}
