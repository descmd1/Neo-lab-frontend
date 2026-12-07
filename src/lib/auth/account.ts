import type { Session } from '../api/contract';
import { httpApi } from '../api';
import { db, setDb } from '../db/local-db';
import { setSession } from './session';

const ACCOUNT_KEY = 'afroinv.lastBusinessId';

/** Deletes this browser's local copy of shop data (products, stock, unsent records). */
export async function clearLocalData(): Promise<void> {
  await db().delete();
  setDb(null);
}

/**
 * Call after a successful sign-in, sign-up or invite acceptance.
 * The device's local database belongs to one business. It is cleared first when a different
 * business signs in, and on the first real sign-in on this browser (which removes any demo-shop
 * data left from the demo version).
 */
export async function startSession(s: Session): Promise<void> {
  let previous: string | null = null;
  try { previous = localStorage.getItem(ACCOUNT_KEY); } catch { /* storage blocked */ }
  if (previous !== s.business.id) await clearLocalData();
  try { localStorage.setItem(ACCOUNT_KEY, s.business.id); } catch { /* ignore */ }
  setSession(s);
}

/** Records not yet sent to the server (they are kept on the phone across sign-outs). */
export async function unsentCount(): Promise<number> {
  return db().outbox.where('status').equals('pending').count();
}

export async function signOut(): Promise<void> {
  await httpApi()?.logout();
  setSession(null);
}
