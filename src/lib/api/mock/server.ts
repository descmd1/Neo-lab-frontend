import Dexie, { type Table } from 'dexie';
import type { ApiClient, ClientContext } from '../client';
import {
  ApiError, NetworkError, SessionExpiredError, PRODUCTS_BULK_MAX,
  type ActivityPage, type ActivityQuery, type AcceptInviteInput, type AuditQuery, type CreateStaffInput, type Business, type CountConfirmRequest, type CountReturnRequest, type CountReview, type CountReviewStatus, type DeviceAuditRecord, type GoogleRegisterInput, type RegisterInput, type StaffUpdate,
  type PushSubscriptionRequest, type PushUnsubscribeRequest,
  type Alert, type Batch, type Conflict, type ConflictResolution, type CostHistoryPoint, type CsvExportKind, type ExpiredStockApproval,
  type BulkCreateResult, type Mutation, type ProductWithUnits, type PullResponse, type PurchaseOrder, type PushEventsRequest,
  type PushEventsResponse, type ReportQuery, type ReportSummary, type Role, type Session, type StockEvent,
  type StockLevel, type Supplier, type CountReviewLine, type CountStaleReason, type CountEvent,
} from '../contract';
import { fromDecimalString, isDecimalString, toDecimalString } from '../../domain/decimal';
import { ActivityQueryError, activityPage, eventEntry, logEntry, mutationLogItem, type ActivityLogItem } from '../../activity/entries';
import { allBatches, project, type ProjectionState, stockLevels } from '../../domain/projection';
import { buildReport, toCsv } from '../../domain/reports';
import { computeAlerts } from '../../domain/alerts';
import { localDate } from '../../domain/dates';
import { baseUnit, fromBase } from '../../domain/units';
import { uuid } from '../../domain/ids';
import { buildSeed, catalogueTemplates, DEMO_BUSINESS, DEMO_USERS } from './seed';
import { getNetworkSim } from './network';
import { mockAuth, permissionsOf, type MockAuth, type MockUser } from './auth';
import { markSessionExpired } from '../../auth/session';

/**
 * MOCK BACKEND — behaves like the Nest.js API described in the task plan, entirely in the browser.
 * Stored in its own IndexedDB database, shared by every tab, so two tabs = two shop devices
 * talking to one server (the week-3 "offline sale on 2 devices" demo).
 *
 * Implements: idempotent event ingestion (BE-10), replay projection (BE-11), cursor pulls (BE-12),
 * conflict flags (BE-13), FEFO (BE-16), alerts (BE-18), reports + CSV (BE-19/20),
 * attendant field stripping (BE-05), suppliers/POs (BE-25).
 */

interface ServerMeta {
  key: 'state';
  seq: number;
  entitySeq: Record<string, number>;
  products: ProductWithUnits[];
  conflicts: Conflict[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  mutationIds: string[];
  seededFor: string;
  /** FE-04.5: records of unsent changes thrown away on shared phones (POST /audit/device-records, pending) */
  auditRecords?: DeviceAuditRecord[];
  /** DEF-028: counts sent for review (POST /stock/counts), stored as received; staleness is computed on read */
  countReviews?: CountReview[];
  /** FE-18: queued changes, conflict resolutions and returned counts, with their actor and time (GET /activity) */
  activityLog?: ActivityLogItem[];
  /** expired batches an owner or manager allowed to be sold */
  expiredApprovals?: ExpiredStockApproval[];
}

/**
 * DEF-028 stale-count policy: the server's ONE central setting (backend COUNT_REVIEW_STALE_AFTER_HOURS = 24),
 * returned in every review as `staleThresholdHours`. The phone has no copy.
 */
export const COUNT_REVIEW_STALE_AFTER_HOURS = 24;

/** Who is calling, as the server sees them (from the token). */
export interface Actor { id: string; name: string; role: Role }

class MockDb extends Dexie {
  meta!: Table<ServerMeta, string>;
  events!: Table<StockEvent, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ meta: 'key', events: 'id, occurredAt, productId, type' });
  }
}

const CHANNEL = 'afroinv-mock-server';
/** Web Lock serialising this demo backend's writes (exclusive) against its reloads for reads (shared), across tabs. */
const LOCK = 'afroinv-mock-server';

export class MockServer {
  private db: MockDb;
  private meta: ServerMeta | null = null;
  private events: StockEvent[] = [];
  private eventIds = new Set<string>();
  private state: ProjectionState | null = null;
  private stale = true;
  private bc: BroadcastChannel | null = null;

  /** The business this server holds data for. One mock server (and IndexedDB) per business: isolated by construction. */
  readonly business: Business;
  private readonly seedDemo: boolean;

