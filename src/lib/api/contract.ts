/**
 * API CONTRACT (frontend proposal for BE-03).
 *
 * These types are what the PWA expects from the Nest.js API. When Timi publishes the
 * OpenAPI spec + generated TypeScript client (BE-03), replace this file with re-exports
 * from the generated client, and fix any compile errors in src/lib/api/http-client.ts only.
 * Screens never import fetch or endpoint paths directly.
 *
 * Conventions (agreed in the task plan / BE-02):
 * - Money is an integer in minor units (kobo, pesewas, pence, cents). Field names end in `Minor`.
 * - Quantities are decimals in the product's BASE unit unless the name says otherwise.
 *   Field names end in `Base` when in base units. Backend should store numeric(14,4).
 * - IDs are UUID v4 strings. Stock event IDs are generated ON THE DEVICE (idempotency key).
 * - Timestamps are ISO-8601 UTC strings. Dates without time (expiry) are 'YYYY-MM-DD'.
 * - Cost fields are OPTIONAL on every type: the API strips them for attendants (BE-05).
 */

export type Role = 'owner' | 'manager' | 'attendant';
export type CurrencyCode = 'NGN' | 'GHS' | 'GBP' | 'USD' | 'EUR';
export type ISODate = string; // '2026-12-06'
export type ISODateTime = string; // '2026-12-06T10:15:00.000Z'
export type UUID = string;

// ---------- Auth & business (BE-04 / BE-05 / BE-06) ----------

export interface Business {
  id: UUID;
  name: string;
  currency: CurrencyCode;
  createdAt: ISODateTime;
}

export interface User {
  id: UUID;
  name: string;
  phone?: string;
  email?: string;
  role: Role;
  /**
   * Backend D-073: the account was created by an owner or admin with a temporary password. Until the
   * person chooses their own, the server refuses everything except GET /me and change-password
   * (403 password_change_required), so the app shows only the "choose your password" screen.
   */
  mustChangePassword?: boolean;
}

export interface Session {
  accessToken: string;
  refreshToken: string;
  /** epoch ms */
  expiresAt: number;
  user: User;
  business: Business;
  /** Real backend only: the server's id for this device (sent again on the next sign-in). */
  deviceId?: string;
  /** Real backend only: the business's IANA time zone. */
  timezone?: string;
  /** Real backend only: what this role may do (GET /me), e.g. 'cost.view'. */
  permissions?: string[];
}

// ---------- Catalogue (BE-07 / BE-08 / BE-09) ----------

export interface Unit {
  id: UUID;
  productId: UUID;
  /** e.g. 'kg', '50 kg bag', 'cup', 'paint bucket' */
  name: string;
  /** How many BASE units are in ONE of this unit. Base unit has factor 1. */
  factor: number;
  isBase: boolean;
  /** Selling price for one of this unit. Absent = not sold in this unit. */
  sellPriceMinor?: number;
  /** The unit pre-selected on the Quick Sale screen. Exactly one per product. */
  isDefaultSale: boolean;
  /** Whether fractional quantities (½ bag) are allowed when selling in this unit. */
  allowFraction: boolean;
}

export interface Product {
  id: UUID;
  name: string;
  category: string;
  photoUrl?: string;
  sku?: string;
  /** Alert when on-hand (base units) falls to or below this. */
  reorderLevelBase: number;
  isFavourite: boolean;
  /** Set when the product is deleted; deleted products still appear in pulls so devices can flag conflicts. */
  deletedAt?: ISODateTime;
  updatedAt: ISODateTime;
}

/**
 * Editable product fields. `photoUrl` may be a compressed JPEG data URL until
 * POST /uploads/photo is agreed (see FRONTEND_PLAN "Contract additions").
 */
export type ProductPatch = Partial<Pick<Product, 'reorderLevelBase' | 'isFavourite' | 'name' | 'category' | 'sku' | 'photoUrl'>>;

/** Product + units, as returned by GET /products/:id and in sync pulls. */
export interface ProductWithUnits extends Product {
  units: Unit[];
}

export interface CatalogueTemplate {
  key: string;
  name: string;
  category: string;
  units: Array<Pick<Unit, 'name' | 'factor' | 'isBase' | 'isDefaultSale' | 'allowFraction'>>;
}

// ---------- Batches & stock (BE-11 / BE-14 / BE-16) ----------

