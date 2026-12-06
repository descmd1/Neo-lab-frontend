import { api } from '../api';
import { ApiError, NetworkError, SessionExpiredError, type PullResponse, type StockEvent } from '../api/contract';
import { getAuthState } from '../auth/session';
import { db, deviceId, kvGet, kvSet, type OutboxEntry } from '../db/local-db';

/**
 * SYNC ENGINE (FE-04). Push the outbox, then pull deltas. Safe to call any time, from anywhere.
 *
 * Guarantees:
 *  - Events are pushed in creation order, in batches of up to BATCH_SIZE.
 *  - Every event carries a device-generated UUID; the server ignores repeats, so a retry after a
 *    dropped response never creates duplicates (BE-10 "same batch twice creates no duplicates").
 *  - Network failures back off exponentially (2 s → 5 min, with jitter) and retry automatically.
 *  - 4xx rejections are parked as 'rejected' and shown on the Sync screen; they never block the queue.
 *  - Acked events stay in the local projection until the next pull returns the server's new
 *    snapshot, so stock on screen never "jumps back".
 */

const BATCH_SIZE = 100;
const MIN_BACKOFF = 2_000;
const MAX_BACKOFF = 5 * 60_000;
const POLL_MS = 30_000;

/** 'expired': the server session ended. Nothing is sent until the same person signs in again; data on the phone is kept. */
export type SyncPhase = 'idle' | 'syncing' | 'offline' | 'error' | 'expired';

export interface SyncStatus {
  phase: SyncPhase;
  lastSyncAt?: string;
  lastError?: string;
  nextRetryAt?: number;
  failures: number;
}

let status: SyncStatus = { phase: 'idle', failures: 0 };
const listeners = new Set<() => void>();
function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  listeners.forEach((l) => l());
}
export function getSyncStatus(): SyncStatus {
  return status;
}
export function onSyncStatus(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let inFlight: Promise<void> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

export function backoffDelay(failures: number, rand: () => number = Math.random): number {
  const raw = Math.min(MAX_BACKOFF, MIN_BACKOFF * 2 ** Math.max(0, failures - 1));
  return Math.round(raw * (0.5 + rand()));
}

/** Ask for a sync soon (debounced). Called after every local write. */
export function requestSync(delayMs = 600): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => void syncNow(), delayMs);
}

/** Run one push+pull cycle. Concurrent calls share the same run. */
export function syncNow(): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = runExclusive(cycle).finally(() => { inFlight = null; });
  return inFlight;
}

/** Two tabs of the SAME device must not push the same outbox concurrently. */
async function runExclusive(fn: () => Promise<void>): Promise<void> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks) {
    await locks.request(`afroinv-sync-${deviceId()}`, fn);
    return;
  }
  await fn();
}

async function cycle(): Promise<void> {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  if (getAuthState() === 'expired') {
    // Don't call the server (or hammer the refresh endpoint). Signing in again restarts the loop.
    setStatus({ phase: 'expired', nextRetryAt: undefined });
    return;
  }
  setStatus({ phase: 'syncing' });
  try {
    await pushOutbox();
    await pullChanges();
    const now = new Date().toISOString();
    await kvSet('lastSyncAt', now);
    setStatus({ phase: 'idle', lastSyncAt: now, lastError: undefined, failures: 0, nextRetryAt: undefined });
  } catch (err) {
    if (err instanceof SessionExpiredError) {
      setStatus({ phase: 'expired', lastError: err.message, nextRetryAt: undefined });
      return; // no retry timer: waits for sign-in
    }
    const failures = status.failures + 1;
    const delay = backoffDelay(failures);
    const isNet = err instanceof NetworkError;
    setStatus({ phase: isNet ? 'offline' : 'error', lastError: (err as Error).message, failures, nextRetryAt: Date.now() + delay });
    retryTimer = setTimeout(() => void syncNow(), delay);
  }
}

export async function pushOutbox(): Promise<void> {
  const d = db();
  const pending = await d.outbox.where('status').equals('pending').sortBy('seq');
  let i = 0;
  while (i < pending.length) {
    const entry = pending[i];
    if (entry.kind === 'mutation') {
      await d.outbox.update(entry.seq!, { attempts: entry.attempts + 1 });
      try {
        await api().applyMutation(entry.id, entry.mutation!);
        await d.outbox.update(entry.seq!, { status: 'acked' });
      } catch (e) {
        // An expired sign-in is not the server refusing this change: keep it pending.
        if (e instanceof SessionExpiredError) throw e;
        if (e instanceof ApiError) await d.outbox.update(entry.seq!, { status: 'rejected', lastError: e.message });
        else throw e;
      }
      i += 1;
      continue;
    }
    // consecutive events → one batch
    const batch: OutboxEntry[] = [];
    while (i < pending.length && pending[i].kind === 'event' && batch.length < BATCH_SIZE) batch.push(pending[i++]);
    await d.outbox.bulkUpdate(batch.map((b) => ({ key: b.seq!, changes: { attempts: b.attempts + 1 } })));
    try {
      const res = await api().pushEvents({ deviceId: deviceId(), events: batch.map((b) => b.event as StockEvent) });
      const ok = new Set([...res.accepted, ...res.duplicates]);
      const rejected = new Map(res.rejected.map((r) => [r.id, r.message]));
      await d.transaction('rw', d.outbox, async () => {
        for (const b of batch) {
          if (ok.has(b.id)) await d.outbox.update(b.seq!, { status: 'acked' });
          else if (rejected.has(b.id)) await d.outbox.update(b.seq!, { status: 'rejected', lastError: rejected.get(b.id) });
        }
      });
    } catch (e) {
      if (e instanceof ApiError && e.status !== 401) {
        // whole batch refused (e.g. 400 schema). Park it so the queue keeps moving.
        await d.outbox.bulkUpdate(batch.map((b) => ({ key: b.seq!, changes: { status: 'rejected' as const, lastError: e.message } })));
      } else throw e;
    }
  }
}

