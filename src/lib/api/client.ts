import type {
  Batch,
  BulkCreateResult,
  ActivityPage,
  ActivityQuery,
  Alert,
  CatalogueTemplate,
  Conflict,
  ConflictResolution,
  CostHistoryPoint,
  CsvExportKind,
  ExpiredStockApproval,
  Mutation,
  PullResponse,
  PushEventsRequest,
  PushEventsResponse,
  ReportQuery,
  ReportSummary,
  Session,
  Role,
  GoogleRegisterInput,
  RegisterInput,
  AcceptInviteInput,
  AuditPage,
  AuditQuery,
  CreateStaffInput,
  StaffMember,
  StaffInvite,
  StaffUpdate,
  PushSubscriptionRequest,
  CountReview,
  CountReviewStatus,
  CountConfirmRequest,
  CountReturnRequest,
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
  // auth (FE-05). Shapes of the real API (see contract.ts "ACCOUNTS AND STAFF").
  /** POST /auth/login with an email or a phone number (E.164), then GET /me. */
  login(identifier: string, password: string): Promise<Session>;
  /** POST /auth/register (open sign-up, D-073: no code needed), then GET /me. */
  register(input: RegisterInput): Promise<Session>;
  /**
   * POST /auth/google (D-091) with a Google ID token, then GET /me. Throws ApiError 404 `not_found` when no
   * account uses that Google email: offer googleRegister.
   */
  googleSignIn(idToken: string): Promise<Session>;
  /** POST /auth/google/register (D-091): creates the business; the owner is named from Google. Then GET /me. */
  googleRegister(input: GoogleRegisterInput): Promise<Session>;
  /** POST /auth/accept-invite, then GET /me. */
  acceptInvite(input: AcceptInviteInput): Promise<Session>;
  /** POST /auth/reset-password with a one-time code from an owner or manager. */
  resetPassword(code: string, newPassword: string): Promise<void>;
  /** POST /auth/change-password (signed in). Clears "must choose a password" (D-073). */
  changePassword(currentPassword: string, newPassword: string): Promise<void>;
  /** POST /auth/logout. Best effort: revokes the refresh credential on the server. */
  logout(): Promise<void>;

  // staff (FE-05.3): owner / manager
  listStaff(): Promise<StaffMember[]>;
  /** GET /audit (D-074): the business's audit log, newest first. Owner and admin. */
  listAudit(q?: AuditQuery): Promise<AuditPage>;
  /** POST /staff (D-073): add a person directly with a temporary password. Owner: admin or staff; admin: staff. */
  createStaff(input: CreateStaffInput): Promise<StaffMember>;
  listInvites(): Promise<StaffInvite[]>;
  /** The returned code is shown once. */
  createInvite(role: 'manager' | 'attendant', inviteeName?: string): Promise<StaffInvite & { code: string }>;
  revokeInvite(id: string): Promise<void>;
  updateStaff(id: string, patch: StaffUpdate): Promise<StaffMember>;
  /** A one-time password reset code for a member of staff. */
  issueResetCode(id: string): Promise<{ code: string; expiresAt: string }>;
  /** Renew the server session (single flight, bounded). Throws SessionExpiredError if refused. */
  refresh(): Promise<void>;

  // sync (FE-04)
  pushEvents(req: PushEventsRequest): Promise<PushEventsResponse>;
  /** `products.createMany` answers product by product; every other change is accepted (resolves) or refused (throws). */
  applyMutation(mutationId: string, m: Mutation): Promise<BulkCreateResult | void>;
  pull(cursor: string | null): Promise<PullResponse>;
  resolveConflict(id: string, resolution: ConflictResolution): Promise<Conflict>;

  // expired stock (needs a connection)
  /** GET /stock/:productId/batches: what is left of each delivery of a product. */
  listBatches(productId: string): Promise<Batch[]>;
  /** POST /stock/:productId/batches/:batchId/approve-expired: owner/manager only. Repeating it changes nothing. */
  approveExpiredBatch(productId: string, batchId: string, note?: string): Promise<ExpiredStockApproval>;

  // catalogue (FE-07 consumes)
  listCatalogueTemplates(): Promise<CatalogueTemplate[]>;

  // alerts (FE-14/15 consume)
  listAlerts(): Promise<Alert[]>;
  /** @pending POST /push/subscriptions (readiness report §2 row 20). Upsert by endpoint. */
  subscribePush(req: PushSubscriptionRequest): Promise<void>;
  /** @pending DELETE /push/subscriptions (row 21). Removing an unknown endpoint is not an error. */
  unsubscribePush(req: PushUnsubscribeRequest): Promise<void>;

  // stock count review (DEF-028, FE-13). @pending rows 31–33; submission is a queued mutation (row 30).
  /** @pending GET /stock/counts?status=: owner/manager: the shop's counts; attendant: their own only. */
  listCountReviews(q?: { status?: CountReviewStatus }): Promise<CountReview[]>;
  /** @pending GET /stock/counts/:id: 404 for another shop's count, or for an attendant, someone else's. */
  getCountReview(id: string): Promise<CountReview>;
  /** @pending POST /stock/counts/:id/confirm: needs count.submit (owner/manager of the same shop). */
  confirmCountReview(id: string, req: CountConfirmRequest): Promise<CountReview>;
  /** @pending POST /stock/counts/:id/return: needs count.submit (owner/manager of the same shop). */
  returnCountReview(id: string, req: CountReturnRequest): Promise<CountReview>;

  // activity log (FE-18, DEF-007)
  /** @pending GET /activity (readiness report §2 row 23): the shop's activity, newest first; `valueMinor` only with cost.view. */
  getActivity(q?: ActivityQuery): Promise<ActivityPage>;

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
