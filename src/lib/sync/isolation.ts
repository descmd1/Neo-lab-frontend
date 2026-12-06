import { db, kvGet, kvSet } from '../db/local-db';
import type { SessionProfile } from '../auth/session';

/**
 * USER DATA ISOLATION (Batch 2, FE-10.2). Lives with the sync engine because the engine calls it
 * before every pull: whatever changed the session (sign-in, a renewal that changed the role, a demo
 * switch, a direct call), cached shop data that belongs to someone else is wiped before new data lands.
 */
const DATA_OWNER_KEY = 'dataOwner';
interface DataOwner { userId: string; businessId: string; role: string }

const SERVER_OWNED = ['products', 'stock', 'batches', 'conflicts', 'suppliers', 'purchaseOrders', 'users'] as const;

/** Remove every cached copy of shop data. Keeps the outbox, the device audit trail and count sessions. */
export async function wipeCachedShopData(): Promise<void> {
  const d = db();
  await d.transaction('rw', [...SERVER_OWNED.map((t) => d.table(t)), d.kv, d.journal], async () => {
    for (const t of SERVER_OWNED) await d.table(t).clear();
    await d.kv.clear(); // cursor, report caches, catalogue cache, clock skew, last sync, data owner
    await d.journal.clear(); // "sales on this phone" list (amounts) belongs to the previous person
  });
}

/**
 * Make the phone's cached shop data belong to `p`. If it belonged to someone else, another shop, or the
 * same person with a different role, it is wiped (the next sync pulls a fresh, correctly filtered copy).
 * Returns true when data was wiped.
 */
export async function ensureDataBelongsTo(p: SessionProfile): Promise<boolean> {
  const cur = await kvGet<DataOwner>(DATA_OWNER_KEY);
  if (cur && cur.userId === p.user.id && cur.businessId === p.business.id && cur.role === p.user.role) return false;
  await wipeCachedShopData();
  await kvSet<DataOwner>(DATA_OWNER_KEY, { userId: p.user.id, businessId: p.business.id, role: p.user.role });
  return true;
}

