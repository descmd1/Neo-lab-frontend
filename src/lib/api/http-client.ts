import type { ApiClient, ClientContext } from './client';
import {
  ApiError, NetworkError,
  type Alert, type CatalogueTemplate, type Conflict, type ConflictResolution, type CostHistoryPoint, type CsvExportKind,
  type Mutation, type PullResponse, type PushEventsRequest, type PushEventsResponse, type ReportQuery, type ReportSummary,
  type Session,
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
 *  PUT    /suppliers/:id                   Supplier                                  (Idempotency-Key header)
 *  PUT    /purchase-orders/:id             PurchaseOrder                             (Idempotency-Key header)
 *  GET    /catalogue/templates             → CatalogueTemplate[]
 *  GET    /alerts                          → Alert[]
 *  GET    /reports/summary?from&to         → ReportSummary
 *  GET    /reports/export.csv?kind&from&to → text/csv
 *  GET    /suppliers/cost-history?productId&supplierId → CostHistoryPoint[]
 */
export class HttpApiClient implements ApiClient {
  constructor(private baseUrl: string, private ctx: ClientContext, private onSession?: (s: Session) => void) {}

  private async request<T>(method: string, path: string, body?: unknown, opts: { idempotencyKey?: string; raw?: boolean; auth?: boolean; timeoutMs?: number } = {}): Promise<T> {
    const session = this.ctx.getSession();
    const headers: Record<string, string> = { Accept: opts.raw ? 'text/csv' : 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (opts.auth !== false && session) headers.Authorization = `Bearer ${session.accessToken}`;
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20_000);
    let res: Response;
    try {
      res = await fetch(this.baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal });
    } catch {
      throw new NetworkError();
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 401 && opts.auth !== false && session?.refreshToken && !path.startsWith('/auth/')) {
      const fresh = await this.refresh(session.refreshToken);
      this.onSession?.(fresh);
      return this.request<T>(method, path, body, opts);
    }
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

  login(phoneOrEmail: string, password: string) {
    return this.request<Session>('POST', '/auth/login', { login: phoneOrEmail, password }, { auth: false });
  }
  refresh(refreshToken: string) {
    return this.request<Session>('POST', '/auth/refresh', { refreshToken }, { auth: false });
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
