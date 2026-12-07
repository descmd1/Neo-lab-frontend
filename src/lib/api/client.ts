import type {
  Alert,
  CatalogueTemplate,
  Conflict,
  ConflictResolution,
  CostHistoryPoint,
  CsvExportKind,
  Mutation,
  PullResponse,
  PushEventsRequest,
  PushEventsResponse,
  ReportQuery,
  ReportSummary,
  Session,
  Role,
  SignupRequest,
  AcceptInviteRequest,
  StaffMember,
  CreateInviteRequest,
  Invite,
  PushSubscriptionRequest,
  PushUnsubscribeRequest,
} from './contract';
import type { SessionProfile } from '../auth/session';

/**
 * Everything the PWA needs from the backend. Two implementations:
 *  - MockApiClient (src/lib/api/mock) — in-browser fake server, used until the Nest.js API is on staging.
 *  - HttpApiClient (src/lib/api/http-client.ts) — real REST calls; endpoint paths are documented there.
 *
 * Both must throw `NetworkError` for connectivity problems and `ApiError` for 4xx.
 */
export interface ApiClient {
  // auth (FE-05)
  login(phoneOrEmail: string, password: string): Promise<Session>;
  /** @pending POST /auth/signup (readiness report §2 row 3) */
  signup(req: SignupRequest): Promise<Session>;
  /** @pending POST /auth/logout (row 4). Best effort: revokes the refresh credential on the server. */
  logout(): Promise<void>;
  /** @pending POST /auth/accept-invite (row 8) */
  acceptInvite(req: AcceptInviteRequest): Promise<Session>;

  // staff (FE-05.3)
  /** @pending GET /staff (row 5) */
  listStaff(): Promise<StaffMember[]>;
  /** @pending POST /staff/invites (row 6) */
  createInvite(req: CreateInviteRequest): Promise<Invite>;
  /** @pending DELETE /staff/:id (row 7): revoke an invite or remove a person */
  revokeStaff(id: string): Promise<void>;
  /** Renew the server session (single flight, bounded). Throws SessionExpiredError if refused. */
  refresh(): Promise<void>;

  // sync (FE-04)
  pushEvents(req: PushEventsRequest): Promise<PushEventsResponse>;
  applyMutation(mutationId: string, m: Mutation): Promise<void>;
  pull(cursor: string | null): Promise<PullResponse>;
  resolveConflict(id: string, resolution: ConflictResolution): Promise<Conflict>;

  // catalogue (FE-07 consumes)
  listCatalogueTemplates(): Promise<CatalogueTemplate[]>;

  // alerts (FE-14/15 consume)
  listAlerts(): Promise<Alert[]>;
  /** @pending POST /push/subscriptions (readiness report §2 row 20). Upsert by endpoint. */
  subscribePush(req: PushSubscriptionRequest): Promise<void>;
  /** @pending DELETE /push/subscriptions (row 21). Removing an unknown endpoint is not an error. */
  unsubscribePush(req: PushUnsubscribeRequest): Promise<void>;

  // reports (FE-16)
  getReportSummary(q: ReportQuery): Promise<ReportSummary>;
  exportCsv(kind: CsvExportKind, q: ReportQuery): Promise<Blob>;

  // suppliers (FE-23, P1)
  getCostHistory(productId?: string, supplierId?: string): Promise<CostHistoryPoint[]>;
}

export interface ClientContext {
  getSession(): SessionProfile | null;
  /**
   * Deprecated, ignored since Batch 2: the mock decides the role from its own user registry, as a real
   * server would from the token, so a phone can't claim a role it doesn't have. Kept optional for callers.
   */
  getRole?(): Role;
}