  constructor(dbName = 'afroinv-mock-server', opts: { seed?: boolean; business?: Business } = {}) {
    this.db = new MockDb(dbName);
    this.business = opts.business ?? DEMO_BUSINESS;
    this.seedDemo = opts.seed ?? true;
    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel(CHANNEL);
      this.bc.onmessage = () => { this.stale = true; };
    }
  }

  /** Tests only: the events this shop's server has accepted (to check who authored them). */
  async __eventsForTests(): Promise<StockEvent[]> {
    await this.loadForRead();
    return [...this.events];
  }

  /**
   * Callers that need the stored state at the same time (a screen's own read and the sync's pull, when a page opens)
   * share one read of it. Each used to read and project every stored event itself, and under load the second full
   * read held up the demo backend's other calls for several seconds (stability runs, 25 Dec 2026: `alerts:82`).
   * No write can happen while a read is in flight: reads hold the shared lock, writes wait for the exclusive one.
   */
  private loading: Promise<void> | null = null;
  private load(): Promise<void> {
    if (!this.stale && this.meta) return Promise.resolve();
    if (!this.loading) this.loading = this.read().finally(() => { this.loading = null; });
    return this.loading;
  }

  private async read(): Promise<void> {
    const meta = (await this.db.meta.get('state')) ?? (await this.createState());
    this.meta = meta;
    this.events = await this.db.events.toArray();
    this.eventIds = new Set(this.events.map((e) => e.id));
    this.state = project(this.events);
    this.stale = false;
  }

  /** Writes this shop's first stored state: the demo shop's seed, or an empty shop for a new sign-up. */
  private async createState(): Promise<ServerMeta> {
    if (!this.seedDemo) {
      // A newly signed-up shop: empty catalogue, no history.
      const meta = emptyShopMeta();
      await this.db.meta.put(meta);
      return meta;
    }
    const seed = buildSeed();
    const meta: ServerMeta = {
      key: 'state', seq: 1, entitySeq: {}, products: seed.products, conflicts: [], suppliers: seed.suppliers,
      purchaseOrders: seed.purchaseOrders, mutationIds: [], seededFor: localDate(),
    };
    await this.db.transaction('rw', this.db.meta, this.db.events, async () => {
      await this.db.events.bulkPut(seed.events);
      await this.db.meta.put(meta);
    });
    return meta;
  }

  /**
   * Makes sure this shop's stored state exists, as a real server's data exists before anyone signs in. Called when
   * someone signs in, before the sign-in completes. Before this, the demo shop (about 2,500 stock events) was written
   * by the first sync after sign-in: leaving the page in that moment abandoned the write, the next page wrote it all
   * again, and every other demo-backend call on that page waited behind it (stability runs, 24 Dec 2026:
   * `account:100`, `full-suite:66`, `full-suite:91`, `smoke:31`). Under the write lock; reads nothing back.
   */
  async ensureState(): Promise<void> {
    await this.exclusive(async () => {
      if (!(await this.db.meta.get('state'))) await this.createState();
    });
  }

  /**
   * Reads (pull, activity, alerts, reports, …) reload under the same Web Lock as writes, in shared mode. Without it a
   * read that overlapped a write could read the state from before the write, put it in memory after the write had
   * saved, and mark it fresh: the write's activity entry and product changes then stayed hidden from this tab until
   * the next write (stability runs, 14 Dec 2026: `catalogue:9`, `activity:165`). A fresh cache needs no lock.
   */
  private async loadForRead(): Promise<void> {
    const locks = (globalThis.navigator as Navigator | undefined)?.locks;
    if (!locks || (!this.stale && this.meta)) return this.load();
    await locks.request(LOCK, { mode: 'shared' }, () => this.load());
  }

  private async save(): Promise<void> {
    await this.db.meta.put(this.meta!);
    this.bc?.postMessage('changed');
  }

  private touch(key: string) {
    const m = this.meta!;
    m.seq += 1;
    m.entitySeq[key] = m.seq;
  }

  /** Serialise writes across tabs (Web Locks) so two "devices" pushing at once don't clobber state. */
  private async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const locks = (globalThis.navigator as Navigator | undefined)?.locks;
    if (locks) return locks.request(LOCK, async () => { this.stale = true; return fn(); }) as Promise<T>;
    return fn();
  }

  /**
   * FE-07.3 (DEF-011), demo tools: the demo shop with no products, stock or history, as a newly signed-up shop
   * starts. The shop's people and their sign-ins are kept. Lets the catalogue picker be tried from nothing.
   * One transaction under the write lock: deleting and reopening the database first left a moment with no shop
   * state, and a load in that moment seeded the full demo shop again (stability run, 15 Dec 2026, `full-suite:167`).
   */
  async startEmpty(): Promise<void> {
    return this.exclusive(async () => {
      await this.db.transaction('rw', this.db.meta, this.db.events, async () => {
        await this.db.events.clear();
        await this.db.meta.put(emptyShopMeta());
      });
      this.stale = true;
      this.bc?.postMessage('changed');
    });
  }

  async reset(): Promise<void> {
    await this.db.delete();
    await this.db.open();
    this.stale = true;
    this.bc?.postMessage('changed');
  }

  // ---------------- ingestion (BE-10) ----------------

  async pushEvents(req: PushEventsRequest, role: Role, userId: string): Promise<PushEventsResponse> {
    return this.exclusive(async () => {
      await this.load();
      const res: PushEventsResponse = { accepted: [], duplicates: [], rejected: [] };
      const fresh: StockEvent[] = [];
      const products = new Map(this.meta!.products.map((p) => [p.id, p]));
      for (const e of req.events) {
        if (this.eventIds.has(e.id) || fresh.some((f) => f.id === e.id)) { res.duplicates.push(e.id); continue; }
        const problem = this.validate(e, role, userId, products);
        if (problem) { res.rejected.push({ id: e.id, ...problem }); continue; }
        fresh.push(e);
        res.accepted.push(e.id);
      }
      if (fresh.length) {
        await this.db.events.bulkAdd(fresh);
        this.events.push(...fresh);
        fresh.forEach((e) => this.eventIds.add(e.id));
        // BE-11: rebuild from the full log in (occurredAt, id) order — late offline events slot into place.
        this.state = project(this.events);
        for (const e of fresh) {
          this.touch(`s:${e.productId}`);
          const p = products.get(e.productId);
          if (p?.deletedAt) this.addConflict({ kind: 'product_deleted', productId: e.productId, eventId: e.id, message: `${p.name} was deleted, but a ${e.type.replace('_', ' ')} was recorded for it on another phone.` });
        }
        this.reconcileStockConflicts();
        await this.save();
      }
      return res;
    });
  }

  private validate(e: StockEvent, role: Role, userId: string, products: Map<string, ProductWithUnits>): { code: string; message: string } | null {
    // Batch 2: an event must belong to this business and to the signed-in person (readiness report A9).
    if (e.businessId !== this.business.id) return { code: 'wrong_business', message: 'This change belongs to a different shop.' };
    if (e.userId !== userId) return { code: 'user_mismatch', message: 'This change was made by someone else and must be sent when they are signed in.' };
    if (!products.has(e.productId)) return { code: 'unknown_product', message: 'Product does not exist on the server.' };
    if (!e.occurredAt || Number.isNaN(Date.parse(e.occurredAt))) return { code: 'bad_timestamp', message: 'Missing or invalid time.' };
    if (role === 'attendant') {
      if (e.type === 'adjustment') return { code: 'forbidden', message: 'Attendants cannot adjust stock.' };
      // Backend D-012 matrix: attendants have neither stock.in nor count.submit (they sell, record spoilage, and count
      // for an owner or manager to confirm).
      if (e.type === 'stock_in') return { code: 'forbidden', message: 'Attendants cannot record deliveries.' };
      if (e.type === 'count') return { code: 'forbidden', message: 'Attendants cannot confirm stock counts.' };
      if (e.type === 'sale_void') {
        const sale = this.events.find((x) => x.id === e.payload.saleEventId);
        const recent = sale && Date.parse(e.occurredAt) - Date.parse(sale.occurredAt) < 10 * 60_000;
        if (!sale || sale.userId !== userId || !recent) return { code: 'forbidden', message: 'Attendants can only undo their own sale within 10 minutes.' };
      }
    }
    if ('qtyBase' in e.payload && !(e.payload.qtyBase > 0)) return { code: 'bad_quantity', message: 'Quantity must be above 0.' };
    return null;
  }

  private addConflict(c: Omit<Conflict, 'id' | 'detectedAt' | 'status'>) {
    const m = this.meta!;
    if (m.conflicts.some((x) => x.eventId === c.eventId && x.kind === c.kind)) return;
    const conflict: Conflict = { ...c, id: uuid(), detectedAt: new Date().toISOString(), status: 'open' };
    m.conflicts.push(conflict);
    this.touch(`c:${conflict.id}`);
  }

  /** BE-13: negative stock is flagged, never overwritten. Flags clear when a later delivery or count fixes it. */
  private reconcileStockConflicts() {
    const m = this.meta!;
    const issues = this.state!.issues;
    const names = new Map(m.products.map((p) => [p.id, p]));
    for (const i of issues) {
      const p = names.get(i.productId);
      const unit = p ? baseUnit(p.units) : undefined;
      this.addConflict({
        kind: 'negative_stock', productId: i.productId, eventId: i.eventId,
        message: `${p?.name ?? 'Item'} was sold when stock showed none left (short by ${fromBase(i.shortByBase, unit ?? { factor: 1 })} ${unit?.name ?? ''}). Two phones may have sold the last stock, or a delivery was not recorded.`,
      });
    }
    const live = new Set(issues.map((i) => i.eventId));
    for (const c of m.conflicts) {
      if (c.kind === 'negative_stock' && c.status === 'open' && c.eventId && !live.has(c.eventId)) {
        c.status = 'resolved';
        c.resolution = 'adjusted';
        this.touch(`c:${c.id}`);
      }
    }
  }

  // ---------------- mutations ----------------

  /** The live product that already has this name, whatever the letter case. */
  private nameHolder(name: string, exceptId?: string): ProductWithUnits | undefined {
    return this.meta!.products.find((p) => !p.deletedAt && p.id !== exceptId && p.name.toLowerCase() === name.toLowerCase());
  }
  private assertNameFree(name: string, exceptId?: string): void {
    const holder = this.nameHolder(name, exceptId);
    const message = 'A product with this name already exists.';
    if (holder) throw new ApiError(409, 'conflict', message, [{ field: 'name', rule: 'duplicate_name', message, existingProductId: holder.id }]);
  }
  /** What POST /products/bulk answers once applied, worked out from what the shop now has (so a repeat answers the same). */
  bulkResult(products: ProductWithUnits[]): BulkCreateResult {
    const has = new Set(this.meta!.products.map((p) => p.id));
    return {
      created: products.filter((p) => has.has(p.id)).map((p) => p.id),
      rejected: products.filter((p) => !has.has(p.id)).map((p) => ({ id: p.id, code: 'duplicate_name', message: `A product called "${p.name}" already exists.`, existingProductId: this.nameHolder(p.name)?.id })),
    };
  }

  async applyMutation(mutationId: string, mut: Mutation, role: Role, userId?: string, actor?: Actor): Promise<boolean> {
    return this.exclusive(async () => {
      await this.load();
      const m = this.meta!;
      if (m.mutationIds.includes(mutationId)) return false; // idempotent: already applied
      if (mut.kind === 'count.submit_for_review') {
        if (!actor) throw new ApiError(401, 'unauthorized', 'Not signed in.');
        const r = mut.review;
        // The counter is the token's user: a request naming anyone else is refused, never re-attributed.
        if (r.countedByUserId !== actor.id) throw new ApiError(403, 'user_mismatch', 'A count can only be sent for review by the person who made it.');
        if (r.businessId !== this.business.id) throw new ApiError(403, 'wrong_business', 'This count belongs to a different shop.');
        const reviews = (m.countReviews ??= []);
        if (!reviews.some((x) => x.id === r.id)) { // same count twice = the same review
          const products = new Set(m.products.map((p) => p.id));
          if (!r.lines.length) throw new ApiError(400, 'empty_count', 'A count needs at least one counted item.');
          for (const l of r.lines) {
            if (!products.has(l.productId)) throw new ApiError(422, 'unknown_product', 'Product does not exist on the server.');
            if (![l.countedQty, l.countedBase, l.expectedBase].every(isDecimalString)) throw new ApiError(400, 'bad_quantity', 'Quantities must be decimal strings with at most 6 decimal places.');
            if (fromDecimalString(l.countedBase) < 0) throw new ApiError(400, 'bad_quantity', 'A counted quantity cannot be negative.');
            if (Number.isNaN(Date.parse(l.countedAt))) throw new ApiError(400, 'bad_timestamp', 'Missing or invalid counting time.');
          }
          reviews.push({
            id: r.id, businessId: this.business.id, status: 'awaiting_confirmation', countedBy: { id: actor.id, name: actor.name },
            deviceId: r.deviceId, scope: r.scope, label: r.label, startedAt: r.startedAt, submittedAt: r.submittedAt,
            lines: r.lines.map(({ changesSinceCount: _c, ...l }) => l),
          });
          this.logActivity(mutationLogItem(mutationId, mut, { userId: actor.id, businessId: this.business.id }, new Date().toISOString()));
        }
        m.mutationIds.push(mutationId);
        await this.save();
        return true;
      }
      if (mut.kind === 'audit.record') {
        const r = mut.record;
        if (userId && r.byUserId !== userId) throw new ApiError(403, 'forbidden', 'An audit record must come from the person who made it.');
        if (r.businessId !== this.business.id) throw new ApiError(403, 'forbidden', 'This record belongs to a different shop.');
        if (role === 'attendant' && r.ofUserId !== r.byUserId) throw new ApiError(403, 'forbidden', "Attendants can't throw away someone else's changes.");
        m.auditRecords = [...(m.auditRecords ?? []), r];
        this.logActivity(mutationLogItem(mutationId, mut, { userId: r.byUserId, businessId: this.business.id }, new Date().toISOString()));
        m.mutationIds.push(mutationId);
        await this.save();
        return true;
      }
      if (role === 'attendant') throw new ApiError(403, 'forbidden', 'Attendants cannot change products or suppliers.');
      const now = new Date().toISOString();
      switch (mut.kind) {
        case 'units.replace': {
          const p = m.products.find((x) => x.id === mut.productId);
          if (!p) throw new ApiError(404, 'not_found', 'Product not found');
          p.units = mut.units.map((u) => ({ ...u, productId: p.id }));
          p.updatedAt = now;
          this.touch(`p:${p.id}`);
          break;
        }
        case 'product.update': {
          const p = m.products.find((x) => x.id === mut.productId);
          if (!p) throw new ApiError(404, 'not_found', 'Product not found');
          if (mut.patch.name !== undefined && mut.patch.name.toLowerCase() !== p.name.toLowerCase()) this.assertNameFree(mut.patch.name, p.id);
          Object.assign(p, mut.patch, { updatedAt: now });
          this.touch(`p:${p.id}`);
          break;
        }
        case 'product.create': {
          if (m.products.some((x) => x.id === mut.productId)) break; // same id twice = same product
          this.assertNameFree(mut.product.name);
          const p: ProductWithUnits = { ...mut.product, id: mut.productId, updatedAt: now, units: mut.product.units.map((u) => ({ ...u, productId: mut.productId })) };
          m.products.push(p);
          this.touch(`p:${p.id}`);
          break;
        }
        case 'products.createMany': {
          // FE-07.2 (POST /products/bulk): invalid input refuses it all; a taken name leaves out that product only.
          if (mut.products.length < 1 || mut.products.length > PRODUCTS_BULK_MAX) throw new ApiError(400, 'bad_request', `Send 1 to ${PRODUCTS_BULK_MAX} products at a time.`);
          for (const np of mut.products) {
            if (!np.name?.trim() || np.units.filter((u) => u.isBase).length !== 1) throw new ApiError(422, 'invalid_product', `${np.name || 'A product'} needs a name and exactly one base unit.`);
          }
          for (const np of mut.products) {
            if (m.products.some((x) => x.id === np.id) || this.nameHolder(np.name)) continue;
            m.products.push({ ...np, updatedAt: now, units: np.units.map((u) => ({ ...u, productId: np.id })) });
            this.touch(`p:${np.id}`);
          }
          break;
        }
        case 'product.delete': {
          const p = m.products.find((x) => x.id === mut.productId);
          if (!p) throw new ApiError(404, 'not_found', 'Product not found');
          p.deletedAt = p.deletedAt ?? now;
          p.updatedAt = now;
          this.touch(`p:${p.id}`);
          break;
        }
        case 'supplier.upsert': {
          const i = m.suppliers.findIndex((s) => s.id === mut.supplier.id);
          const s = { ...mut.supplier, updatedAt: now };
          if (i >= 0) m.suppliers[i] = s; else m.suppliers.push(s);
          this.touch(`sup:${s.id}`);
          break;
        }
        case 'po.upsert': {
          const i = m.purchaseOrders.findIndex((s) => s.id === mut.purchaseOrder.id);
          const po = { ...mut.purchaseOrder, updatedAt: now };
          if (i >= 0) m.purchaseOrders[i] = po; else m.purchaseOrders.push(po);
          this.touch(`po:${po.id}`);
          break;
        }
      }
      if (userId) this.logActivity(mutationLogItem(mutationId, mut, { userId, businessId: this.business.id }, now));
      m.mutationIds.push(mutationId);
      await this.save();
      return true;
    });
  }

  // ---------------- pull (BE-12) ----------------

  async pull(cursor: string | null, role: Role): Promise<PullResponse> {
    await this.loadForRead();
    const m = this.meta!;
    const since = cursor ? Number(cursor) : 0;
    const full = !since || Number.isNaN(since);
    const changed = (key: string) => full || (m.entitySeq[key] ?? 0) > since;
    const levels = stockLevels(this.state!);
    const allProductIds = new Set(m.products.map((p) => p.id));
    const stock: StockLevel[] = [];
    for (const id of allProductIds) {
      if (!changed(`s:${id}`) && !changed(`p:${id}`)) continue;
      stock.push(levels.find((l) => l.productId === id) ?? { productId: id, qtyOnHandBase: 0, looseQtyBase: 0 });
    }
    const stockIds = new Set(stock.map((s) => s.productId));
    const batches: Batch[] = allBatches(this.state!).filter((b) => stockIds.has(b.productId));
    const res: PullResponse = {
      cursor: String(m.seq),
      serverTime: new Date().toISOString(),
      full,
      products: m.products.filter((p) => changed(`p:${p.id}`)),
      stock,
      batches,
      conflicts: m.conflicts.filter((c) => changed(`c:${c.id}`)),
      suppliers: m.suppliers.filter((s) => changed(`sup:${s.id}`)),
      purchaseOrders: m.purchaseOrders.filter((p) => changed(`po:${p.id}`)),
      users: DEMO_USERS.map(({ id, name, role }) => ({ id, name, role })),
    };
    return role === 'attendant' ? stripPull(res) : res;
  }

  /**
   * BE-13 conflict resolution. Owner/manager only (FE-10.1 / DEF-004): resolving can cancel another
   * person's sale ('void') or overwrite stock ('adjust'), which attendants may not do. Enforced HERE,
   * in the (mock) server, not just by hiding buttons. Backend requirement: readiness report §6.
   */
  async resolveConflict(id: string, r: ConflictResolution, userId: string, role: Role): Promise<Conflict> {
    if (role === 'attendant') throw new ApiError(403, 'forbidden', 'Only the owner or a manager can sort out stock problems.');
    return this.exclusive(async () => {
      await this.load();
      const c = this.meta!.conflicts.find((x) => x.id === id);
      if (!c) throw new ApiError(404, 'not_found', 'Conflict not found');
      const base = { id: uuid(), businessId: this.business.id, productId: c.productId, deviceId: 'server', userId, occurredAt: new Date().toISOString() };
      let extra: StockEvent | null = null;
      if (r.action === 'adjust') {
        const p = this.meta!.products.find((x) => x.id === c.productId)!;
        const bu = baseUnit(p.units)!;
        extra = { ...base, type: 'count', payload: { countSessionId: `conflict:${c.id}`, expectedBase: 0, countedBase: r.qtyBase, unitId: bu.id, countedQty: r.qtyBase } };
      } else if (r.action === 'void' && c.eventId) {
        extra = { ...base, type: 'sale_void', payload: { saleEventId: c.eventId } };
      }
      if (extra) {
        await this.db.events.add(extra);
        this.events.push(extra);
        this.eventIds.add(extra.id);
        this.state = project(this.events);
        this.touch(`s:${c.productId}`);
      }
      c.status = 'resolved';
      c.resolution = r.action === 'accept' ? 'accepted' : r.action === 'adjust' ? 'adjusted' : 'voided';
      this.touch(`c:${c.id}`);
      const what = { negative_stock: 'a sale with no stock left', product_deleted: 'a change to a deleted product', out_of_order: 'a change dated before a count', clock_suspect: 'a change with an odd date', unit_mismatch: 'a change with the wrong unit size', expired_stock: 'a sale of expired stock' }[c.kind] ?? 'a stock problem';
      this.logActivity({
        id: `resolve:${c.id}`, businessId: this.business.id, at: new Date().toISOString(), kind: 'conflict.resolve', userId, productId: c.productId,
        summary: `Sorted out ${what}: ${c.resolution}`,
      });
      await this.save();
      return c;
    });
  }

  // ---------------- expired stock ----------------

  async batches(productId: string, role: Role): Promise<Batch[]> {
    await this.loadForRead();
    if (!this.meta!.products.some((p) => p.id === productId)) throw new ApiError(404, 'not_found', 'Product not found');
    const mine = allBatches(this.state!).filter((b) => b.productId === productId);
    return role === 'attendant' ? mine.map(({ costPerBaseMinor: _c, ...b }) => b) : mine;
  }

  /** The demo's stock rules do not hold back expired stock, so here an approval is only checked and recorded. */
  async approveExpired(productId: string, batchId: string, note: string | undefined, userId: string, role: Role): Promise<ExpiredStockApproval> {
    if (role === 'attendant') throw new ApiError(403, 'forbidden', 'Only the owner or a manager can allow expired stock to be sold.');
    return this.exclusive(async () => {
      await this.load();
      const list = (this.meta!.expiredApprovals ??= []);
      const before = list.find((a) => a.batchId === batchId && a.productId === productId);
      if (before) return before;
      const b = allBatches(this.state!).find((x) => x.id === batchId && x.productId === productId);
      if (!b) throw new ApiError(404, 'not_found', 'None of this delivery is left.');
      if (!b.expiryDate || b.expiryDate >= localDate()) throw new ApiError(409, 'conflict', 'This delivery has not expired.');
      const a: ExpiredStockApproval = { id: uuid(), productId, batchId, expiryDate: b.expiryDate, qtyRemainingBase: String(b.qtyRemainingBase), note, approvedByUserId: userId, approvedAt: new Date().toISOString() };
      list.push(a);
      await this.save();
      return a;
    });
  }

  // ---------------- alerts / reports ----------------

  /** BE-18 alerts for THIS shop only (one server per shop). Same rules as the phone (computeAlerts). */
  async alerts(): Promise<Alert[]> {
    await this.loadForRead();
    const levels = new Map(stockLevels(this.state!).map((l) => [l.productId, l]));
    return computeAlerts(this.meta!.products, levels, allBatches(this.state!), localDate());
  }

  async report(q: ReportQuery, role: Role): Promise<ReportSummary> {
    if (role === 'attendant') throw new ApiError(403, 'forbidden', 'Reports are for owners and managers.');
    await this.loadForRead();
    return buildReport({ from: q.from, to: q.to, currency: this.business.currency, events: this.events, products: this.meta!.products, state: this.state! });
  }

  async csv(kind: CsvExportKind, q: ReportQuery, role: Role): Promise<string> {
    if (role === 'attendant') throw new ApiError(403, 'forbidden', 'Exports are for owners and managers.');
    await this.loadForRead();
    const products = new Map(this.meta!.products.map((p) => [p.id, p]));
    const money = (m?: number) => (m == null ? '' : (m / 100).toFixed(2));
    if (kind === 'stock') {
      const rows: unknown[][] = [['Product', 'Category', 'In stock', 'Unit', 'Reorder level', 'Stock value', 'Nearest expiry']];
      for (const l of stockLevels(this.state!)) {
        const p = products.get(l.productId);
        if (!p || p.deletedAt) continue;
        rows.push([p.name, p.category, l.qtyOnHandBase, baseUnit(p.units)?.name, p.reorderLevelBase, money(l.valueMinor), l.nearestExpiry ?? '']);
      }
      return toCsv(rows);
    }
    if (kind === 'sales') {
      const rows: unknown[][] = [['Date', 'Time', 'Product', 'Quantity', 'Unit', 'Price', 'Total', 'Voided']];
      for (const e of this.events) {
        if (e.type !== 'sale') continue;
        const d = new Date(e.occurredAt);
        const ld = localDate(d);
        if (ld < q.from || ld > q.to) continue;
        const p = products.get(e.productId);
        rows.push([ld, d.toTimeString().slice(0, 5), p?.name, e.payload.qty, p?.units.find((u) => u.id === e.payload.unitId)?.name, money(e.payload.unitPriceMinor), money(e.payload.totalMinor), this.state!.voidedSales.has(e.id) ? 'yes' : '']);
      }
      return toCsv(rows);
    }
    const r = await this.report(q, role);
    const rows: unknown[][] = [
      ['Weekly summary', `${r.from} to ${r.to}`], [],
      ['Sales', money(r.salesMinor)], ['Number of sales', r.salesCount], ['Cost of what you sold', money(r.costOfSalesMinor)],
      ['Profit on goods sold', money(r.grossProfitMinor)], ['Profit %', r.marginPct], ['Waste (at cost)', money(r.wasteValueMinor)], ['Stock value (at cost)', money(r.stockValueMinor)], [],
      ['Top sellers', 'Quantity', 'Unit', 'Sales'], ...r.topSellers.map((t) => [t.name, t.qtyBase, t.baseUnitName, money(t.salesMinor)]), [],
      ['Waste by reason', 'Times', 'Value'], ...r.wasteByReason.map((w) => [w.reason, w.count, money(w.valueMinor)]), [],
      ['To reorder', 'In stock', 'Reorder level', 'Unit'], ...r.reorder.map((x) => [x.name, x.onHandBase, x.reorderLevelBase, x.baseUnitName]),
    ];
    return toCsv(rows);
  }

  // ---------------- stock count review (DEF-028) ----------------

  /** A review as the API returns it: awaiting ones carry the server-computed staleness and changes since counting. */
  private present(r: CountReview, now = Date.now()): CountReview {
    const out: CountReview = { ...r, staleThresholdHours: COUNT_REVIEW_STALE_AFTER_HOURS };
    if (r.status !== 'awaiting_confirmation') return out;
    const reasons: CountStaleReason[] = [];
    const earliest = Math.min(...r.lines.map((l) => Date.parse(l.countedAt)));
    if (now - earliest > COUNT_REVIEW_STALE_AFTER_HOURS * 3_600_000) reasons.push('age_threshold_exceeded');
    let moved = false;
    out.lines = r.lines.map((l): CountReviewLine => {
      const t = Date.parse(l.countedAt);
      const after = this.events.filter((e) => e.productId === l.productId && Date.parse(e.occurredAt) > t);
      if (after.length) moved = true;
      let sales = 0;
      let other = 0;
      let last = '';
      for (const e of after) {
        if (e.type === 'sale') sales += e.payload.qtyBase;
        else if (e.type === 'sale_void') { const v = this.events.find((x) => x.id === e.payload.saleEventId); if (v?.type === 'sale') sales -= v.payload.qtyBase; }
        else if (e.type === 'adjustment') other += Math.abs(e.payload.qtyBaseDelta);
        else if (e.type === 'count') other += 0; // a later count: a movement, no quantity of its own
        else other += e.payload.qtyBase;
        if (e.occurredAt > last) last = e.occurredAt;
      }
      return { ...l, changesSinceCount: { salesBase: toDecimalString(sales), otherMovementsBase: toDecimalString(other), movementCount: after.length, ...(last ? { lastMovementAt: last } : {}) } };
    });
    if (moved) reasons.push('stock_movement_detected');
    out.stale = reasons.length > 0;
    out.staleReasons = reasons;
    return out;
  }

  /** Owner/manager: the shop's reviews. Attendant: their own only. (One server per shop: another shop sees none.) */
  async listCountReviews(actor: Actor, status?: CountReviewStatus): Promise<CountReview[]> {
    await this.loadForRead();
    return (this.meta!.countReviews ?? [])
      .filter((r) => r.businessId === this.business.id && (actor.role !== 'attendant' || r.countedBy.id === actor.id) && (!status || r.status === status))
      .map((r) => this.present(r));
  }

  /** 404 for another shop's review, and for an attendant asking for someone else's (no existence leak). */
  async getCountReview(id: string, actor: Actor): Promise<CountReview> {
    await this.loadForRead();
    return this.present(this.findReview(id, actor));
  }

  private findReview(id: string, actor: Actor): CountReview {
    const r = (this.meta!.countReviews ?? []).find((x) => x.id === id && x.businessId === this.business.id);
    if (!r || (actor.role === 'attendant' && r.countedBy.id !== actor.id)) throw new ApiError(404, 'not_found', 'Count not found.');
    return r;
  }

  /**
   * Needs count.submit (owner/manager). Writes one count event per line (author = confirmer, countedByUserId =
   * counter, occurredAt = when the line was counted) with deterministic ids, once. Confirmed again: unchanged.
   * Returned: 409. Stale without acknowledgement: 409 stale_count_unacknowledged.
   */
  async confirmCountReview(id: string, actor: Actor, req: CountConfirmRequest): Promise<CountReview> {
    if (actor.role === 'attendant') throw new ApiError(403, 'forbidden', 'Only the owner or a manager can confirm a count.');
    return this.exclusive(async () => {
      await this.load();
      const r = this.findReview(id, actor);
      if (r.status === 'confirmed') return this.present(r);
      if (r.status === 'returned') throw new ApiError(409, 'count_returned', 'This count was sent back and cannot be confirmed.');
      const shown = this.present(r);
      if (shown.stale && req.acknowledgeChangesSinceCount !== true) {
        throw new ApiError(409, 'stale_count_unacknowledged', 'Stock changed since this count was made, or it is old. Check the changes and confirm again.');
      }
      const products = new Map(this.meta!.products.map((p) => [p.id, p]));
      const fresh: CountEvent[] = r.lines.map((l): CountEvent => ({
        id: `count-${r.id}-${l.productId}`, type: 'count', businessId: this.business.id, productId: l.productId, deviceId: 'server', userId: actor.id, occurredAt: l.countedAt,
        payload: { countSessionId: r.id, countedByUserId: r.countedBy.id, expectedBase: fromDecimalString(l.expectedBase), countedBase: fromDecimalString(l.countedBase), unitId: l.unitId, countedQty: fromDecimalString(l.countedQty) },
      })).filter((e) => !this.eventIds.has(e.id) && products.has(e.productId));
      if (fresh.length) {
        await this.db.events.bulkAdd(fresh);
        this.events.push(...fresh);
        fresh.forEach((e) => { this.eventIds.add(e.id); this.touch(`s:${e.productId}`); });
        this.state = project(this.events);
        this.reconcileStockConflicts();
      }
      r.status = 'confirmed';
      r.confirmedBy = { id: actor.id, name: actor.name };
      r.confirmedAt = new Date().toISOString();
      r.eventIds = r.lines.map((l) => `count-${r.id}-${l.productId}`);
      await this.save();
      return this.present(r);
    });
  }

  /** Needs count.submit. Sends a count back with a reason; nothing is written to stock. */
  async returnCountReview(id: string, actor: Actor, req: CountReturnRequest): Promise<CountReview> {
    if (actor.role === 'attendant') throw new ApiError(403, 'forbidden', 'Only the owner or a manager can send a count back.');
    const reason = req.reason?.trim();
    if (!reason) throw new ApiError(400, 'reason_required', 'Say why the count is being sent back.');
    return this.exclusive(async () => {
      await this.load();
      const r = this.findReview(id, actor);
      if (r.status === 'returned') return this.present(r);
      if (r.status === 'confirmed') throw new ApiError(409, 'count_confirmed', 'This count was already confirmed.');
      r.status = 'returned';
      r.returnedBy = { id: actor.id, name: actor.name };
      r.returnedAt = new Date().toISOString();
      r.returnReason = reason;
      this.logActivity({
        id: `return:${r.id}`, businessId: this.business.id, at: r.returnedAt, kind: 'count.return', userId: actor.id,
        ...(r.lines.length === 1 ? { productId: r.lines[0].productId } : {}),
        summary: `Sent back a count for review (counted by ${r.countedBy.name})`,
      });
      await this.save();
      return this.present(r);
    });
  }

  // ---------------- activity log (FE-18, DEF-007) ----------------

  private logActivity(item: ActivityLogItem): void {
    const m = this.meta!;
    if ((m.activityLog ??= []).some((x) => x.id === item.id)) return; // the same change is recorded once
    m.activityLog.push(item);
  }

  /**
   * GET /activity for this shop only (one server per shop; every source is also checked against this shop's id).
   * Shop-wide: the caller's identity never filters or relabels entries; it only decides, through `canViewCost`
   * (the caller's effective cost.view permission), whether financial fields are sent. `names` covers former staff.
   */
  async activity(q: ActivityQuery, canViewCost: boolean, names: Map<string, string>): Promise<ActivityPage> {
    await this.loadForRead();
    const m = this.meta!;
    const ctx = { products: new Map(m.products.map((p) => [p.id, p])), names, state: this.state! };
    const all = [
      ...this.events.filter((e) => e.businessId === this.business.id).map((e) => eventEntry(e, ctx)),
      ...(m.activityLog ?? []).filter((x) => x.businessId === this.business.id).map((x) => logEntry(x, ctx)),
    ];
    try {
      return activityPage(all, q, canViewCost);
    } catch (e) {
      if (e instanceof ActivityQueryError) throw new ApiError(400, 'bad_request', e.message);
      throw e;
    }
  }

  /** Tests / activity (Batch 4): device audit records received. */
  async auditRecords(): Promise<DeviceAuditRecord[]> {
    await this.loadForRead();
    return this.meta!.auditRecords ?? [];
  }

  async costHistory(productId?: string, supplierId?: string): Promise<CostHistoryPoint[]> {
    await this.loadForRead();
    return this.events
      .filter((e): e is Extract<StockEvent, { type: 'stock_in' }> => e.type === 'stock_in')
      .filter((e) => (!productId || e.productId === productId) && (!supplierId || e.payload.supplierId === supplierId) && e.payload.totalCostMinor != null)
      .map((e) => ({ productId: e.productId, supplierId: e.payload.supplierId, date: e.occurredAt, costPerBaseMinor: Math.round(e.payload.totalCostMinor! / e.payload.qtyBase) }))
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  }
}

