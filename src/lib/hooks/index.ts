'use client';
import { liveQuery } from 'dexie';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Role, Session } from '../api/contract';
import { can, getSession, onSessionChange, type Permission } from '../auth/session';
import { db } from '../db/local-db';
import { getSyncStatus, onSyncStatus, type SyncStatus } from '../sync/engine';
import { loadLocalView, type LocalView } from '../sync/local-stock';
import { getNetworkSim, onNetworkSimChange, type NetworkSim } from '../api/mock/network';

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

const serverSession = () => null;
export function useSession(): Session | null {
  return useSyncExternalStore(onSessionChange, getSession, serverSession);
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

export interface OutboxCounts { pending: number; acked: number; rejected: number; conflicts: number }
export function useOutboxCounts(): OutboxCounts {
  return useLive(async () => {
    const d = db();
    const [pending, acked, rejected, conflicts] = await Promise.all([
      d.outbox.where('status').equals('pending').count(),
      d.outbox.where('status').equals('acked').count(),
      d.outbox.where('status').equals('rejected').count(),
      d.conflicts.where('status').equals('open').count(),
    ]);
    return { pending, acked, rejected, conflicts };
  }) ?? { pending: 0, acked: 0, rejected: 0, conflicts: 0 };
}

const defaultSim: NetworkSim = { offline: false, latencyMs: 0, failRate: 0 };
export function useNetworkSim(): NetworkSim {
  return useSyncExternalStore(onNetworkSimChange, getNetworkSim, () => defaultSim);
}

export function useOnline(): boolean {
  const sim = useNetworkSim();
  const nav = useSyncExternalStore(
    (cb) => { window.addEventListener('online', cb); window.addEventListener('offline', cb); return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb); }; },
    () => navigator.onLine,
    () => true,
  );
  return nav && !sim.offline;
}

/** Re-render every `ms` (for "2 min ago" labels). */
export function useTick(ms = 30_000): number {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => { const i = setInterval(() => setT(Date.now()), ms); return () => clearInterval(i); }, [ms]);
  return t;
}
