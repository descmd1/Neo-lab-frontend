import Dexie, { type Table } from 'dexie';
import type { ApiClient, ClientContext } from '../client';
import {
  ApiError, NetworkError,
  type Alert, type Batch, type Conflict, type ConflictResolution, type CostHistoryPoint, type CsvExportKind,
  type Mutation, type ProductWithUnits, type PullResponse, type PurchaseOrder, type PushEventsRequest,
  type PushEventsResponse, type ReportQuery, type ReportSummary, type Role, type Session, type StockEvent,
  type StockLevel, type Supplier,
} from '../contract';
import { allBatches, project, type ProjectionState, stockLevels } from '../../domain/projection';
import { buildReport, toCsv } from '../../domain/reports';
import { daysBetween, localDate } from '../../domain/dates';
import { baseUnit, fromBase } from '../../domain/units';
import { uuid } from '../../domain/ids';
import { buildSeed, catalogueTemplates, DEMO_BUSINESS, DEMO_USERS } from './seed';
import { getNetworkSim } from './network';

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
}

class MockDb extends Dexie {
  meta!: Table<ServerMeta, string>;
  events!: Table<StockEvent, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ meta: 'key', events: 'id, occurredAt, productId, type' });
  }
}

const CHANNEL = 'afroinv-mock-server';

export class MockServer {
  private db: MockDb;
  private meta: ServerMeta | null = null;
  private events: StockEvent[] = [];
  private eventIds = new Set<string>();
  private state: ProjectionState | null = null;
  private stale = true;
  private bc: BroadcastChannel | null = null;