function stripPull(r: PullResponse): PullResponse {
  return {
    ...r,
    stock: r.stock.map(({ valueMinor: _v, lastCostPerBaseMinor: _c, ...rest }) => rest),
    batches: r.batches.map(({ costPerBaseMinor: _c, ...rest }) => rest),
    purchaseOrders: r.purchaseOrders.map((po) => ({ ...po, lines: po.lines.map(({ expectedCostPerUnitMinor: _e, ...l }) => l) })),
  };
}

// ---------------- ApiClient adapter ----------------

let shared: MockServer | null = null;
export function mockServer(): MockServer {
  if (!shared) shared = new MockServer();
  return shared;
}

const servers = new Map<string, MockServer>();
/** One mock server per business: the demo shop uses the seeded server; a new shop gets an empty one. */
export function mockServerFor(business: Business): MockServer {
  if (business.id === DEMO_BUSINESS.id) return mockServer();
  let srv = servers.get(business.id);
  if (!srv) { srv = new MockServer(`afroinv-mock-server-${business.id}`, { seed: false, business }); servers.set(business.id, srv); }
  return srv;
}

export class MockApiClient implements ApiClient {
  /**
   * @param fixedServer tests pass one server for the demo business; otherwise each business has its own.
   * Who is calling, and with what ROLE, is decided from the mock auth registry (like a server reading the
   * token), never from the role the phone claims. ctx.getRole is ignored.
   */
  constructor(private ctx: ClientContext, private fixedServer?: MockServer, private auth: MockAuth = mockAuth()) {}

