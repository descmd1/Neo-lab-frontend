import type { ApiClient } from './client';
import { createRenewer, type Renewer } from '../auth/renewal';
import { getAccessToken, getAuthState, getRefreshStore, getSession, markSessionExpired, setSession } from '../auth/session';
import {
  ApiError, NetworkError, RateLimitedError, SessionExpiredError,
  type AcceptInviteInput, type AuditPage, type AuditQuery, type CreateStaffInput, type ActivityPage, type ActivityQuery, type Alert, type ApiErrorDetail, type Batch, type BulkCreateResult, type Business, type CatalogueTemplate, type Conflict, type ConflictResolution,
  type CostHistoryPoint, type CsvExportKind, type CurrencyCode, type ExpiredStockApproval, type Mutation, type PullResponse, type PushEventsRequest,
  type ProductWithUnits, type PushEventsResponse, type PushSubscriptionRequest, type PushUnsubscribeRequest, type GoogleRegisterInput, type RegisterInput, type ReportQuery,
  type ReportSummary, type Role, type Session, type StaffInvite, type StaffMember, type StaffUpdate,
  type CountConfirmRequest, type CountReturnRequest, type CountReview, type CountReviewStatus,
} from './contract';

/**
 * REAL BACKEND CLIENT: the only file that knows endpoint paths (Nest.js API, Neo-lab-backend).
 *
 * Account and staff calls follow the backend's real shapes, from the first connection to it (e310c82):
 *  POST   /auth/login                      { identifier, password, deviceId?, deviceLabel? } → tokens; then GET /me
 *  POST   /auth/register                   RegisterInput (+ device) → tokens; then GET /me   (invite-only: operator code)
 *  POST   /auth/accept-invite              AcceptInviteInput (+ device) → tokens; then GET /me
 *  POST   /auth/refresh                    { refreshToken } → tokens (refresh tokens are SINGLE USE)
 *  POST   /auth/reset-password             { code, newPassword } → 204
 *  POST   /auth/logout                     { refreshToken } → 204
 *  GET    /me                              → user, business, permissions
 *  GET    /staff | GET/POST /staff/invites | DELETE /staff/invites/:id | PATCH /staff/:id | POST /staff/:id/reset-code
 *
 * Data:
 *  POST   /sync/events                     PushEventsRequest → PushEventsResponse   (Idempotent by event id)
 *  GET    /sync/pull?since=                → PullResponse (+ changeCursor; D-058, see pull())
 *  POST   /sync/conflicts/:id/resolve      ConflictResolution → Conflict
 *  PUT    /products/:id/units              Unit[]                                    (Idempotency-Key header)
 *  PATCH  /products/:id                    Partial<Product>                          (Idempotency-Key header)
 *  POST   /products                        ProductWithUnits (client id)              (Idempotency-Key header) PENDING
 *  DELETE /products/:id                    soft delete                               (Idempotency-Key header) PENDING
 *  POST   /audit/device-records            DeviceAuditRecord (Idempotency-Key header) → 204                PENDING
 *  POST   /push/subscriptions              { endpoint, keys } → { id, … } (upsert by endpoint)            PENDING
 *  DELETE /push/subscriptions/:id          → 204 (id from the registration)                               PENDING
 *  POST   /stock/counts                    CountReviewRequest (Idempotency-Key) → CountReview               DEF-028
 *  GET    /stock/counts?status= | /stock/counts/:id → CountReview[] | CountReview                        DEF-028
 *  POST   /stock/counts/:id/confirm | /return  CountConfirmRequest | CountReturnRequest → CountReview      DEF-028
 *  (quantities in these routes are decimal strings, backend D-055; the DEF-028 routes are on backend `main` at
 *  404a45b and verified against a local controlled backend only, not on a deployed one)
 *  GET    /stock/:productId/batches      → Batch[]
 *  POST   /stock/:productId/batches/:batchId/approve-expired  { note? } → ExpiredStockApproval
 *  PUT    /suppliers/:id                   Supplier                                  (Idempotency-Key header)
 *  PUT    /purchase-orders/:id             PurchaseOrder                             (Idempotency-Key header)
 *  GET    /catalogue/templates             → CatalogueTemplate[]
 *  GET    /alerts                          → Alert[]
 *  GET    /activity?before&limit&productId&userId&type → ActivityPage (FE-18)                            PENDING
 *  GET    /reports/summary?from&to         → ReportSummary
 *  GET    /reports/export.csv?kind&from&to → text/csv
 *  GET    /suppliers/cost-history?productId&supplierId → CostHistoryPoint[]
 *
 * Tokens (FE-04.1, docs/SESSION_SECURITY.md): the access token is kept in MEMORY only; the refresh token goes
 * to the refresh store (temporary localStorage store, or an HttpOnly cookie when the backend supports it).
 * Renewal is single-flight and bounded (src/lib/auth/renewal.ts), which also matters because the backend's
 * refresh tokens are single use: two parallel refreshes would revoke the session.
 */

