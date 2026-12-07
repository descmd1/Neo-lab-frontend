import type { ApiClient } from './client';
import { createRenewer, type Renewer } from '../auth/renewal';
import { getAccessToken, getAuthState, getRefreshStore, markSessionExpired, setSession } from '../auth/session';
import {
  ApiError, NetworkError, SessionExpiredError,
  type Alert, type CatalogueTemplate, type Conflict, type ConflictResolution, type CostHistoryPoint, type CsvExportKind,
  type Mutation, type PullResponse, type PushEventsRequest, type PushEventsResponse, type ReportQuery, type ReportSummary,
  type Session, type SignupRequest, type LoginRequest, type AcceptInviteRequest, type StaffMember,
  type CreateInviteRequest, type Invite, type PushSubscriptionRequest, type PushUnsubscribeRequest,
} from './contract';

/**
 * REAL BACKEND CLIENT — the only file that knows endpoint paths.
 * When BE-03's generated client is ready, either keep this thin wrapper (and call the generated
 * functions inside each method) or point these paths at the spec. Screens don't change.
 *
 *  POST   /auth/login                      → Session
 *  POST   /auth/refresh                    → Session
 *  POST   /sync/events                     PushEventsRequest → PushEventsResponse   (Idempotent by event id)
 *  GET    /sync/pull?cursor=               → PullResponse
 *  POST   /sync/conflicts/:id/resolve      ConflictResolution → Conflict
 *  PUT    /products/:id/units              Unit[]                                    (Idempotency-Key header)
 *  PATCH  /products/:id                    Partial<Product>                          (Idempotency-Key header)
 *  POST   /products                        ProductWithUnits (client id)              (Idempotency-Key header) PROPOSED
 *  DELETE /products/:id                    soft delete                               (Idempotency-Key header) PROPOSED
 *  POST   /auth/signup                     SignupRequest → Session                                         PENDING
 *  POST   /auth/logout                     { refreshToken } (or cookie) → 204                              PENDING
 *  POST   /auth/accept-invite              AcceptInviteRequest → Session                                   PENDING
 *  GET    /staff                           → StaffMember[]                                                 PENDING
 *  POST   /staff/invites                   CreateInviteRequest → Invite                                    PENDING
 *  DELETE /staff/:id                       revoke invite / remove person → 204                             PENDING
 *  POST   /audit/device-records            DeviceAuditRecord (Idempotency-Key header) → 204                PENDING
 *  POST   /push/subscriptions              PushSubscriptionRequest → 204 (upsert by endpoint)              PENDING
 *  DELETE /push/subscriptions              { endpoint } → 204                                              PENDING
 *  PUT    /suppliers/:id                   Supplier                                  (Idempotency-Key header)
 *  PUT    /purchase-orders/:id             PurchaseOrder                             (Idempotency-Key header)
 *  GET    /catalogue/templates             → CatalogueTemplate[]
 *  GET    /alerts                          → Alert[]
 *  GET    /reports/summary?from&to         → ReportSummary
 *  GET    /reports/export.csv?kind&from&to → text/csv
 *  GET    /suppliers/cost-history?productId&supplierId → CostHistoryPoint[]
 *
 * Auth (FE-04.1): access token from memory; renewal is single-flight and bounded (src/lib/auth/renewal.ts).
 * Refresh credential: request body (TEMPORARY storage store) or HttpOnly cookie (credentials: 'include').
 */

/**
 * Endpoints the frontend uses that the backend has NOT confirmed (BACKEND_INTEGRATION_READINESS_REPORT.md §2).
 * tests/pending-endpoints.test.ts checks this list against the report, so neither can drift silently.
 */
