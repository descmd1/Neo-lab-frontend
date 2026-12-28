import Dexie, { type Table } from 'dexie';
import type {
  Batch, Conflict, DeviceAuditRecord, Mutation, ProductWithUnits, PurchaseOrder, StockEvent, StockLevel, Supplier, User,
} from '../api/contract';
import { uuid } from '../domain/ids';

/**
 * ON-DEVICE DATABASE (FE-04). IndexedDB via Dexie.
 *
 * Server-owned tables (replaced by sync pulls): products, stock, batches, conflicts, suppliers, purchaseOrders, users.
 * Device-owned tables: outbox (events + mutations waiting to sync), counts (stock count sessions), kv (cursor, caches).
 *
 * Screens read: snapshot tables + outbox → projection (see src/lib/sync/local-stock.ts).
 * Screens write: ONLY through src/lib/sync/actions.ts, which appends to the outbox.
 */

/**
 * pending  → waiting on this phone
 * sending  → claimed by the sync engine; a request is (or was) in flight. Never deleted by undo (FE-04.2 / DEF-003)
 * acked    → the server confirmed it (accepted or duplicate); removed after the next pull
 * rejected → the server permanently refused it; shown on the Sync screen
 */
export type OutboxStatus = 'pending' | 'sending' | 'acked' | 'rejected';

export interface OutboxEntry {
  seq?: number; // auto-increment: preserves creation order
  id: string; // event id or mutation id (idempotency key)
  kind: 'event' | 'mutation';
  status: OutboxStatus;
  createdAt: string;
  attempts: number;
  lastError?: string;
  /** why the server refused it, for the ways out offered on the Sync screen */
  refusal?: { code: string; rule?: string; existingProductId?: string };
  /** epoch ms when the entry was claimed for sending; lets a crashed send be recovered safely */
  sendingSince?: number;
  /** epoch ms: not sent before this. Only discard records are put off (see sync/engine.ts) */
  notBefore?: number;
  /**
   * FE-04.5: who made this change. The sync engine only sends entries whose userId is the person signed
   * in now; anyone else's are HELD until they sign in again. Never rewritten.
   */
  userId: string;
  /** the shop it belongs to (events also carry it); held entries of another shop are never shown */
  businessId?: string;
  event?: StockEvent;
  mutation?: Mutation;
}

export interface CountLine {
  productId: string;
  unitId: string;
  qty: number;
  countedBase: number;
  countedAt: string;
  /** what the device expected when this line was counted; shown in review */
  expectedBase: number;
  /** mixed-unit entry, e.g. 2 × "50 kg bag" + 13 × "kg" */
  parts?: Array<{ unitId: string; text: string }>;
}

export interface CountSession {
  id: string;
  scope: 'full' | 'partial';
  status: 'counting' | 'submitted' | 'cancelled';
  startedAt: string;
  submittedAt?: string;
  userId: string;
  productIds: string[];
  lines: Record<string, CountLine>;
  /** chosen categories for a partial count, for display */
  label: string;
  /**
   * DEF-028: set when the counter sent this count for review (it is then queued in the outbox under the counter,
   * never under whoever is signed in later). Status becomes 'submitted'; stock is not changed by sending.
   */
  sentForReviewAt?: string;
  /** DEF-028: the counter's name when it was sent, so a held count can say whose it is after a sign-out wipe */
  userName?: string;
  /** DEF-028: the counter's shop, so a held count is never shown to another shop */
  businessId?: string;
}

/** Sales made on THIS phone (kept 7 days) — powers "recent sales" + undo + today's tally. */
export interface JournalEntry {
  id: string; // sale event id
  productId: string;
  productName: string;
  unitName: string;
  qty: number;
  totalMinor: number;
  occurredAt: string;
  voided?: boolean;
}

/**
 * FE-04.5: device-owned audit trail of unsent changes thrown away on this phone. Never cleared on sign-out
 * or account switch. A copy is also queued for the server (POST /audit/device-records, pending).
 */
export type DeviceAuditEntry = DeviceAuditRecord & { synced?: boolean };

export interface KV<T = unknown> {
  key: string;
  value: T;
}

export class LocalDb extends Dexie {
  products!: Table<ProductWithUnits, string>;
  stock!: Table<StockLevel, string>;
  batches!: Table<Batch, string>;
  conflicts!: Table<Conflict, string>;
  suppliers!: Table<Supplier, string>;
  purchaseOrders!: Table<PurchaseOrder, string>;
  users!: Table<Pick<User, 'id' | 'name' | 'role'>, string>;
  outbox!: Table<OutboxEntry, number>;
  counts!: Table<CountSession, string>;
  kv!: Table<KV, string>;
  journal!: Table<JournalEntry, string>;
  deviceAudit!: Table<DeviceAuditEntry, string>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      products: 'id, name, category, isFavourite',
      stock: 'productId',
      batches: 'id, productId, expiryDate',
      conflicts: 'id, status, productId',
      suppliers: 'id, name',
      purchaseOrders: 'id, supplierId, status',
      users: 'id',
      outbox: '++seq, &id, status, kind',
      counts: 'id, status',
      kv: 'key',
      journal: 'id, occurredAt',
    });
    // v2 (Batch 2, FE-04.5): who made each queued change; device audit trail.
    this.version(2).stores({
      outbox: '++seq, &id, status, kind, userId',
      deviceAudit: 'id, at',
    }).upgrade(async (tx) => {
      // Existing entries: events say who made them; mutations belong to whoever was signed in.
      let profileUser: string | undefined;
      let profileBusiness: string | undefined;
      try {
        const raw = globalThis.localStorage?.getItem('afroinv.profile') ?? globalThis.localStorage?.getItem('afroinv.session');
        const p = raw ? JSON.parse(raw) : null;
        profileUser = p?.user?.id;
        profileBusiness = p?.business?.id;
      } catch { /* ignore */ }
      await tx.table('outbox').toCollection().modify((e: OutboxEntry) => {
        e.userId = e.userId ?? e.event?.userId ?? profileUser ?? 'unknown';
        e.businessId = e.businessId ?? e.event?.businessId ?? profileBusiness;
      });
    });
  }
}

// ---------- device identity ----------

/**
 * One IndexedDB per "device". Real phones have one each. For the two-device demo on one laptop,
 * open a second tab with ?device=B — it gets its own local DB but shares the mock server.
 */
export function deviceId(): string {
  if (typeof window === 'undefined') return 'server-render';
  try {
    const param = new URLSearchParams(window.location.search).get('device');
    if (param) sessionStorage.setItem('afroinv.deviceOverride', param);
    const override = sessionStorage.getItem('afroinv.deviceOverride');
    if (override) return `dev-${override}`;
    let id = localStorage.getItem('afroinv.deviceId');
    if (!id) {
      id = uuid();
      localStorage.setItem('afroinv.deviceId', id);
    }
    return id;
  } catch {
    return 'no-storage';
  }
}

let instance: LocalDb | null = null;
export function db(): LocalDb {
  if (!instance) instance = new LocalDb(`afroinv-device-${deviceId()}`);
  return instance;
}

/** Tests inject an isolated DB. */
export function setDb(d: LocalDb | null): void {
  instance = d;
}

export async function kvGet<T>(key: string): Promise<T | undefined> {
  return (await db().kv.get(key))?.value as T | undefined;
}
export async function kvSet<T>(key: string, value: T): Promise<void> {
  await db().kv.put({ key, value });
}