  /** Simulated network: honours navigator.onLine + the dev panel's offline/latency/flaky switches. */
  private async net<T>(fn: () => Promise<T>): Promise<T> {
    const sim = getNetworkSim();
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!online || sim.offline) throw new NetworkError('Offline');
    if (sim.latencyMs) await new Promise((r) => setTimeout(r, sim.latencyMs));
    if (sim.failRate && Math.random() < sim.failRate) throw new NetworkError('Simulated network failure');
    return fn();
  }

  /** The caller as the server sees them. Unknown or removed people: the session ends (like a refused renewal). */
  private async who(): Promise<{ u: MockUser; server: MockServer }> {
    const id = this.ctx.getSession()?.user.id;
    const u = id ? await this.auth.user(id) : undefined;
    if (!u || u.status !== 'active') {
      if (id) markSessionExpired();
      throw new SessionExpiredError(u ? 'Your account was deactivated. Ask the shop owner or manager.' : undefined);
    }
    const business = (await this.auth.business(u.businessId)) ?? DEMO_BUSINESS;
    return { u, server: this.serverFor(business) };
  }

  private serverFor(business: Business): MockServer {
    return this.fixedServer && business.id === this.fixedServer.business.id ? this.fixedServer : mockServerFor(business);
  }

  /** Signing in completes once the shop's data exists on the (demo) server (MockServer.ensureState). */
  private async withShopReady(session: Session): Promise<Session> {
    await this.serverFor(session.business).ensureState();
    return session;
  }

  // Same shapes as the real API (contract.ts "ACCOUNTS AND STAFF").
  login(identifier: string, password: string) { return this.net(async () => this.withShopReady(await this.auth.login(identifier, password))); }
  register(input: RegisterInput) { return this.net(async () => this.withShopReady(await this.auth.register(input))); }
  /** The demo backend has no Google account to check a token against. */
  googleSignIn(_idToken: string): Promise<Session> { return this.net(async () => { throw new ApiError(503, 'service_unavailable', 'Google sign-in is not available in the demo.'); }); }
  googleRegister(_input: GoogleRegisterInput): Promise<Session> { return this.googleSignIn(''); }
  acceptInvite(input: AcceptInviteInput) { return this.net(async () => this.withShopReady(await this.auth.acceptInvite(input))); }
  resetPassword(code: string, newPassword: string) { return this.net(() => this.auth.resetPassword(code, newPassword)); }
  /** The mock keeps no server-side refresh state; logging out only needs the (simulated) network. */
  logout() {
    return this.net(async () => {
      const id = this.ctx.getSession()?.user.id;
      const u = id ? await this.auth.user(id) : undefined;
      if (u) await this.auth.recordAudit(u.businessId, 'auth.signed_out', 'success', u.id, u.id, {});
    });
  }
  listAudit(q?: AuditQuery) { return this.net(async () => { const { u } = await this.who(); return this.auth.listAudit(u, q); }); }
  listStaff() { return this.net(async () => { const { u } = await this.who(); return this.auth.listStaff(u); }); }
  createStaff(input: CreateStaffInput) { return this.net(async () => { const { u } = await this.who(); return this.auth.createStaff(u, input); }); }
  changePassword(currentPassword: string, newPassword: string) { return this.net(async () => { const { u } = await this.who(); return this.auth.changePassword(u, currentPassword, newPassword); }); }
  listInvites() { return this.net(async () => { const { u } = await this.who(); return this.auth.listInvites(u); }); }
  createInvite(role: 'manager' | 'attendant', inviteeName?: string) { return this.net(async () => { const { u } = await this.who(); return this.auth.createInvite(u, role, inviteeName); }); }
  revokeInvite(id: string) { return this.net(async () => { const { u } = await this.who(); return this.auth.revokeInvite(u, id); }); }
  updateStaff(id: string, patch: StaffUpdate) { return this.net(async () => { const { u } = await this.who(); return this.auth.updateStaff(u, id, patch); }); }
  issueResetCode(id: string) { return this.net(async () => { const { u } = await this.who(); return this.auth.issueResetCode(u, id); }); }

  /** The mock server never expires sessions on its own; renewal checks the person still exists. */
  async refresh(): Promise<void> { await this.net(async () => { await this.who(); }); }
  pushEvents(req: PushEventsRequest) { return this.net(async () => { const { u, server } = await this.who(); return server.pushEvents(req, u.role, u.id); }); }
  applyMutation(id: string, m: Mutation) {
    return this.net(async () => {
      const { u, server } = await this.who();
      if (getNetworkSim().refuseWrites && m.kind !== 'audit.record') throw new ApiError(422, 'demo_refused', 'Refused by the demo server (test switch).');
      const applied = await server.applyMutation(id, m, u.role, u.id, actorOf(u));
      // A resent change (same id) was already applied and recorded: record it once, like the real server.
      const note = applied ? auditNoteFor(m) : null;
      if (note) await this.auth.recordAudit(u.businessId, note.action, 'success', u.id, null, note.details);
      return m.kind === 'products.createMany' ? server.bulkResult(m.products) : undefined;
    });
  }
  pull(cursor: string | null) {
    return this.net(async () => {
      const { u, server } = await this.who();
      const res = await server.pull(cursor, u.role);
      // Names of this shop's people come from the registry. Demo only: optional server clock offset.
      const off = getNetworkSim().serverClockOffsetMs;
      return { ...res, users: await this.auth.members(u.businessId), serverTime: off ? new Date(Date.parse(res.serverTime) + off).toISOString() : res.serverTime };
    });
  }
  resolveConflict(id: string, r: ConflictResolution) { return this.net(async () => { const { u, server } = await this.who(); return server.resolveConflict(id, r, u.id, u.role); }); }
  listBatches(productId: string) { return this.net(async () => { const { u, server } = await this.who(); return server.batches(productId, u.role); }); }
  approveExpiredBatch(productId: string, batchId: string, note?: string) { return this.net(async () => { const { u, server } = await this.who(); return server.approveExpired(productId, batchId, note, u.id, u.role); }); }
  listCatalogueTemplates() { return this.net(async () => catalogueTemplates()); }
  listAlerts() { return this.net(async () => { const { server } = await this.who(); return server.alerts(); }); }
  subscribePush(req: PushSubscriptionRequest) { return this.net(async () => { const { u } = await this.who(); return this.auth.subscribePush(u, req); }); }
  unsubscribePush(req: PushUnsubscribeRequest) { return this.net(async () => { const { u } = await this.who(); return this.auth.unsubscribePush(u, req.endpoint); }); }
  // DEF-028 stock count review. Who is asking comes from the registry (the token), never from the request.
  listCountReviews(q: { status?: CountReviewStatus } = {}): Promise<CountReview[]> { return this.net(async () => { const { u, server } = await this.who(); return server.listCountReviews(actorOf(u), q.status); }); }
  getCountReview(id: string): Promise<CountReview> { return this.net(async () => { const { u, server } = await this.who(); return server.getCountReview(id, actorOf(u)); }); }
  confirmCountReview(id: string, req: CountConfirmRequest): Promise<CountReview> { return this.net(async () => { const { u, server } = await this.who(); return server.confirmCountReview(id, actorOf(u), req); }); }
  returnCountReview(id: string, req: CountReturnRequest): Promise<CountReview> { return this.net(async () => { const { u, server } = await this.who(); return server.returnCountReview(id, actorOf(u), req); }); }
  /** FE-18: the caller's shop only; financial fields only with the caller's effective cost.view permission. */
  getActivity(q: ActivityQuery = {}): Promise<ActivityPage> {
    return this.net(async () => {
      const { u, server } = await this.who();
      const names = new Map((await this.auth.everyone(u.businessId)).map((p) => [p.id, p.name]));
      return server.activity(q, permissionsOf(u.role).includes('cost.view'), names);
    });
  }
  getReportSummary(q: ReportQuery) { return this.net(async () => { const { u, server } = await this.who(); return server.report(q, u.role); }); }
  exportCsv(kind: CsvExportKind, q: ReportQuery) {
    return this.net(async () => { const { u, server } = await this.who(); return new Blob([await server.csv(kind, q, u.role)], { type: 'text/csv;charset=utf-8' }); });
  }
  getCostHistory(productId?: string, supplierId?: string) {
    return this.net(async () => { const { u, server } = await this.who(); return u.role === 'attendant' ? [] : server.costHistory(productId, supplierId); });
  }
}