/**
 * Endpoints the frontend uses that the backend has NOT confirmed (BACKEND_INTEGRATION_READINESS_REPORT.md §2).
 * tests/pending-endpoints.test.ts checks this list against the report, so neither can drift silently.
 */
export const PENDING_ENDPOINTS = [
  'POST /audit/device-records',
  'POST /products',
  'DELETE /products/:id',
  'POST /push/subscriptions',
  'DELETE /push/subscriptions',
  'GET /activity',
  'POST /products/bulk',
] as const;

/**
 * Longer than other calls. A slow server may still spend the refresh token after the app gives up on the answer, and
 * sending a spent token again signs the phone out (backend REFRESH_TOKEN_LOST_RESPONSE.md, step 1).
 */
export const REFRESH_TIMEOUT_MS = 60_000;

/** Prefix of the pull cursors this client stores (the backend's D-058 change cursor). */
const CHANGE_CURSOR = 'change:';

/** Backend token response (register, login, accept-invite, refresh). */
interface TokensDto {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  deviceId: string;
  user?: { id: string; displayName: string; role: Role };
  /** Requested backend change (DEF-028 B1): the renewal response also carries the current permissions. */
  permissions?: string[];
}

interface MeDto {
  user: { id: string; displayName: string; email: string | null; phone: string | null; role: Role; mustChangePassword?: boolean };
  business: { id: string; name: string; currency: string; timezone: string };
  permissions: string[];
}

/** The backend's device id is remembered per browser so the same phone keeps one device record (not a secret). */
const DEVICE_KEY = 'afroinv.serverDeviceId';
function storedDeviceId(): string | undefined {
  try { return globalThis.localStorage?.getItem(DEVICE_KEY) ?? undefined; } catch { return undefined; }
}
function storeDeviceId(id: string) {
  try { globalThis.localStorage?.setItem(DEVICE_KEY, id); } catch { /* ignore */ }
}
/**
 * The backend's id of each push subscription this browser registered, by endpoint (not a secret): removal is
 * DELETE /push/subscriptions/:id, and the app identifies a subscription by its endpoint.
 */
const PUSH_IDS_KEY = 'afroinv.pushSubscriptionIds';
function pushIds(): Record<string, string> {
  try { return JSON.parse(globalThis.localStorage?.getItem(PUSH_IDS_KEY) ?? '{}') as Record<string, string>; } catch { return {}; }
}
function setPushId(endpoint: string, id: string | null) {
  const ids = pushIds();
  if (id) ids[endpoint] = id; else delete ids[endpoint];
  try { globalThis.localStorage?.setItem(PUSH_IDS_KEY, JSON.stringify(ids)); } catch { /* ignore */ }
}
function deviceLabel(): string | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return navigator.userAgent.replace(/\s+/g, ' ').slice(0, 100) || undefined;
}

interface RequestOpts { idempotencyKey?: string; raw?: boolean; auth?: boolean; timeoutMs?: number; withCookies?: boolean }
export class HttpApiClient implements ApiClient {
  private renewer: Renewer;

  constructor(private baseUrl: string, opts: { renewRetryDelaysMs?: number[]; sleep?: (ms: number) => Promise<void> } = {}) {
    this.renewer = createRenewer(() => this.refreshOnce(), { retryDelaysMs: opts.renewRetryDelaysMs, sleep: opts.sleep });
  }