export interface Batch {
  id: UUID;
  productId: UUID;
  receivedAt: ISODateTime;
  expiryDate?: ISODate;
  qtyReceivedBase: number;
  qtyRemainingBase: number;
  /** stripped for attendants */
  costPerBaseMinor?: number;
  supplierId?: UUID;
}

/** POST /stock/:productId/batches/:batchId/approve-expired: an owner or admin allowed an expired batch to be sold. */
export interface ExpiredStockApproval {
  id: UUID;
  productId: UUID;
  batchId: UUID;
  expiryDate: ISODate;
  /** what was left when it was approved (a decimal string, backend D-055) */
  qtyRemainingBase: string;
  note?: string;
  approvedByUserId: UUID;
  approvedAt: ISODateTime;
}

export interface StockLevel {
  productId: UUID;
  qtyOnHandBase: number;
  /** Quantity not tied to any batch (e.g. after a sale with no stock). Can be negative. */
  looseQtyBase: number;
  nearestExpiry?: ISODate;
  /** stripped for attendants */
  valueMinor?: number;
  /** Last known cost per base unit; stripped for attendants */
  lastCostPerBaseMinor?: number;
}

// ---------- Stock events (BE-10) — the heart of offline sync ----------

export type SpoilageReason = 'expired' | 'spoiled' | 'damaged' | 'pests' | 'theft' | 'other';
export type AdjustmentReason = 'found' | 'correction' | 'returned' | 'other';

interface EventBase<T extends string, P> {
  /** Client-generated UUID. Server MUST treat a repeated id as a duplicate (idempotency). */
  id: UUID;
  type: T;
  businessId: UUID;
  productId: UUID;
  deviceId: string;
  userId: UUID;
  /** When it happened on the device. Server orders projection by (occurredAt, id). */
  occurredAt: ISODateTime;
  payload: P;
}

export type SaleEvent = EventBase<'sale', {
  unitId: UUID;
  qty: number; // in unitId
  qtyBase: number;
  unitPriceMinor: number;
  totalMinor: number;
}>;

export type SaleVoidEvent = EventBase<'sale_void', { saleEventId: UUID }>;

export type StockInEvent = EventBase<'stock_in', {
  /** Client-generated batch id so the device can show the batch before sync. */
  batchId: UUID;
  unitId: UUID;
  qty: number;
  qtyBase: number;
  costPerUnitMinor?: number;
  totalCostMinor?: number;
  expiryDate?: ISODate;
  supplierId?: UUID;
  purchaseOrderId?: UUID;
}>;

export type SpoilageEvent = EventBase<'spoilage', {
  unitId: UUID;
  qty: number;
  qtyBase: number;
  reason: SpoilageReason;
  note?: string;
}>;

export type AdjustmentEvent = EventBase<'adjustment', {
  qtyBaseDelta: number;
  reason: AdjustmentReason;
  note?: string;
}>;

/**
 * One counted product within a stock count session (BE-17).
 * Sets on-hand to `countedBase` AS OF occurredAt; any event after occurredAt
 * (e.g. a sale on another device) still applies on top. This is what makes
 * counting safe while the shop keeps selling.
 */
export type CountEvent = EventBase<'count', {
  countSessionId: UUID;
  /**
   * DEF-028: who did the counting, when that is not the event's author. A count confirmed by an owner
   * or manager is written with `userId` = the confirmer and `countedByUserId` = the person who counted.
   */
  countedByUserId?: UUID;
  expectedBase: number; // what this device expected; informational
  countedBase: number;
  unitId: UUID;
  countedQty: number;
}>;

export type StockEvent =
  | SaleEvent
  | SaleVoidEvent
  | StockInEvent
  | SpoilageEvent
  | AdjustmentEvent
  | CountEvent;

export type StockEventType = StockEvent['type'];

/** POST /sync/events */
export interface PushEventsRequest {
  deviceId: string;
  events: StockEvent[];
}
export interface PushEventsResponse {
  accepted: UUID[];
  /** Already received earlier — device should mark them synced. */
  duplicates: UUID[];
  /** Permanently invalid (bad payload, forbidden). Device should show them on the sync screen. */
  rejected: Array<{ id: UUID; code: string; message: string }>;
}

// ---------- Catalogue mutations (offline-queued REST calls) ----------