  constructor(dbName = 'afroinv-mock-server') {
    this.db = new MockDb(dbName);
    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel(CHANNEL);
      this.bc.onmessage = () => { this.stale = true; };
    }
  }

  private async load(): Promise<void> {
    if (!this.stale && this.meta) return;
    let meta = await this.db.meta.get('state');
    if (!meta) {
      const seed = buildSeed();
      meta = {
        key: 'state', seq: 1, entitySeq: {}, products: seed.products, conflicts: [], suppliers: seed.suppliers,
        purchaseOrders: seed.purchaseOrders, mutationIds: [], seededFor: localDate(),
      };
      await this.db.transaction('rw', this.db.meta, this.db.events, async () => {
        await this.db.events.bulkPut(seed.events);
        await this.db.meta.put(meta!);
      });
    }
    this.meta = meta;
    this.events = await this.db.events.toArray();
    this.eventIds = new Set(this.events.map((e) => e.id));
    this.state = project(this.events);
    this.stale = false;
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
    if (locks) return locks.request('afroinv-mock-server', async () => { this.stale = true; return fn(); }) as Promise<T>;
    return fn();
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
    if (!products.has(e.productId)) return { code: 'unknown_product', message: 'Product does not exist on the server.' };
    if (!e.occurredAt || Number.isNaN(Date.parse(e.occurredAt))) return { code: 'bad_timestamp', message: 'Missing or invalid time.' };
    if (role === 'attendant') {
      if (e.type === 'adjustment') return { code: 'forbidden', message: 'Attendants cannot adjust stock.' };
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

  async applyMutation(mutationId: string, mut: Mutation, role: Role): Promise<void> {
    return this.exclusive(async () => {
      await this.load();
      const m = this.meta!;
      if (m.mutationIds.includes(mutationId)) return; // idempotent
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
          Object.assign(p, mut.patch, { updatedAt: now });
          this.touch(`p:${p.id}`);
          break;
        }
        case 'product.create': {
          if (m.products.some((x) => x.id === mut.productId)) break; // same id twice = same product
          const p: ProductWithUnits = { ...mut.product, id: mut.productId, updatedAt: now, units: mut.product.units.map((u) => ({ ...u, productId: mut.productId })) };
          m.products.push(p);
          this.touch(`p:${p.id}`);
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
      m.mutationIds.push(mutationId);
      await this.save();
    });
  }

  // ---------------- pull (BE-12) ----------------

  async pull(cursor: string | null, role: Role): Promise<PullResponse> {
    await this.load();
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
      const base = { id: uuid(), businessId: DEMO_BUSINESS.id, productId: c.productId, deviceId: 'server', userId, occurredAt: new Date().toISOString() };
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
      await this.save();
      return c;
    });
  }

  // ---------------- alerts / reports ----------------

  async alerts(): Promise<Alert[]> {
    await this.load();
    const today = localDate();
    const out: Alert[] = [];
    const levels = new Map(stockLevels(this.state!).map((l) => [l.productId, l]));
    for (const p of this.meta!.products.filter((x) => !x.deletedAt)) {
      const l = levels.get(p.id);
      const bu = baseUnit(p.units);
      if (p.reorderLevelBase > 0 && (l?.qtyOnHandBase ?? 0) <= p.reorderLevelBase) {
        out.push({ id: `low:${p.id}:${today}`, kind: 'low_stock', productId: p.id, message: `${p.name} is low: ${l?.qtyOnHandBase ?? 0} ${bu?.name ?? ''} left`, createdAt: new Date().toISOString() });
      }
    }
    for (const b of allBatches(this.state!)) {
      if (!b.expiryDate || b.qtyRemainingBase <= 0) continue;
      const d = daysBetween(today, b.expiryDate);
      if (d <= 3) {
        const p = this.meta!.products.find((x) => x.id === b.productId);
        out.push({ id: `exp:${b.id}:${today}`, kind: 'near_expiry', productId: b.productId, batchId: b.id, message: `${p?.name}: ${b.qtyRemainingBase} ${baseUnit(p?.units ?? [])?.name ?? ''} ${d < 0 ? 'expired' : `expire${d === 0 ? 's today' : ` in ${d} d`}`}`, createdAt: new Date().toISOString() });
      }
    }
    return out;
  }

  async report(q: ReportQuery, role: Role): Promise<ReportSummary> {
    if (role === 'attendant') throw new ApiError(403, 'forbidden', 'Reports are for owners and managers.');
    await this.load();
    return buildReport({ from: q.from, to: q.to, currency: DEMO_BUSINESS.currency, events: this.events, products: this.meta!.products, state: this.state! });
  }

  async csv(kind: CsvExportKind, q: ReportQuery, role: Role): Promise<string> {
    if (role === 'attendant') throw new ApiError(403, 'forbidden', 'Exports are for owners and managers.');
    await this.load();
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
      ['Sales', money(r.salesMinor)], ['Number of sales', r.salesCount], ['Cost of goods sold', money(r.costOfSalesMinor)],
      ['Profit on goods sold', money(r.grossProfitMinor)], ['Profit %', r.marginPct], ['Waste (at cost)', money(r.wasteValueMinor)], ['Stock value (at cost)', money(r.stockValueMinor)], [],
      ['Top sellers', 'Quantity', 'Unit', 'Sales'], ...r.topSellers.map((t) => [t.name, t.qtyBase, t.baseUnitName, money(t.salesMinor)]), [],
      ['Waste by reason', 'Times', 'Value'], ...r.wasteByReason.map((w) => [w.reason, w.count, money(w.valueMinor)]), [],
      ['To reorder', 'In stock', 'Reorder level', 'Unit'], ...r.reorder.map((x) => [x.name, x.onHandBase, x.reorderLevelBase, x.baseUnitName]),
    ];
    return toCsv(rows);
  }

  async costHistory(productId?: string, supplierId?: string): Promise<CostHistoryPoint[]> {
    await this.load();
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

export class MockApiClient implements ApiClient {
  constructor(private ctx: ClientContext, private server: MockServer = mockServer()) {}

  /** Simulated network: honours navigator.onLine + the dev panel's offline/latency/flaky switches. */
  private async net<T>(fn: () => Promise<T>): Promise<T> {
    const sim = getNetworkSim();
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!online || sim.offline) throw new NetworkError('Offline');
    if (sim.latencyMs) await new Promise((r) => setTimeout(r, sim.latencyMs));
    if (sim.failRate && Math.random() < sim.failRate) throw new NetworkError('Simulated network failure');
    return fn();
  }

  private role(): Role { return this.ctx.getRole(); }
  private userId(): string { return this.ctx.getSession()?.user.id ?? DEMO_USERS[0].id; }

  async login(phoneOrEmail: string): Promise<Session> {
    return this.net(async () => {
      const user = DEMO_USERS.find((u) => u.phone === phoneOrEmail || u.name.toLowerCase() === phoneOrEmail.toLowerCase()) ?? DEMO_USERS[0];
      return demoSession(user.role);
    });
  }
  /** The mock server never expires sessions; renewal just needs the (simulated) network. */
  async refresh(): Promise<void> { await this.net(async () => undefined); }
  pushEvents(req: PushEventsRequest) { return this.net(() => this.server.pushEvents(req, this.role(), this.userId())); }
  applyMutation(id: string, m: Mutation) { return this.net(() => this.server.applyMutation(id, m, this.role())); }
  pull(cursor: string | null) {
    return this.net(async () => {
      const res = await this.server.pull(cursor, this.role());
      // Demo only: pretend the server's clock differs from the phone's (to show the clock warning).
      const off = getNetworkSim().serverClockOffsetMs;
      return off ? { ...res, serverTime: new Date(Date.parse(res.serverTime) + off).toISOString() } : res;
    });
  }
  resolveConflict(id: string, r: ConflictResolution) { return this.net(() => this.server.resolveConflict(id, r, this.userId(), this.role())); }
  listCatalogueTemplates() { return this.net(async () => catalogueTemplates()); }
  listAlerts() { return this.net(() => this.server.alerts()); }
  getReportSummary(q: ReportQuery) {
    return this.net(async () => {
      const r = await this.server.report(q, this.role());
      return r;
    });
  }
  exportCsv(kind: CsvExportKind, q: ReportQuery) {
    return this.net(async () => new Blob([await this.server.csv(kind, q, this.role())], { type: 'text/csv;charset=utf-8' }));
  }
  getCostHistory(productId?: string, supplierId?: string) {
    return this.net(async () => (this.role() === 'attendant' ? [] : this.server.costHistory(productId, supplierId)));
  }
}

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

