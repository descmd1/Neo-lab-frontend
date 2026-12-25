'use client';
import { useSyncExternalStore } from 'react';
import { getSession, onSessionChange, type SessionProfile } from '../auth/session';

const serverSession = () => null;
/** The signed-in person and business (no tokens). Light: no phone database, for the signed-out first load (FE-20.1). */
export function useSession(): SessionProfile | null {
  return useSyncExternalStore(onSessionChange, getSession, serverSession);
}