/**
 * Non-event changes (catalogue, suppliers, POs) are queued on the device as mutations and
 * replayed in order when online. Each has a client `mutationId` sent as `Idempotency-Key`.
 */
/** FE-07.2: most products in one POST /products/bulk (readiness report row 13: ≤ 100). */
export const PRODUCTS_BULK_MAX = 100;

export type Mutation =
  | { kind: 'units.replace'; productId: UUID; units: Unit[] }
  | { kind: 'product.update'; productId: UUID; patch: ProductPatch }
  /** PROPOSED (FE-06/07), pending agreement with backend: POST /products. Client-generated id. */
  | { kind: 'product.create'; productId: UUID; product: ProductWithUnits }
  /** PROPOSED (FE-06), pending agreement with backend: DELETE /products/:id (soft delete, sets deletedAt). */
  | { kind: 'product.delete'; productId: UUID }
  /**
   * @pending Backend has not confirmed this endpoint (readiness report §2 row 13): POST /products/bulk (FE-07.2, DEF-011).
   * Many new products in ONE request (catalogue picker), at most PRODUCTS_BULK_MAX; client-generated ids.
   */
  | { kind: 'products.createMany'; products: ProductWithUnits[] }
  /** @pending Backend has not confirmed this endpoint (readiness report §2 row 27): POST /audit/device-records. FE-04.5 */
  | { kind: 'audit.record'; record: DeviceAuditRecord }
  /** DEF-028 (readiness report §2 row 30): POST /stock/counts. Sent only by the person who counted. */
  | { kind: 'count.submit_for_review'; review: CountReviewRequest }
  | { kind: 'supplier.upsert'; supplier: Supplier }
  | { kind: 'po.upsert'; purchaseOrder: PurchaseOrder };

/** Answer to `products.createMany` (POST /products/bulk): each product is accepted or refused on its own. */
export interface BulkCreateResult {
  /** ids the shop now has, including ones it already had */
  created: UUID[];
  rejected: Array<{ id: UUID; code: string; message: string; existingProductId?: UUID }>;
}

// ---------- Sync pull (BE-12) / conflicts (BE-13) ----------

export type ConflictKind = 'negative_stock' | 'product_deleted' | 'out_of_order' | 'clock_suspect' | 'unit_mismatch' | 'expired_stock';

export interface Conflict {
  id: UUID;
  kind: ConflictKind;
  productId: UUID;
  eventId?: UUID;
  message: string;
  detectedAt: ISODateTime;
  status: 'open' | 'resolved';
  resolution?: 'accepted' | 'adjusted' | 'voided';
}

export type ConflictResolution =
  | { action: 'accept' }
  | { action: 'adjust'; qtyBase: number } // set on-hand to this
  | { action: 'void' }; // void the offending sale