export const PENDING_ENDPOINTS = [
  'POST /auth/signup',
  'POST /auth/logout',
  'POST /auth/accept-invite',
  'GET /staff',
  'POST /staff/invites',
  'DELETE /staff/:id',
  'POST /audit/device-records',
  'POST /products',
  'DELETE /products/:id',
  'POST /push/subscriptions',
  'DELETE /push/subscriptions',
] as const;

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
        await this.renewer.renew();
        token = getAccessToken();
      }
    }
    let res = await this.send(method, path, body, opts, token);
    if (res.status === 401 && authed) {
      if (getAccessToken() === token) await this.renewer.renew(); // skip if another request already renewed
      token = getAccessToken();
      res = await this.send(method, path, body, opts, token);
      if (res.status === 401) {
        markSessionExpired();
        throw new SessionExpiredError();
      }
    }
    return this.parse<T>(res, opts);
  }

  private async parse<T>(res: Response, opts: RequestOpts): Promise<T> {
    if (res.status >= 500 || res.status === 408 || res.status === 429) throw new NetworkError(`Server ${res.status}`);
    if (!res.ok) {
      let code = 'error';
      let message = res.statusText;
      try { const j = await res.json(); code = j.code ?? code; message = j.message ?? message; } catch { /* not json */ }
      throw new ApiError(res.status, code, message);
    }
    if (opts.raw) return (await res.blob()) as T;
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  /** Calls POST /auth/refresh once and stores the new session. Used only through the renewer. */
  private async refreshOnce(): Promise<void> {
    const store = getRefreshStore();
    const refreshToken = store.get();
    if (store.kind === 'storage' && !refreshToken) throw new ApiError(401, 'no_refresh_token', 'Not signed in on the server');
    const res = await this.send('POST', '/auth/refresh', store.kind === 'storage' ? { refreshToken } : {}, { withCookies: store.kind === 'cookie' }, null);
    const session = await this.parse<Session>(res, {});
    setSession(session);
  }

  async login(phoneOrEmail: string, password: string) {
    const body: LoginRequest = { login: phoneOrEmail, password };
    return this.authCall('/auth/login', body);
  }
  /** @pending POST /auth/signup */
  signup(req: SignupRequest) { return this.authCall('/auth/signup', req); }
  /** @pending POST /auth/accept-invite */
  acceptInvite(req: AcceptInviteRequest) { return this.authCall('/auth/accept-invite', req); }
  /** @pending POST /auth/logout. Best effort: a failure here never blocks signing out on the phone. */
  async logout() {
    const store = getRefreshStore();
    const res = await this.send('POST', '/auth/logout', store.kind === 'storage' ? { refreshToken: store.get() } : {}, { withCookies: store.kind === 'cookie' }, getAccessToken());
    if (!res.ok && res.status !== 401) await this.parse<void>(res, {});
  }
  /** Unauthenticated auth endpoints (login, signup, accept-invite). Cookie mode lets the server set the refresh cookie. */
  private async authCall(path: string, body: unknown): Promise<Session> {
    const res = await this.send('POST', path, body, { withCookies: getRefreshStore().kind === 'cookie' }, null);
    return this.parse<Session>(res, {});
  }
  /** @pending GET /staff */
  listStaff() { return this.request<StaffMember[]>('GET', '/staff'); }
  /** @pending POST /staff/invites */
  createInvite(req: CreateInviteRequest) { return this.request<Invite>('POST', '/staff/invites', req); }
  /** @pending DELETE /staff/:id */
  revokeStaff(id: string) { return this.request<void>('DELETE', `/staff/${encodeURIComponent(id)}`); }
  /** Renew the server session now (shares any renewal already in progress). */
  refresh(): Promise<void> {
    return this.renewer.renew();
  }
  pushEvents(req: PushEventsRequest) {
    return this.request<PushEventsResponse>('POST', '/sync/events', req, { timeoutMs: 30_000 });
  }
  applyMutation(id: string, m: Mutation) {
    const k = { idempotencyKey: id };
    switch (m.kind) {
      case 'units.replace': return this.request<void>('PUT', `/products/${m.productId}/units`, m.units, k);
      case 'product.update': return this.request<void>('PATCH', `/products/${m.productId}`, m.patch, k);
      case 'product.create': return this.request<void>('POST', '/products', m.product, k);
      case 'product.delete': return this.request<void>('DELETE', `/products/${m.productId}`, undefined, k);
      case 'audit.record': return this.request<void>('POST', '/audit/device-records', m.record, k); // @pending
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
  /** @pending POST /push/subscriptions */
  subscribePush(req: PushSubscriptionRequest) { return this.request<void>('POST', '/push/subscriptions', req); }
  /** @pending DELETE /push/subscriptions */
  unsubscribePush(req: PushUnsubscribeRequest) { return this.request<void>('DELETE', '/push/subscriptions', req); }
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