  /** One HTTP round trip. Network failure / timeout → NetworkError. */
  private async send(method: string, path: string, body: unknown, opts: RequestOpts, token: string | null): Promise<Response> {
    const headers: Record<string, string> = { Accept: opts.raw ? 'text/csv' : 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20_000);
    try {
      return await fetch(this.baseUrl + path, {
        method, headers, signal: ctrl.signal,
        body: body === undefined ? undefined : JSON.stringify(body),
        // HttpOnly refresh cookie (preferred): only the auth endpoints need the browser to send cookies.
        credentials: opts.withCookies ? 'include' : 'same-origin',
      });
    } catch {
      throw new NetworkError();
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Authenticated requests (FE-04.1):
   *  - session expired → SessionExpiredError straight away (no network call);
   *  - no valid access token (e.g. after a restart) → renew first (single flight);
   *  - 401 → renew once (unless someone else already renewed) and retry ONCE;
   *  - 401 again after a successful renewal → session expired. Never loops.
   */
  private async request<T>(method: string, path: string, body?: unknown, opts: RequestOpts = {}): Promise<T> {
    const authed = opts.auth !== false;
    let token: string | null = null;
    if (authed) {
      if (getAuthState() === 'expired') throw new SessionExpiredError();
      token = getAccessToken();
      if (!token) {
        await this.renew();
        token = getAccessToken();
      }
    }
    let res = await this.send(method, path, body, opts, token);
    if (res.status === 401 && authed) {
      if (getAccessToken() === token) await this.renew(); // skip if another request already renewed
      token = getAccessToken();
      res = await this.send(method, path, body, opts, token);
      if (res.status === 401) {
        markSessionExpired();
        throw new SessionExpiredError();
      }
    }
    return this.parse<T>(res, opts);
  }

  /**
   * Renew before a request. Whatever goes wrong here is about the sign-in, never about the request that was waiting
   * for it: it must not look like the server refusing that change, so it is always "try again later" or "expired".
   */
  private async renew(): Promise<void> {
    try {
      await this.renewer.renew();
    } catch (e) {
      if (e instanceof RateLimitedError || (e instanceof ApiError && !(e instanceof SessionExpiredError))) throw new NetworkError(e.message);
      throw e;
    }
  }

  private async parse<T>(res: Response, opts: RequestOpts): Promise<T> {
    if (res.status >= 500 || res.status === 408) throw new NetworkError(`Server ${res.status}`);
    if (!res.ok) {
      let code = res.status === 429 ? 'rate_limited' : 'error';
      let details: ApiErrorDetail[] | undefined;
      let message = res.status === 429 ? 'Too many attempts. Wait a little and try again.' : res.statusText;
      try {
        const j = await res.json();
        code = j.code ?? code;
        message = j.message ?? message;
        // validation errors carry the specific reason per field (e.g. phone format, weak password)
        if (Array.isArray(j.details)) details = j.details as ApiErrorDetail[];
        const reasons = (details ?? []).map((d) => d.message).filter(Boolean);
        if (reasons.length) message = [...new Set(reasons)].join(' ');
      } catch { /* not json */ }
      // 429 on data calls is temporary: let the sync engine back off and retry. On sign-in it is shown.
      if (res.status === 429 && opts.auth !== false) throw new RateLimitedError(message);
      throw new ApiError(res.status, code, message, details);
    }
    if (opts.raw) return (await res.blob()) as T;
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  /** Turns a fresh token pair into a full Session by asking /me who and where we are. */
  private async complete(t: TokensDto): Promise<Session> {
    storeDeviceId(t.deviceId);
    const res = await this.send('GET', '/me', undefined, {}, t.accessToken);
    if (!res.ok) throw new ApiError(res.status, 'error', 'Could not load your account.');
    const me = (await res.json()) as MeDto;
    const business: Business = { id: me.business.id, name: me.business.name, currency: me.business.currency as CurrencyCode, createdAt: '' };
    return {
      accessToken: t.accessToken,
      refreshToken: t.refreshToken,
      expiresAt: Date.parse(t.accessTokenExpiresAt),
      deviceId: t.deviceId,
      user: {
        id: me.user.id, name: me.user.displayName, role: me.user.role, email: me.user.email ?? undefined, phone: me.user.phone ?? undefined,
        mustChangePassword: me.user.mustChangePassword === true,
      },
      business,
      timezone: me.business.timezone,
      permissions: me.permissions,
    };
  }

  /** Unauthenticated token call (login, register, accept-invite). Cookie mode lets the server set the refresh cookie. */
  private async tokens(path: string, body: Record<string, unknown>): Promise<TokensDto> {
    const res = await this.send('POST', path, { ...body, deviceId: storedDeviceId(), deviceLabel: deviceLabel() }, { auth: false, withCookies: getRefreshStore().kind === 'cookie' }, null);
    return this.parse<TokensDto>(res, { auth: false });
  }

  /**
   * Calls POST /auth/refresh ONCE and stores the new tokens. Used only through the renewer (single flight):
   * the backend's refresh tokens are single use, so a second parallel refresh would revoke the session.
   * The renewer covers this tab; the lock covers the others. The token is read inside the lock, so a tab that
   * waited uses the one the previous tab has just stored, never the one it spent.
   */
  private async refreshOnce(): Promise<void> {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (locks) await locks.request('afroinv-refresh', () => this.refreshExclusive());
    else await this.refreshExclusive();
  }

  private async refreshExclusive(): Promise<void> {
    const store = getRefreshStore();
    const refreshToken = store.get();
    if (store.kind === 'storage' && !refreshToken) throw new ApiError(401, 'no_refresh_token', 'Not signed in on the server');
    const res = await this.send('POST', '/auth/refresh', store.kind === 'storage' ? { refreshToken } : {}, { auth: false, withCookies: store.kind === 'cookie', timeoutMs: REFRESH_TIMEOUT_MS }, null);
    if (res.status === 429) throw new RateLimitedError(); // too many phones on this address: wait, stay signed in
    const t = await this.parse<TokensDto>(res, { auth: false });
    const p = getSession();
    if (!p) { setSession(await this.complete(t)); return; }
    // Role changes (owner's decision, 7 Dec 2026): when the renewal reports this person's current role and
    // permissions, apply them at once. The ownership check before the next pull then sees the new role and wipes
    // the cached shop data; screens re-render from can(). The backend stays the final authority.
    const same = t.user?.id === p.user.id;
    const roleChanged = same && t.user!.role !== p.user.role;
    const user = same ? { ...p.user, role: t.user!.role, name: t.user!.displayName || p.user.name } : p.user;
    const permissions = same && t.permissions ? t.permissions : roleChanged ? undefined : p.permissions;
    setSession({
      accessToken: t.accessToken, refreshToken: t.refreshToken, expiresAt: Date.parse(t.accessTokenExpiresAt), deviceId: t.deviceId,
      user, business: p.business, timezone: p.timezone, permissions,
    });
  }

  async login(identifier: string, password: string): Promise<Session> {
    return this.complete(await this.tokens('/auth/login', { identifier: identifier.trim(), password }));
  }
  async register(input: RegisterInput): Promise<Session> {
    // open sign-up (D-073): the code is sent only when one was given
    const { registrationCode, ...rest } = input;
    const body: Record<string, unknown> = { ...rest };
    if (registrationCode?.trim()) body.registrationCode = registrationCode.trim();
    return this.complete(await this.tokens('/auth/register', body));
  }
  async googleSignIn(idToken: string): Promise<Session> {
    return this.complete(await this.tokens('/auth/google', { idToken }));
  }
  async googleRegister(input: GoogleRegisterInput): Promise<Session> {
    return this.complete(await this.tokens('/auth/google/register', { ...input }));
  }
  async acceptInvite(input: AcceptInviteInput): Promise<Session> {
    const body: Record<string, unknown> = { code: input.code.trim(), displayName: input.displayName, password: input.password };
    if (input.email) body.email = input.email;
    if (input.phone) body.phone = input.phone;
    return this.complete(await this.tokens('/auth/accept-invite', body));
  }
  async resetPassword(code: string, newPassword: string): Promise<void> {
    const res = await this.send('POST', '/auth/reset-password', { code: code.trim(), newPassword }, { auth: false }, null);
    await this.parse<void>(res, { auth: false });
  }
  /** Best effort: a failure here never blocks signing out on the phone. */
  async logout(): Promise<void> {
    const store = getRefreshStore();
    const res = await this.send('POST', '/auth/logout', store.kind === 'storage' ? { refreshToken: store.get() } : {}, { auth: false, withCookies: store.kind === 'cookie', timeoutMs: 5_000 }, getAccessToken());
    if (!res.ok && res.status !== 401) await this.parse<void>(res, { auth: false });
  }
  /** Renew the server session now (shares any renewal already in progress). */
  refresh(): Promise<void> {
    return this.renewer.renew();
  }

  // ---------- staff (owner / manager) ----------
  listStaff() { return this.request<StaffMember[]>('GET', '/staff'); }
  listInvites() { return this.request<StaffInvite[]>('GET', '/staff/invites'); }
  listAudit(q: AuditQuery = {}) {
    const qs = new URLSearchParams();
    if (q.page) qs.set('page', String(q.page));
    if (q.pageSize) qs.set('pageSize', String(q.pageSize));
    if (q.category) qs.set('category', q.category);
    const s = qs.toString();
    return this.request<AuditPage>('GET', `/audit${s ? `?${s}` : ''}`);
  }
  createStaff(input: CreateStaffInput) {
    const body: Record<string, unknown> = { role: input.role, displayName: input.displayName.trim(), temporaryPassword: input.temporaryPassword };
    if (input.email?.trim()) body.email = input.email.trim();
    if (input.phone?.trim()) body.phone = input.phone.trim();
    return this.request<StaffMember>('POST', '/staff', body);
  }
  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    await this.request<void>('POST', '/auth/change-password', { currentPassword, newPassword });
  }
  createInvite(role: 'manager' | 'attendant', inviteeName?: string) {
    return this.request<StaffInvite & { code: string }>('POST', '/staff/invites', inviteeName ? { role, inviteeName } : { role });
  }
  revokeInvite(id: string) { return this.request<void>('DELETE', `/staff/invites/${encodeURIComponent(id)}`); }
  updateStaff(id: string, patch: StaffUpdate) { return this.request<StaffMember>('PATCH', `/staff/${encodeURIComponent(id)}`, patch); }
  issueResetCode(id: string) { return this.request<{ code: string; expiresAt: string }>('POST', `/staff/${encodeURIComponent(id)}/reset-code`); }

  // ---------- sync ----------
  pushEvents(req: PushEventsRequest) {
    return this.request<PushEventsResponse>('POST', '/sync/events', req, { timeoutMs: 30_000 });
  }
  applyMutation(id: string, m: Mutation): Promise<BulkCreateResult | void> {
    const k = { idempotencyKey: id };
    switch (m.kind) {
      case 'units.replace': return this.request<void>('PUT', `/products/${m.productId}/units`, m.units, k);
      case 'product.update': return this.request<void>('PATCH', `/products/${m.productId}`, m.patch, k);
      case 'product.create': return this.request<void>('POST', '/products', { ...m.product, id: m.productId }, k); // @pending
      case 'product.delete': return this.request<void>('DELETE', `/products/${m.productId}`, undefined, k); // @pending
      case 'products.createMany': return this.createMany(m.products, k); // @pending
      case 'audit.record': return this.request<void>('POST', '/audit/device-records', m.record, k); // @pending
      case 'count.submit_for_review': return this.request<void>('POST', '/stock/counts', m.review, k); // DEF-028
      case 'supplier.upsert': return this.request<void>('PUT', `/suppliers/${m.supplier.id}`, m.supplier, k);
      case 'po.upsert': return this.request<void>('PUT', `/purchase-orders/${m.purchaseOrder.id}`, m.purchaseOrder, k);
    }
  }
  /**
   * POST /products/bulk → { created, rejected }, one answer per product. Sending the same product ids again is safe:
   * the server lists the ones it already has as created.
   */
  private async createMany(products: ProductWithUnits[], k: { idempotencyKey: string }): Promise<BulkCreateResult> {
    const res = await this.request<Partial<BulkCreateResult> | undefined>('POST', '/products/bulk', { products }, k);
    return { created: res?.created ?? [], rejected: res?.rejected ?? [] };
  }
  /**
   * The backend's delta pull (D-058): send the `changeCursor` of an earlier pull as `since`; it accepts nothing else
   * (an unknown query key is refused). The cursor stored on the phone is that `changeCursor`, tagged, so a cursor
   * stored by an earlier version of this client (the event sequence, sent as `?cursor=` and refused) is never sent as
   * `since`: the next pull is a full one instead. Found by the first real-backend run of the core workflow, 25 Dec 2026.
   */
  async pull(cursor: string | null): Promise<PullResponse> {
    const since = cursor?.startsWith(CHANGE_CURSOR) ? cursor.slice(CHANGE_CURSOR.length) : null;
    const res = await this.request<PullResponse & { changeCursor?: string }>('GET', `/sync/pull${since ? `?since=${encodeURIComponent(since)}` : ''}`, undefined, { timeoutMs: 60_000 });
    const { changeCursor, ...rest } = res;
    return { ...rest, cursor: changeCursor ? `${CHANGE_CURSOR}${changeCursor}` : '' }; // '' = next pull is a full one
  }
  resolveConflict(id: string, r: ConflictResolution) {
    return this.request<Conflict>('POST', `/sync/conflicts/${id}/resolve`, r);
  }
  listBatches(productId: string) { return this.request<Batch[]>('GET', `/stock/${encodeURIComponent(productId)}/batches`); }
  approveExpiredBatch(productId: string, batchId: string, note?: string) {
    return this.request<ExpiredStockApproval>('POST', `/stock/${encodeURIComponent(productId)}/batches/${encodeURIComponent(batchId)}/approve-expired`, note ? { note } : {});
  }
  listCatalogueTemplates() { return this.request<CatalogueTemplate[]>('GET', '/catalogue/templates'); }
  listAlerts() { return this.request<Alert[]>('GET', '/alerts'); }
  /**
   * @pending POST /push/subscriptions. The backend accepts the browser's subscription only (`endpoint`, `keys`;
   * its schema is strict), so `deviceId` and `kinds` are not sent. Registering an endpoint again returns the same id,
   * which is kept for removal.
   */
  async subscribePush(req: PushSubscriptionRequest): Promise<void> {
    const res = await this.request<{ id?: string } | undefined>('POST', '/push/subscriptions', { endpoint: req.endpoint, keys: req.keys });
    if (res?.id) setPushId(req.endpoint, res.id);
  }
  /**
   * @pending DELETE /push/subscriptions/:id, by the id the registration returned. Without a stored id this browser
   * never registered the endpoint with the backend, so there is nothing to remove there.
   */
  async unsubscribePush(req: PushUnsubscribeRequest): Promise<void> {
    const id = pushIds()[req.endpoint];
    if (!id) return;
    await this.request<void>('DELETE', `/push/subscriptions/${encodeURIComponent(id)}`);
    setPushId(req.endpoint, null);
  }
  // ---------- stock count review (DEF-028) ----------
  listCountReviews(q: { status?: CountReviewStatus } = {}) {
    return this.request<CountReview[]>('GET', `/stock/counts${q.status ? `?status=${q.status}` : ''}`);
  }
  getCountReview(id: string) { return this.request<CountReview>('GET', `/stock/counts/${encodeURIComponent(id)}`); }
  confirmCountReview(id: string, req: CountConfirmRequest) {
    return this.request<CountReview>('POST', `/stock/counts/${encodeURIComponent(id)}/confirm`, req, { idempotencyKey: `confirm:${id}` });
  }
  returnCountReview(id: string, req: CountReturnRequest) { return this.request<CountReview>('POST', `/stock/counts/${encodeURIComponent(id)}/return`, req); }
  /** @pending GET /activity (FE-18): the shop's activity, newest first; valueMinor only with cost.view. */
  getActivity(q: ActivityQuery = {}) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '') p.set(k, String(v));
    const qs = p.toString();
    return this.request<ActivityPage>('GET', `/activity${qs ? `?${qs}` : ''}`);
  }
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