export async function pullChanges(): Promise<PullResponse> {
  const cursor = (await kvGet<string>('cursor')) ?? null;
  const res = await api().pull(cursor);
  await applyPull(res);
  return res;
}

export async function applyPull(res: PullResponse): Promise<void> {
  const d = db();
  await d.transaction('rw', [d.products, d.stock, d.batches, d.conflicts, d.suppliers, d.purchaseOrders, d.users, d.outbox, d.kv], async () => {
    // Local edits not yet on the server win over what we pull (they will be pushed next).
    const pendingMutations = (await d.outbox.where('status').equals('pending').toArray()).filter((e) => e.kind === 'mutation');
    const lockedProducts = new Set(pendingMutations.flatMap((e) => (e.mutation && 'productId' in e.mutation ? [e.mutation.productId] : [])));
    const lockedSuppliers = new Set(pendingMutations.flatMap((e) => (e.mutation?.kind === 'supplier.upsert' ? [e.mutation.supplier.id] : [])));
    const lockedPos = new Set(pendingMutations.flatMap((e) => (e.mutation?.kind === 'po.upsert' ? [e.mutation.purchaseOrder.id] : [])));

    if (res.full) {
      await Promise.all([d.stock.clear(), d.batches.clear(), d.conflicts.clear(), d.users.clear()]);
      const keepP = await d.products.where('id').anyOf([...lockedProducts]).toArray();
      await d.products.clear();
      await d.products.bulkPut([...res.products.filter((p) => !lockedProducts.has(p.id)), ...keepP]);
      const keepS = await d.suppliers.where('id').anyOf([...lockedSuppliers]).toArray();
      await d.suppliers.clear();
      await d.suppliers.bulkPut([...res.suppliers.filter((s) => !lockedSuppliers.has(s.id)), ...keepS]);
      const keepPo = await d.purchaseOrders.where('id').anyOf([...lockedPos]).toArray();
      await d.purchaseOrders.clear();
      await d.purchaseOrders.bulkPut([...res.purchaseOrders.filter((p) => !lockedPos.has(p.id)), ...keepPo]);
    } else {
      await d.products.bulkPut(res.products.filter((p) => !lockedProducts.has(p.id)));
      await d.suppliers.bulkPut(res.suppliers.filter((s) => !lockedSuppliers.has(s.id)));
      await d.purchaseOrders.bulkPut(res.purchaseOrders.filter((p) => !lockedPos.has(p.id)));
      const touched = res.stock.map((s) => s.productId);
      if (touched.length) await d.batches.where('productId').anyOf(touched).delete();
    }
    await d.stock.bulkPut(res.stock);
    await d.batches.bulkPut(res.batches);
    await d.conflicts.bulkPut(res.conflicts);
    await d.users.bulkPut(res.users);
    // The snapshot now includes everything we pushed — drop acked entries.
    await d.outbox.where('status').equals('acked').delete();
    await d.kv.put({ key: 'cursor', value: res.cursor });
  });
}

/** Wire up automatic syncing. Call once from the app shell. Returns a cleanup fn. */
export function startSyncLoop(): () => void {
  if (typeof window === 'undefined') return () => {};
  void kvGet<string>('lastSyncAt').then((t) => t && setStatus({ lastSyncAt: t }));
  const kick = () => void syncNow();
  const onVisible = () => document.visibilityState === 'visible' && kick();
  const onSwMessage = (e: MessageEvent) => e.data?.type === 'sync' && kick();
  window.addEventListener('online', kick);
  window.addEventListener('offline', () => setStatus({ phase: 'offline' }));
  document.addEventListener('visibilitychange', onVisible);
  navigator.serviceWorker?.addEventListener('message', onSwMessage);
  const poll = setInterval(() => { if (document.visibilityState === 'visible' && status.phase !== 'syncing') kick(); }, POLL_MS);
  kick();
  return () => {
    window.removeEventListener('online', kick);
    document.removeEventListener('visibilitychange', onVisible);
    navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    clearInterval(poll);
  };
}

/** Ask the service worker to sync when connectivity returns, even if the app is closed (Background Sync). */
export async function registerBackgroundSync(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker?.ready;
    const anyReg = reg as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } };
    await anyReg?.sync?.register('afroinv-outbox');
  } catch { /* unsupported — the online listener covers it while the app is open */ }
}
