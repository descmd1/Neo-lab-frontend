import { api } from '../api';
import { ApiError, NetworkError, RateLimitedError, SessionExpiredError, type BulkCreateResult, type Mutation, type ProductWithUnits, type PullResponse, type StockEvent } from '../api/contract';
import { getAuthState, getSession } from '../auth/session';
import { db, deviceId, kvGet, kvSet, type OutboxEntry } from '../db/local-db';
import { uuid } from '../domain/ids';
import { isDiscardRecord, isPutOff } from './discard-records';
import { productsCreatedBy, productsNeededBy, unacceptedProducts } from './holds';
import { measureClockSkew, recordClockSkew } from './clock';
import { ensureDataBelongsTo } from './isolation';

/**
 * SYNC ENGINE (FE-04). Push the outbox, then pull deltas. Safe to call any time, from anywhere.
 *
 * Guarantees:
 *  - Events are pushed in creation order, in batches of up to BATCH_SIZE.
 *  - Each batch is claimed atomically ('pending' → 'sending') before the request, so concurrent syncs
 *    and undo can't race it (FE-04.2). A crashed 'sending' batch is recovered and resent safely.
 *  - Every event carries a device-generated UUID; the server ignores repeats, so a retry after a
 *    dropped response never creates duplicates (BE-10 "same batch twice creates no duplicates").
 *  - Network failures back off exponentially (2 s → 5 min, with jitter) and retry automatically.
 *  - 4xx rejections are parked as 'rejected' and shown on the Sync screen; they never block the queue.
 *  - A new product the server refused stays on the phone, and everything recorded for it waits, in order,
 *    until the person sorts it out on the Sync screen. Nothing is deleted without them saying so.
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

let queued: Promise<void> | null = null;

/**
 * Run a push+pull cycle. Never more than one at a time. If a cycle is already running, ONE follow-up
 * cycle is queued (shared by all callers meanwhile), so when this resolves, a cycle that started
 * AFTER the call has finished: a change made just before "Sync now" is always included.
 */
export function syncNow(): Promise<void> {
  if (!inFlight) {
    inFlight = runExclusive(cycle).finally(() => { inFlight = null; });
    return inFlight;
  }
  if (!queued) queued = inFlight.catch(() => undefined).then(() => { queued = null; return syncNow(); });
  return queued;
}

/** Cancel scheduled (debounced / retry) syncs. Used by tests and on sign-out. Doesn't stop a running cycle. */
export function cancelScheduledSync(): void {
  if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
}

/** True while this page holds the device-wide sync lock (Web Locks). */
let holdingSyncLock = false;

/**
 * Two tabs of the SAME device must not push the same outbox concurrently. The browser releases the
 * lock when a page closes or crashes, so whoever holds it knows no other page is mid-send.
 */