const actorOf = (u: MockUser): Actor => ({ id: u.id, name: u.name, role: u.role });

export function demoSession(role: Role): Session {
  const user = DEMO_USERS.find((u) => u.role === role) ?? DEMO_USERS[0];
  return {
    accessToken: `mock.${user.id}.${role}`,
    refreshToken: `mock-refresh.${user.id}`,
    expiresAt: Date.now() + 3600_000,
    user,
    business: DEMO_BUSINESS,
  };
}

/** The state of a shop with nothing in it yet (a new sign-up, or "Start from an empty shop" in the demo tools). */
function emptyShopMeta(): ServerMeta {
  return { key: 'state', seq: 1, entitySeq: {}, products: [], conflicts: [], suppliers: [], purchaseOrders: [], mutationIds: [], seededFor: localDate(), auditRecords: [] };
}

/** What a catalogue or supplier change records in the audit log (D-074): ids and field names only. */
function auditNoteFor(m: Mutation): { action: string; details: Record<string, string | number> } | null {
  switch (m.kind) {
    case 'product.create': return { action: 'product.created', details: { productId: m.productId } };
    case 'product.update': return { action: 'product.updated', details: { productId: m.productId, fields: Object.keys(m.patch).sort().join(',') } };
    case 'product.delete': return { action: 'product.deleted', details: { productId: m.productId } };
    case 'units.replace': return { action: 'product.units_replaced', details: { productId: m.productId, unitCount: m.units.length } };
    case 'supplier.upsert': return { action: 'supplier.saved', details: { supplierId: m.supplier.id } };
    case 'po.upsert': return { action: 'purchase_order.saved', details: { purchaseOrderId: m.purchaseOrder.id, status: m.purchaseOrder.status } };
    default: return null;
  }
}
