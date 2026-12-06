import type { ApiClient, ClientContext } from './client';
import {
  ApiError, NetworkError,
  type Alert, type Business, type CatalogueTemplate, type Conflict, type ConflictResolution, type CostHistoryPoint,
  type CsvExportKind, type CurrencyCode, type Mutation, type PullResponse, type PushEventsRequest, type PushEventsResponse,
  type ReportQuery, type ReportSummary, type Role, type Session,
} from './contract';

/**
 * REAL BACKEND CLIENT — the only file that knows endpoint paths (Nest.js API, Neo-lab-backend).
 *
 *  POST   /auth/login                      {identifier, password, deviceId?} → tokens + user
 *  POST   /auth/register                   (invite-only: needs an operator registration code)
 *  POST   /auth/accept-invite              staff invite code → tokens + user
 *  POST   /auth/refresh                    single-use refresh token → new token pair
 *  POST   /auth/logout
 *  GET    /me                              → user, business, permissions
 *  GET/POST /staff, /staff/invites         staff management (owner/manager)
 *  POST   /sync/events                     PushEventsRequest → PushEventsResponse   (Idempotent by event id)
 *  GET    /sync/pull?cursor=               → PullResponse (always a full snapshot)
 *  POST   /sync/conflicts/:id/resolve      ConflictResolution → Conflict
 *  PUT    /products/:id/units              Unit[]                                    (Idempotency-Key header)
 *  PATCH  /products/:id                    Partial<Product>                          (Idempotency-Key header)
 *  POST   /products                        ProductWithUnits (client id)              (Idempotency-Key header)
 *  DELETE /products/:id                    soft delete                               (Idempotency-Key header)
 *  PUT    /suppliers/:id                   Supplier                                  (Idempotency-Key header)
 *  PUT    /purchase-orders/:id             PurchaseOrder                             (Idempotency-Key header)
 *  GET    /catalogue/templates             → CatalogueTemplate[]
 *  GET    /alerts                          → Alert[]
 *  GET    /reports/summary?from&to         → ReportSummary
 *  GET    /reports/export.csv?kind&from&to → text/csv
 *  GET    /suppliers/cost-history?productId&supplierId → CostHistoryPoint[]
 */

/** Backend token response (register, login, accept-invite, refresh). */
interface TokensDto {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  deviceId: string;
  user?: { id: string; displayName: string; role: Role };
}

interface MeDto {
  user: { id: string; displayName: string; email: string | null; phone: string | null; role: Role };
  business: { id: string; name: string; currency: string; timezone: string };
  permissions: string[];
}

export interface StaffMember {
  id: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  role: Role;
  status: 'active' | 'deactivated';
  createdAt: string;
  deactivatedAt: string | null;
}

export interface StaffInvite {
  id: string;
  role: 'manager' | 'attendant';
  inviteeName: string | null;
  expiresAt: string;
  acceptedAt?: string | null;
  revokedAt?: string | null;
  status?: string;
}

export interface RegisterInput {
  registrationCode: string;
  businessName: string;
  currency: CurrencyCode;
  timezone: string;
  ownerName: string;
  email: string;
  password: string;
}

export interface AcceptInviteInput {
  code: string;
  displayName: string;
  email?: string;
  phone?: string;
  password: string;
}

/** The backend's device id is remembered per browser so the same phone keeps one device record. */
const DEVICE_KEY = 'afroinv.serverDeviceId';
function storedDeviceId(): string | undefined {
  try { return globalThis.localStorage?.getItem(DEVICE_KEY) ?? undefined; } catch { return undefined; }
}
function storeDeviceId(id: string) {
  try { globalThis.localStorage?.setItem(DEVICE_KEY, id); } catch { /* ignore */ }
}
function deviceLabel(): string | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return navigator.userAgent.replace(/\s+/g, ' ').slice(0, 100) || undefined;
}

type RequestOpts = { idempotencyKey?: string; raw?: boolean; auth?: boolean; timeoutMs?: number; retried?: boolean };

export class HttpApiClient implements ApiClient {
  /** Refresh tokens are single use: concurrent 401s must share ONE refresh, or the session is revoked. */
  private refreshing: Promise<Session> | null = null;

  constructor(
    private baseUrl: string,
    private ctx: ClientContext,
    private onSession?: (s: Session | null) => void,
  ) {}