/** GET /sync/pull?cursor= */
export interface PullResponse {
  /** Opaque. Send it back next time. */
  cursor: string;
  serverTime: ISODateTime;
  /** true = these lists are complete, replace local copy. false = deltas only. */
  full: boolean;
  products: ProductWithUnits[];
  stock: StockLevel[];
  batches: Batch[];
  conflicts: Conflict[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  users: Array<Pick<User, 'id' | 'name' | 'role'>>;
}

// ---------- Alerts (BE-18) ----------

export interface Alert {
  id: UUID;
  kind: 'low_stock' | 'near_expiry';
  productId: UUID;
  batchId?: UUID;
  message: string;
  createdAt: ISODateTime;
}

// ---------- Reports (BE-19 / BE-20) ----------

export interface ReportQuery {
  from: ISODate; // inclusive
  to: ISODate; // inclusive
}

export interface ProductFigure {
  productId: UUID;
  name: string;
  qtyBase: number;
  baseUnitName: string;
  salesMinor: number;
}

export interface ReportSummary {
  from: ISODate;
  to: ISODate;
  currency: CurrencyCode;
  salesMinor: number;
  salesCount: number;
  /*
   * Cost figures: owner/manager only, and absent when not known. Absent is not zero (src/lib/domain/report-figures.ts).
   */
  /** cost of the sales whose cost is known */
  costOfSalesMinor?: number;
  /** profit on the sales whose cost is known; absent when there were sales but none has a known cost */
  grossProfitMinor?: number;
  /** a percentage of the sales whose cost is known */
  marginPct?: number;
  wasteValueMinor?: number;
  stockValueMinor?: number;
  /** how much of the sales the profit covers */
  margin?: {
    salesCount: number;
    costedSalesCount: number;
    grossMarginMinor: number;
    grossMarginBps: number | null;
    /** share of the sales value whose cost is known, in 1/100 of a percent; null when there were no sales */
    coverageBps: number | null;
  };
  /** complete: false = some stock has no known cost and is not in the value */
  stockValue?: { valueMinor: number; complete: boolean };
  daily: Array<{ date: ISODate; salesMinor: number }>;
  topSellers: ProductFigure[];
  slowMovers: ProductFigure[];
  wasteByReason: Array<{ reason: SpoilageReason; valueMinor: number; count: number }>;
  reorder: Array<{ productId: UUID; name: string; onHandBase: number; reorderLevelBase: number; baseUnitName: string }>;
  generatedAt: ISODateTime;
}

export type CsvExportKind = 'summary' | 'stock' | 'sales';

// ---------- Suppliers & purchasing (BE-25, P1) ----------

export interface Supplier {
  id: UUID;
  name: string;
  phone?: string;
  leadTimeDays: number;
  note?: string;
  updatedAt: ISODateTime;
}

export interface PurchaseOrderLine {
  productId: UUID;
  unitId: UUID;
  qty: number;
  /** stripped for attendants */
  expectedCostPerUnitMinor?: number;
  receivedQty?: number;
}

export interface PurchaseOrder {
  id: UUID;
  supplierId: UUID;
  status: 'draft' | 'sent' | 'received' | 'cancelled';
  lines: PurchaseOrderLine[];
  createdAt: ISODateTime;
  expectedAt?: ISODate;
  receivedAt?: ISODateTime;
  updatedAt: ISODateTime;
}

export interface CostHistoryPoint {
  productId: UUID;
  supplierId?: UUID;
  date: ISODateTime;
  costPerBaseMinor: number;
}

// ---------- ACCOUNTS AND STAFF (FE-05): shapes of the Nest.js API (Neo-lab-backend) ----------
// Taken from the frontend's first connection to the real backend (commit e310c82). These endpoints exist
// in the backend; they have not yet been checked by this repository's integration tests against a staging
// server (readiness report §2 and §7). The mock backend implements the same shapes for demos and tests.

/** POST /auth/register (invite-only: needs a registration code from the platform operator) */
/** POST /auth/google/register (backend D-091): a business for a Google account that has none yet. */
export interface GoogleRegisterInput {
  /** The ID token (credential) from Google Identity Services. */
  idToken: string;
  businessName: string;
  currency: CurrencyCode;
  timezone: string;
}

export interface RegisterInput {
  /** Optional since backend D-073 (open sign-up). Codes issued by a platform operator still work. */
  registrationCode?: string;
  businessName: string;
  currency: CurrencyCode;
  /** IANA time zone, e.g. Africa/Lagos */
  timezone: string;
  ownerName: string;
  /** The owner signs in with email. */
  email: string;
  password: string;
}

/** POST /auth/accept-invite: a staff invite code plus email or phone (E.164) to sign in with. */
export interface AcceptInviteInput {
  code: string;
  displayName: string;
  email?: string;
  phone?: string;
  password: string;
}

/** GET /staff */
export interface StaffMember {
  id: UUID;
  displayName: string;
  email: string | null;
  phone: string | null;
  role: Role;
  status: 'active' | 'deactivated';
  createdAt: ISODateTime;
  deactivatedAt: ISODateTime | null;
  /** D-073: added directly by an owner or admin and has not signed in to choose a password yet */
  awaitingFirstSignIn?: boolean;
}

/**
 * POST /staff (backend D-073): the owner or an admin adds a person directly. They sign in with the
 * email or phone and this temporary password, then must choose their own password.
 */
export interface CreateStaffInput {
  role: 'manager' | 'attendant';
  displayName: string;
  email?: string;
  /** E.164, e.g. +2348012345678 */
  phone?: string;
  temporaryPassword: string;
}

/** GET /staff/invites; POST /staff/invites returns one with its `code` (shown once). */
export interface StaffInvite {
  id: UUID;
  role: 'manager' | 'attendant';
  inviteeName: string | null;
  expiresAt: ISODateTime;
  acceptedAt?: ISODateTime | null;
  revokedAt?: ISODateTime | null;
  status?: 'pending' | 'accepted' | 'revoked' | 'expired' | string;
}

/** PATCH /staff/:id */
export interface StaffUpdate {
  status?: 'active' | 'deactivated';
  role?: 'manager' | 'attendant';
  displayName?: string;
}

// ---------- PENDING BACKEND CONFIRMATION (FE-04.5, FE-15) ----------
// Everything below is a FRONTEND PROPOSAL. The backend has not confirmed these endpoints or shapes.
// Rows refer to BACKEND_INTEGRATION_READINESS_REPORT.md §2. Do not describe them as existing backend
// features. The mock backend implements them so the screens can be built and tested.

/**
 * @pending Backend has not confirmed this endpoint (readiness report §2 row 27): POST /audit/device-records.
 * A record of unsent changes thrown away on a shared phone (FE-04.5). Never contains cost values.
 */
export interface DeviceAuditRecord {
  id: UUID;
  at: ISODateTime;
  deviceId: string;
  businessId: UUID;
  action: 'outbox.discard';
  byUserId: UUID;
  byUserName: string;
  byRole: Role;
  /** whose changes were thrown away (may equal byUserId) */
  ofUserId: UUID;
  ofUserName?: string;
  /** e.g. { sale: 3, stock_in: 1, 'product.update': 1 } */
  counts: Record<string, number>;
  items: Array<{ kind: string; id: string; productId?: UUID; productName?: string; qty?: number; unitName?: string; occurredAt?: ISODateTime }>;
}

/** Kinds of alert a person can choose to be notified about (FE-15). */
export type AlertKind = Alert['kind'];

/**
 * @pending Backend has not confirmed this endpoint (readiness report §2 row 20): POST /push/subscriptions → 204.
 * Registers (or updates: same endpoint = same subscription) this phone's web-push subscription for the
 * SIGNED-IN person. The server sends that person only their own shop's alerts, filtered by `kinds`.
 */
export interface PushSubscriptionRequest {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  deviceId: string;
  kinds: AlertKind[];
}

/** @pending Backend has not confirmed this endpoint (readiness report §2 row 21): DELETE /push/subscriptions → 204 */
export interface PushUnsubscribeRequest { endpoint: string }

/**
 * @pending Push message payload (readiness report §3 item 4). The service worker shows details only if
 * `userId` and `businessId` match the person signed in on the phone; otherwise a generic notice.
 */
export interface PushPayload {
  alertId: string;
  kind: AlertKind;
  businessId: UUID;
  userId: UUID;
  title: string;
  body: string;
  /** where a tap opens; defaults to /alerts/ */
  url?: string;
}

// ---------- Errors ----------

/** Thrown by the transport for network problems (offline, timeout, 5xx). Sync engine retries these. */
export class NetworkError extends Error {
  constructor(message = 'Network unavailable') {
    super(message);
    this.name = 'NetworkError';
  }
}

/** The server asked us to slow down (429). Temporary like any network problem, but retrying at once cannot help. */
export class RateLimitedError extends NetworkError {
  constructor(message = 'Too many attempts. Wait a little and try again.') {
    super(message);
    this.name = 'RateLimitedError';
  }
}

/** One reason in an error response. Branch on `rule`, never on the message. */
export interface ApiErrorDetail {
  field?: string;
  rule?: string;
  message?: string;
  /** with rule `duplicate_name`: the shop's product that already has the name */
  existingProductId?: UUID;
}

/** Thrown for 4xx responses. Not retried. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: ApiErrorDetail[]) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * The server refused to renew the session (FE-04.1 / DEF-022). Data on the phone is kept;
 * the outbox waits until the same person signs in again. Not a permanent rejection of any change.
 */
export class SessionExpiredError extends ApiError {
  constructor(message = 'Your sign-in has expired. Sign in again to send your changes.') {
    super(401, 'session_expired', message);
    this.name = 'SessionExpiredError';
  }
}

// ---------- ACTIVITY LOG (FE-18, DEF-007): PENDING BACKEND CONFIRMATION ----------
// Owner's decision (Batch 4): activity is SHOP-WIDE. Everyone in the shop (attendants included) sees every entry of
// their own shop: who did it, what changed, the product, the quantity and when. Financial values (`valueMinor`) are
// sent only to callers whose effective permissions include `cost.view` (the phone's `viewCost`); the role alone
// never decides it. No one ever sees another shop's activity. The actor is always the person who made the change,
// never whoever is signed in when it is read. The same rules apply to filters, pages, offline entries and the
// shared-phone discard records.

/** What an activity entry records: a stock event, a queued change, or a decision made on the server. */
export type ActivityKind =
  | StockEventType
  | Mutation['kind']
  | 'conflict.resolve'
  | 'count.return';

/**
 * @pending Backend has not confirmed this endpoint (readiness report §2 row 23): one entry of GET /activity.
 * Money never appears in `summary`; the only financial field is `valueMinor`, absent without `cost.view`.
 */
export interface ActivityEntry {
  /** the event id, or the id of the change or decision */
  id: UUID;
  /** when it happened (an event's occurredAt; a change's or decision's server time) */
  at: ISODateTime;
  kind: ActivityKind;
  /** the person who made the change (for a confirmed count: the confirmer) */
  userId: UUID;
  userName: string;
  deviceId?: string;
  productId?: UUID;
  productName?: string;
  /** plain words, no money, e.g. "Sold 2 cup", "Changed units of Garri" */
  summary: string;
  /** quantity in `unitName`, where the change has one */
  qty?: number;
  unitName?: string;
  /** a count confirmed by an owner or manager: who did the counting (DEF-028) */
  countedBy?: { id: UUID; name: string };
  /** FINANCIAL, only with `cost.view`: sale total, delivery cost, or spoilage at cost, in minor units */
  valueMinor?: number;
}

/** @pending (row 23) GET /activity query: filters apply before paging; `before` is the `next` of an earlier page. */
export interface ActivityQuery {
  before?: string;
  /** 1–200, default 50 */
  limit?: number;
  productId?: UUID;
  userId?: UUID;
  type?: ActivityKind;
}

/** @pending (row 23) One page of GET /activity, newest first. `next` is absent on the last page. */
export interface ActivityPage {
  entries: ActivityEntry[];
  next?: string;
}

// ---------- STOCK COUNT REVIEW (DEF-028, FE-13) ----------
// Status (12 Dec 2026): implemented on backend `main` at 404a45b; verified against a local controlled backend
// (A17); NOT verified on a deployed staging or production backend.
// Owner's decision (7 Dec 2026): owners and managers can view and confirm counts made by others in the same shop;
// attendants create and view their own counts only and confirm none. Both the counter's and the confirmer's
// identity are kept. The server is the authority for every rule below; the phone checks them too.
// Agreed with the backend audit (7 Dec 2026): paths under /stock/counts; quantities are DECIMAL STRINGS (backend
// D-055: at most 6 places, e.g. "12.5"), which the phone converts for calculations and display; the server
// derives the counter from the token. Sending for review needs `count.request_review` (all roles); confirming
// and returning need `count.submit` (owners and managers; D-012 unchanged).
// Rows refer to BACKEND_INTEGRATION_READINESS_REPORT.md §2 (rows 30–34).

/** A quantity as an exact decimal string (backend D-055), e.g. "2", "12.5", "0.125". At most 6 decimal places. */
export type DecimalString = string;

export type CountReviewStatus = 'awaiting_confirmation' | 'confirmed' | 'returned';

/** One counted product. `countedAt` is when it was counted: sales after that still apply on top. */
export interface CountReviewLine {
  productId: UUID;
  unitId: UUID;
  countedQty: DecimalString;
  countedBase: DecimalString;
  /** what the counter's phone expected; informational (the server replays its own expected stock) */
  expectedBase: DecimalString;
  countedAt: ISODateTime;
  /**
   * Server-computed, in responses only (never sent): what happened to this product AFTER `countedAt`, so an old
   * count can be judged before confirming (owner's decision 11, 7 Dec 2026).
   */
  changesSinceCount?: {
    salesBase: DecimalString;
    otherMovementsBase: DecimalString;
    movementCount: number;
    lastMovementAt?: ISODateTime;
  };
}

/**
 * (row 30) POST /stock/counts (+ Idempotency-Key = id). Needs `count.request_review`. The server takes the
 * counter from the token: if `countedByUserId` is sent and differs from the signed-in person it refuses with 403
 * `user_mismatch` (a client-sent identity is never the source of authorship). `businessId` likewise must be the
 * token's shop (403 `wrong_business`). Queued in the outbox like any change, so it is held, never sent, while
 * someone else is signed in on the phone.
 */
export interface CountReviewRequest {
  /** the phone's count session id (client-generated) */
  id: UUID;
  businessId: UUID;
  /** checked against the token, never used as the author */
  countedByUserId: UUID;
  /** informational; the server uses the token's device */
  deviceId: string;
  scope: 'full' | 'partial';
  label?: string;
  startedAt: ISODateTime;
  submittedAt: ISODateTime;
  lines: CountReviewLine[];
}

/** (rows 30–33) A count waiting for, or past, confirmation. Never contains cost. */
export interface CountReview {
  id: UUID;
  businessId: UUID;
  status: CountReviewStatus;
  countedBy: { id: UUID; name: string };
  deviceId: string;
  scope: 'full' | 'partial';
  label?: string;
  startedAt: ISODateTime;
  submittedAt: ISODateTime;
  lines: CountReviewLine[];
  confirmedBy?: { id: UUID; name: string };
  confirmedAt?: ISODateTime;
  /** the count events the server wrote on confirmation (author = confirmer, countedByUserId = counter) */
  eventIds?: UUID[];
  returnedBy?: { id: UUID; name: string };
  returnedAt?: ISODateTime;
  returnReason?: string;
  /**
   * Server-computed (owner's stale-count policy, 7 Dec 2026). A review is stale when MORE THAN `staleThresholdHours`
   * have passed since counting, OR when relevant stock movement happened after counting; each cause is reported
   * separately in `staleReasons`. The phone never computes staleness or keeps its own threshold: it shows what the
   * server says. A stale review is confirmed only by an owner/manager with `acknowledgeChangesSinceCount: true`.
   */
  stale?: boolean;
  staleReasons?: CountStaleReason[];
  /**
   * The age threshold the server applied, from its single central setting (24 hours today). Returned so the phone
   * can explain the warning without defining a value of its own.
   */
  staleThresholdHours?: number;
}

/** Why a review is stale (both can apply). */
export type CountStaleReason = 'age_threshold_exceeded' | 'stock_movement_detected';

/**
 * (row 32) POST /stock/counts/:id/confirm (+ Idempotency-Key). Needs `count.submit` (owner or manager of the same
 * shop; attendants 403; another shop 404). Writes one count event per line (author = confirmer, `countedByUserId` =
 * counter, `countSessionId` = the review id, `occurredAt` = the line's `countedAt`), then the review is `confirmed`.
 * Confirming an already-confirmed review returns it unchanged (no second set of events: event ids are deterministic,
 * from the review id and product id, and unique in the database); a returned one: 409. A STALE review is refused
 * with 409 `stale_count_unacknowledged` unless `acknowledgeChangesSinceCount` is true, which the phone sends only
 * after the person has seen the counting date and the changes since, and confirmed explicitly. Counting time
 * (`countedAt`, kept as the events' time) and confirmation time (`confirmedAt`, server clock) are both kept.
 * `deviceId` and `confirmedAt` are informational: the server uses the token's device and its own clock.
 */
export interface CountConfirmRequest {
  acknowledgeChangesSinceCount?: boolean;
  deviceId?: string;
  confirmedAt?: ISODateTime;
}

/** (row 33) POST /stock/counts/:id/return: needs `count.submit`; sends a count back with a reason; nothing is written to stock. */
export interface CountReturnRequest {
  reason: string;
}

// ---------- AUDIT LOG (backend D-074): GET /audit, owner and admin ----------

/** access: sign-ins and passwords; staff: people, roles, invites; catalogue: products, units, suppliers,
 * purchase orders; stock: counts, expired-stock approvals, sync decisions; other: alerts, notifications, exports */
export type AuditCategory = 'access' | 'staff' | 'catalogue' | 'stock' | 'other';

export interface AuditPerson { id: UUID; name: string }

export interface AuditEntry {
  id: UUID;
  at: ISODateTime;
  /** e.g. auth.signed_in, staff.created, product.updated */
  action: string;
  outcome: 'success' | 'denied';
  /** who did it (null: unknown or signed-out caller, e.g. a failed sign-in) */
  actor: AuditPerson | null;
  /** the person it was done to, if any */
  target: AuditPerson | null;
  /** ids, field names, counts and fixed reasons only */
  details: Record<string, string | number | boolean | null>;
}

export interface AuditPage { entries: AuditEntry[]; page: number; pageSize: number; total: number }

export interface AuditQuery { page?: number; pageSize?: number; category?: AuditCategory }
