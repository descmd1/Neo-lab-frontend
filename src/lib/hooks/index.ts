'use client';
import { liveQuery } from 'dexie';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Role } from '../api/contract';
import { can, getAuthState, onSessionChange, type AuthState, type Permission } from '../auth/session';
import { db, kvGet } from '../db/local-db';
import { CLOCK_SKEW_KEY, type ClockSkew } from '../sync/clock';
import { isPutOff } from '../sync/discard-records';
import { unacceptedProducts } from '../sync/holds';
import { getSyncStatus, onSyncStatus, type SyncStatus } from '../sync/engine';
import { loadLocalView, type LocalView } from '../sync/local-stock';
import { isForcedOffline, onConnectivityChange } from '../api/connectivity';

/** Re-runs `query` whenever the IndexedDB tables it reads change (Dexie liveQuery). */
export function useLive<T>(query: () => Promise<T> | T, deps: unknown[] = []): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    const sub = liveQuery(query).subscribe({ next: setValue, error: (e) => console.error('[useLive]', e) });
    return () => sub.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}

export function useLocalView(): LocalView | undefined {
  return useLive(loadLocalView);
}

import { useSession } from './session';
export { useSession };

/** signed-out / active (server session confirmed) / unconfirmed (working on data on this phone) / expired. */
export function useAuthState(): AuthState {
  useTick(15_000); // access tokens age out without an event
  return useSyncExternalStore(onSessionChange, () => getAuthState(), () => 'signed-out' as AuthState);
}

export function useRole(): Role | undefined {
  return useSession()?.user.role;
}

export function useCan(p: Permission): boolean {
  return can(useRole(), p);
}

const initialSync: SyncStatus = { phase: 'idle', failures: 0 };
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(onSyncStatus, getSyncStatus, () => initialSync);
}

/** Outbox totals. `waiting` = not yet confirmed by a pull: pending + sending + acked. Discard records put off until later are not counted. */
export interface OutboxCounts { pending: number; sending: number; acked: number; rejected: number; conflicts: number; waiting: number }
const NO_COUNTS: OutboxCounts = { pending: 0, sending: 0, acked: 0, rejected: 0, conflicts: 0, waiting: 0 };
/** The SIGNED-IN person's outbox (FE-04.5). Other people's held changes are shown separately (HeldChangesBanner). */
export function useOutboxCounts(): OutboxCounts {
  const me = useSession()?.user.id;
  return useLive(async () => {
    const d = db();
    const mine = me ? (await d.outbox.where('userId').equals(me).toArray()).filter((o) => !isPutOff(o)) : [];
    const n = (s: string) => mine.filter((o) => o.status === s).length;
    const conflicts = await d.conflicts.where('status').equals('open').count();
    const [pending, sending, acked, rejected] = [n('pending'), n('sending'), n('acked'), n('rejected')];
    return { pending, sending, acked, rejected, conflicts, waiting: pending + sending + acked };
  }, [me]) ?? NO_COUNTS;
}

/** New products the server refused: still usable on this phone, but not in the shop until sorted out on the Sync screen. */
export function useRefusedProducts(): Set<string> | undefined {
  return useLive(async () => unacceptedProducts(await db().outbox.where('status').equals('rejected').toArray(), { refusedOnly: true }));
}

/** Last measured phone-vs-server clock difference (FE-17.1), or undefined if never measured. */
export function useClockSkew(): ClockSkew | undefined {
  return useLive(() => kvGet<ClockSkew>(CLOCK_SKEW_KEY));
}

export function useOnline(): boolean {
  const forcedOffline = useSyncExternalStore(onConnectivityChange, isForcedOffline, () => false);
  const nav = useSyncExternalStore(
    (cb) => { window.addEventListener('online', cb); window.addEventListener('offline', cb); return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb); }; },
    () => navigator.onLine,
    () => true,
  );
  return nav && !forcedOffline;
}

/** Re-render every `ms` (for "2 min ago" labels). */
export function useTick(ms = 30_000): number {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setT(Date.now()), ms); return () => clearInterval(i); }, [ms]);
  return t;
}
