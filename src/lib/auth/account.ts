import type { Session } from '../api/contract';
import { httpApi } from '../api';
import { db, setDb } from '../db/local-db';
import { setSession } from './session';

const ACCOUNT_KEY = 'afroinv.lastBusinessId';

/**
 * Call after a successful sign-in, sign-up or invite acceptance.
 * The phone's local database belongs to one business: if a different business signs in on this
 * browser, the old copy (and anything it had not sent yet) is cleared first.
 */
export async function startSession(s: Session): Promise<void> {
  let previous: string | null = null;
  try { previous = localStorage.getItem(ACCOUNT_KEY); } catch { /* storage blocked */ }
  if (previous && previous !== s.business.id) {
    await db().delete();
    setDb(null);
  }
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