async function runExclusive(fn: () => Promise<void>): Promise<void> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks) {
    await locks.request(`afroinv-sync-${deviceId()}`, async () => {
      holdingSyncLock = true;
      try { await fn(); } finally { holdingSyncLock = false; }
    });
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

/**
 * A request can't be in flight longer than its timeout (60 s max in HttpApiClient). A 'sending' entry
 * older than this was left by a crash or a closed tab, and is safe to send again: the server
 * ignores repeated event ids and repeated Idempotency-Keys.
 */
export const STALE_SENDING_MS = 2 * 60_000;

/** Outbox entries this JavaScript context is sending right now (never recovered as stale). */
const inFlightSeqs = new Set<number>();

/**
 * Atomically claim the next unit of work (FE-04.2 / DEF-003): one mutation, or up to BATCH_SIZE
 * consecutive events, moved from 'pending' to 'sending' in ONE IndexedDB transaction.
 * Undo can only delete a 'pending' sale, so a sale that is (or may be) on its way to the server is
 * never silently dropped: undo sends a void instead. Two concurrent pushes (or two tabs) can never
 * claim the same entry.
 * Discard records go last, so trouble with one never holds up a sale.
 * Changes for a new product the server has not accepted yet are skipped (see holds.ts), not sent to be refused.
 */
async function claimNext(d: ReturnType<typeof db>): Promise<OutboxEntry[]> {
  // FE-04.5 sync boundary: only the signed-in person's own changes are ever sent. Anyone else's are
  // held on the phone until they sign in again, so a change is never credited to the wrong person.
  const me = getSession()?.user.id;
  if (!me) return [];
  return d.transaction('rw', d.outbox, async () => {
    const all = await d.outbox.orderBy('seq').toArray();
    const waitFor = unacceptedProducts(all);
    const ready = all.filter((e) => e.status === 'pending' && e.userId === me && !isPutOff(e) && !productsNeededBy(e).some((id) => waitFor.has(id)));
    const pending = [...ready.filter((e) => !isDiscardRecord(e)), ...ready.filter(isDiscardRecord)];
    if (!pending.length) return [];
    const batch: OutboxEntry[] = [];
    if (pending[0].kind === 'mutation') batch.push(pending[0]);
    else for (const e of pending) { if (e.kind !== 'event' || batch.length >= BATCH_SIZE) break; batch.push(e); }
    const now = Date.now();
    await d.outbox.bulkUpdate(batch.map((b) => ({ key: b.seq!, changes: { status: 'sending' as const, attempts: b.attempts + 1, sendingSince: now } })));
    batch.forEach((b) => inFlightSeqs.add(b.seq!));
    return batch;
  });
}

/** Put a claim back in the queue (network failure, expired session, 401). Its entries keep their ids. */
async function release(d: ReturnType<typeof db>, batch: OutboxEntry[]): Promise<void> {
  await d.transaction('rw', d.outbox, async () => {
    for (const b of batch) {
      const cur = await d.outbox.get(b.seq!);
      if (cur?.status === 'sending') await d.outbox.update(b.seq!, { status: 'pending', sendingSince: undefined });
    }
  });
}

/**
 * Recover 'sending' entries left behind by a page that closed or crashed mid-send.
 *  - Holding the device sync lock: no other page can be sending, so every 'sending' entry that isn't
 *    ours is stale and is resent at once (no waiting after an app restart).
 *  - Without the lock (old browsers, direct calls): only entries older than STALE_SENDING_MS.
 * Resending is always safe: the server ignores repeated event ids and Idempotency-Keys.
 */
export async function recoverStaleSending(now = Date.now(), opts: { holdingSyncLock?: boolean } = {}): Promise<number> {
  const d = db();
  const immediate = opts.holdingSyncLock ?? holdingSyncLock;
  return d.transaction('rw', d.outbox, async () => {
    const stale = (await d.outbox.where('status').equals('sending').toArray())
      .filter((e) => !inFlightSeqs.has(e.seq!) && (immediate || (e.sendingSince ?? 0) < now - STALE_SENDING_MS));
    for (const e of stale) await d.outbox.update(e.seq!, { status: 'pending', sendingSince: undefined });
    return stale.length;
  });
}

/** Whether an error means "try again later" (keep the entry) rather than "the server refused it". */
function isRetryable(e: unknown): boolean {
  return e instanceof NetworkError || e instanceof SessionExpiredError || (e instanceof ApiError && e.status === 401) || !(e instanceof ApiError);
}

/**
 * A bulk add is answered product by product. The accepted ones are done; each refused one becomes its own refused
 * "new product" change, so it can be put right alone and never takes the others with it.
 */
async function settleBulk(d: ReturnType<typeof db>, entry: OutboxEntry, products: ProductWithUnits[], res: BulkCreateResult): Promise<void> {
  const created = new Set(res.created);
  const why = new Map(res.rejected.map((r) => [r.id, r]));
  await d.transaction('rw', d.outbox, async () => {
    for (const product of products.filter((p) => !created.has(p.id))) {
      const r = why.get(product.id);
      await d.outbox.add({
        id: uuid(), kind: 'mutation', status: 'rejected', createdAt: entry.createdAt, attempts: entry.attempts, userId: entry.userId, businessId: entry.businessId,
        mutation: { kind: 'product.create', productId: product.id, product },
        lastError: r?.message ?? 'The server did not answer for this product. Try again.',
        refusal: { code: r?.code ?? 'no_answer', rule: r?.code, existingProductId: r?.existingProductId },
      });
    }
    await d.outbox.update(entry.seq!, { status: 'acked', sendingSince: undefined });
  });
}

/** A new product as the person last left it: what was created plus their later edits still on the phone. */
function withLocalEdits(product: ProductWithUnits, edits: Mutation[]): ProductWithUnits {
  return edits.reduce<ProductWithUnits>((p, m) => {
    if (!('productId' in m) || m.productId !== p.id) return p;
    if (m.kind === 'product.update') return { ...p, ...m.patch };
    if (m.kind === 'units.replace') return { ...p, units: m.units };
    if (m.kind === 'product.delete') return { ...p, deletedAt: p.deletedAt ?? new Date().toISOString() };
    return p;
  }, product);
}

/** How long discard records wait after the server's daily limit. The limit counts the last 24 hours, so room comes back bit by bit. */
export const PUT_OFF_MS = 6 * 3_600_000;

/** Too many records today (429), or a server that does not take them yet (404). */
const mustPutOff = (o: OutboxEntry, e: unknown): boolean =>
  isDiscardRecord(o) && (e instanceof RateLimitedError || (e instanceof ApiError && e.status === 404));

/** The limit is per person and per phone, so every record this person has waiting is put off together. */
async function putOffRecords(d: ReturnType<typeof db>, entry: OutboxEntry): Promise<void> {
  const notBefore = Date.now() + PUT_OFF_MS;
  await d.transaction('rw', d.outbox, async () => {
    await d.outbox.update(entry.seq!, { status: 'pending', sendingSince: undefined });
    const waiting = (await d.outbox.where('status').equals('pending').toArray()).filter((o) => isDiscardRecord(o) && o.userId === entry.userId);
    await d.outbox.bulkUpdate(waiting.map((o) => ({ key: o.seq!, changes: { notBefore } })));
  });
}

async function sendClaim(d: ReturnType<typeof db>, batch: OutboxEntry[]): Promise<void> {
  if (batch[0].kind === 'mutation') {
    const entry = batch[0];
    try {
      const res = await api().applyMutation(entry.id, entry.mutation!);
      if (entry.mutation?.kind === 'products.createMany' && res) await settleBulk(d, entry, entry.mutation.products, res);
      else await d.outbox.update(entry.seq!, { status: 'acked', sendingSince: undefined });
    } catch (e) {
      if (mustPutOff(entry, e)) { await putOffRecords(d, entry); return; }
      if (isRetryable(e)) throw e; // DEF-010: 401 / expiry / network keep the change queued
      const err = e as ApiError;
      const dup = err.details?.find((x) => x.rule === 'duplicate_name');
      // DEF-017: a refused new product stays on the phone, marked "Not accepted", with its sales held.
      await d.outbox.update(entry.seq!, {
        status: 'rejected', lastError: err.message, sendingSince: undefined,
        refusal: { code: err.code, rule: dup?.rule, existingProductId: dup?.existingProductId },
      });
    }
    return;
  }
  try {
    const res = await api().pushEvents({ deviceId: deviceId(), events: batch.map((b) => b.event as StockEvent) });
    const ok = new Set([...res.accepted, ...res.duplicates]);
    const rejected = new Map(res.rejected.map((r) => [r.id, r.message]));
    await d.transaction('rw', d.outbox, async () => {
      for (const b of batch) {
        if (ok.has(b.id)) await d.outbox.update(b.seq!, { status: 'acked', sendingSince: undefined });
        else if (rejected.has(b.id)) await d.outbox.update(b.seq!, { status: 'rejected', lastError: rejected.get(b.id), sendingSince: undefined });
        else await d.outbox.update(b.seq!, { status: 'pending', sendingSince: undefined }); // not mentioned: send again
      }
    });
  } catch (e) {
    if (isRetryable(e)) throw e;
    // Whole batch refused (e.g. 400 schema). Park it so the queue keeps moving.
    await d.outbox.bulkUpdate(batch.map((b) => ({ key: b.seq!, changes: { status: 'rejected' as const, lastError: (e as Error).message, sendingSince: undefined } })));
  }
}

export async function pushOutbox(): Promise<void> {
  const d = db();
  await recoverStaleSending();
  for (;;) {
    // Stop at once if the sign-in expired mid-cycle (FE-04.1): nothing more goes out until the same person signs in.
    if (getAuthState() === 'expired') throw new SessionExpiredError();
    const batch = await claimNext(d);
    if (!batch.length) return;
    try {
      await sendClaim(d, batch);
    } catch (e) {
      await release(d, batch);
      throw e;
    } finally {
      batch.forEach((b) => inFlightSeqs.delete(b.seq!));
    }
  }
}

export async function pullChanges(): Promise<PullResponse> {
  // Isolation at the sync boundary (FE-10.2): never merge a pull into another person's cached data.
  const session = getSession();
  if (session) await ensureDataBelongsTo(session);
  const cursor = (await kvGet<string>('cursor')) ?? null;
  const sentAt = Date.now();
  const res = await api().pull(cursor);
  const receivedAt = Date.now();
  await applyPull(res);
  await recordClockSkew(measureClockSkew(sentAt, receivedAt, res.serverTime), receivedAt);
  return res;
}

export async function applyPull(res: PullResponse): Promise<void> {
  const d = db();
  await d.transaction('rw', [d.products, d.stock, d.batches, d.conflicts, d.suppliers, d.purchaseOrders, d.users, d.outbox, d.kv], async () => {
    // Local edits not yet on the server win over what we pull (they will be pushed next).
    const unsent = (await d.outbox.orderBy('seq').toArray()).filter((e) => e.kind === 'mutation' && e.status !== 'acked');
    const pendingMutations = unsent.filter((e) => e.status !== 'rejected');
    const lockedProducts = new Set(pendingMutations.flatMap((e) => (e.mutation && 'productId' in e.mutation ? [e.mutation.productId] : [])));
    // A new product the server does not have yet, waiting or refused, is never removed by a pull.
    for (const id of unacceptedProducts(unsent)) lockedProducts.add(id);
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
    // ...and comes back if the cached shop data was wiped meanwhile (sign-out, someone else using this phone).
    const mine = unsent.filter((e) => e.userId === getSession()?.user.id);
    const edits = mine.map((e) => e.mutation!);
    for (const p of mine.flatMap(productsCreatedBy)) if (!(await d.products.get(p.id))) await d.products.put(withLocalEdits(p, edits));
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
  const onOffline = () => setStatus({ phase: 'offline' });
  window.addEventListener('online', kick);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisible);
  navigator.serviceWorker?.addEventListener('message', onSwMessage);
  const poll = setInterval(() => { if (document.visibilityState === 'visible' && status.phase !== 'syncing') kick(); }, POLL_MS);
  kick();
  return () => {
    window.removeEventListener('online', kick);
    window.removeEventListener('offline', onOffline); // DEF-019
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
