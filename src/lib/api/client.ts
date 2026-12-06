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
  // auth (FE-05 consumes these; included so the session layer is complete)
  login(phoneOrEmail: string, password: string): Promise<Session>;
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

  // reports (FE-16)
  getReportSummary(q: ReportQuery): Promise<ReportSummary>;
  exportCsv(kind: CsvExportKind, q: ReportQuery): Promise<Blob>;

  // suppliers (FE-23, P1)
  getCostHistory(productId?: string, supplierId?: string): Promise<CostHistoryPoint[]>;
}

export interface ClientContext {
  getSession(): SessionProfile | null;
  /** Dev-only: role override used by the mock server to emulate BE-05 field stripping. */
  getRole(): Role;
}