  private async send(method: string, path: string, body: unknown, opts: RequestOpts, token?: string): Promise<Response> {
    const headers: Record<string, string> = { Accept: opts.raw ? 'text/csv' : 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20_000);
    try {
      return await fetch(this.baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal });
    } catch {
      throw new NetworkError();
    } finally {
      clearTimeout(timer);
    }
  }

  private async request<T>(method: string, path: string, body?: unknown, opts: RequestOpts = {}): Promise<T> {
    let session = opts.auth === false ? null : this.ctx.getSession();
    // refresh a little before the access token expires, instead of waiting for a 401
    if (session && session.expiresAt - 30_000 < Date.now()) session = await this.refreshSession(session);

    const res = await this.send(method, path, body, opts, session?.accessToken);

    if (res.status === 401 && session && !opts.retried) {
      await this.refreshSession(session);
      return this.request<T>(method, path, body, { ...opts, retried: true });
    }
    if (res.status === 401 && session) {
      this.onSession?.(null);
    }
    if (res.status >= 500 || res.status === 408) throw new NetworkError(`Server ${res.status}`);
    if (!res.ok) {
      let code = res.status === 429 ? 'rate_limited' : 'error';
      let message = res.status === 429 ? 'Too many attempts. Wait a little and try again.' : res.statusText;
      try {
        const j = await res.json();
        code = j.code ?? code;
        message = j.message ?? message;
        // validation errors carry the specific reason per field (e.g. phone format, weak password)
        const details = Array.isArray(j.details) ? (j.details as Array<{ message?: string }>).map((d) => d.message).filter(Boolean) : [];
        if (details.length) message = [...new Set(details)].join(' ');
      } catch { /* not json */ }
      // 429 on data calls is temporary: let the sync engine back off and retry
      if (res.status === 429 && opts.auth !== false) throw new NetworkError(message);
      throw new ApiError(res.status, code, message);
    }
    if (opts.raw) return (await res.blob()) as T;
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  /** Shared, single-flight refresh. A refused refresh (401) ends the session; a network error keeps it. */
  private refreshSession(current: Session): Promise<Session> {
    if (!this.refreshing) {
      this.refreshing = this.refresh(current.refreshToken)
        .then((s) => { this.onSession?.(s); return s; })
        .catch((e) => {
          if (e instanceof ApiError && (e.status === 401 || e.status === 400)) this.onSession?.(null);
          throw e;
        })
        .finally(() => { this.refreshing = null; });
    }
    return this.refreshing;
  }

  private sessionFrom(t: TokensDto, me: MeDto): Session {
    storeDeviceId(t.deviceId);
    const business: Business = {
      id: me.business.id,
      name: me.business.name,
      currency: me.business.currency as CurrencyCode,
      createdAt: '',
    };
    return {
      accessToken: t.accessToken,
      refreshToken: t.refreshToken,
      expiresAt: Date.parse(t.accessTokenExpiresAt),
      deviceId: t.deviceId,
      user: { id: me.user.id, name: me.user.displayName, role: me.user.role, email: me.user.email ?? undefined, phone: me.user.phone ?? undefined },
      business,
      timezone: me.business.timezone,
      permissions: me.permissions,
    };
  }

  /** Turns a fresh token pair into a full Session by asking /me who and where we are. */
  private async complete(t: TokensDto): Promise<Session> {
    const res = await this.send('GET', '/me', undefined, {}, t.accessToken);
    if (!res.ok) throw new ApiError(res.status, 'error', 'Could not load your account.');
    return this.sessionFrom(t, (await res.json()) as MeDto);
  }

  async login(identifier: string, password: string): Promise<Session> {
    const t = await this.request<TokensDto>('POST', '/auth/login', { identifier: identifier.trim(), password, deviceId: storedDeviceId(), deviceLabel: deviceLabel() }, { auth: false });
    return this.complete(t);
  }

  async register(input: RegisterInput): Promise<Session> {
    const t = await this.request<TokensDto>('POST', '/auth/register', { ...input, deviceId: storedDeviceId(), deviceLabel: deviceLabel() }, { auth: false });
    return this.complete(t);
  }

  async acceptInvite(input: AcceptInviteInput): Promise<Session> {
    const body: Record<string, unknown> = { code: input.code.trim(), displayName: input.displayName, password: input.password, deviceId: storedDeviceId(), deviceLabel: deviceLabel() };
    if (input.email) body.email = input.email;
    if (input.phone) body.phone = input.phone;
    const t = await this.request<TokensDto>('POST', '/auth/accept-invite', body, { auth: false });
    return this.complete(t);
  }

  async refresh(refreshToken: string): Promise<Session> {
    const t = await this.request<TokensDto>('POST', '/auth/refresh', { refreshToken }, { auth: false });
    const current = this.ctx.getSession();
    if (!current) return this.complete(t);
    return { ...current, accessToken: t.accessToken, refreshToken: t.refreshToken, expiresAt: Date.parse(t.accessTokenExpiresAt), deviceId: t.deviceId };
  }

  /** Sets a new password with a one-time code from an owner or manager. */
  resetPassword(code: string, newPassword: string) {
    return this.request<void>('POST', '/auth/reset-password', { code: code.trim(), newPassword }, { auth: false });
  }

  async logout(): Promise<void> {
    const s = this.ctx.getSession();
    if (!s) return;
    try { await this.request<void>('POST', '/auth/logout', { refreshToken: s.refreshToken }, { auth: false, timeoutMs: 5_000 }); } catch { /* offline: the token simply expires */ }
  }

  // ---------- staff (owner / manager) ----------
  listStaff() { return this.request<StaffMember[]>('GET', '/staff'); }
  listInvites() { return this.request<StaffInvite[]>('GET', '/staff/invites'); }
  createInvite(role: 'manager' | 'attendant', inviteeName?: string) {
    return this.request<StaffInvite & { code: string }>('POST', '/staff/invites', inviteeName ? { role, inviteeName } : { role });
  }
  revokeInvite(id: string) { return this.request<void>('DELETE', `/staff/invites/${id}`); }
  updateStaff(id: string, patch: { status?: 'active' | 'deactivated'; role?: 'manager' | 'attendant'; displayName?: string }) {
    return this.request<StaffMember>('PATCH', `/staff/${id}`, patch);
  }
  issueResetCode(id: string) { return this.request<{ code: string; expiresAt: string }>('POST', `/staff/${id}/reset-code`); }

  // ---------- sync ----------
  pushEvents(req: PushEventsRequest) {
    return this.request<PushEventsResponse>('POST', '/sync/events', req, { timeoutMs: 30_000 });
  }
  applyMutation(id: string, m: Mutation) {
    const k = { idempotencyKey: id };
    switch (m.kind) {
      case 'units.replace': return this.request<void>('PUT', `/products/${m.productId}/units`, m.units, k);
      case 'product.update': return this.request<void>('PATCH', `/products/${m.productId}`, m.patch, k);
      case 'product.create': return this.request<void>('POST', '/products', { ...m.product, id: m.productId }, k);
      case 'product.delete': return this.request<void>('DELETE', `/products/${m.productId}`, undefined, k);
      case 'supplier.upsert': return this.request<void>('PUT', `/suppliers/${m.supplier.id}`, m.supplier, k);
      case 'po.upsert': return this.request<void>('PUT', `/purchase-orders/${m.purchaseOrder.id}`, m.purchaseOrder, k);
    }
  }
  pull(cursor: string | null) {
    return this.request<PullResponse>('GET', `/sync/pull${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, undefined, { timeoutMs: 60_000 });
  }
  resolveConflict(id: string, r: ConflictResolution) {
    return this.request<Conflict>('POST', `/sync/conflicts/${id}/resolve`, r);
  }
  listCatalogueTemplates() { return this.request<CatalogueTemplate[]>('GET', '/catalogue/templates'); }
  listAlerts() { return this.request<Alert[]>('GET', '/alerts'); }
  getReportSummary(q: ReportQuery) {
    return this.request<ReportSummary>('GET', `/reports/summary?from=${q.from}&to=${q.to}`);
  }
  exportCsv(kind: CsvExportKind, q: ReportQuery) {
    return this.request<Blob>('GET', `/reports/export.csv?kind=${kind}&from=${q.from}&to=${q.to}`, undefined, { raw: true });
  }
  getCostHistory(productId?: string, supplierId?: string) {
    const qs = new URLSearchParams();
    if (productId) qs.set('productId', productId);
    if (supplierId) qs.set('supplierId', supplierId);
    return this.request<CostHistoryPoint[]>('GET', `/suppliers/cost-history?${qs}`);
  }
}
