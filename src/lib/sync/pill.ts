import type { OutboxCounts } from '../hooks';
import type { SyncPhase } from './engine';

export type SyncPillKind = 'synced' | 'expired' | 'problems' | 'offline' | 'syncing' | 'waiting';

export interface SyncPillInput {
  online: boolean;
  phase: SyncPhase;
  authExpired: boolean;
  counts: Pick<OutboxCounts, 'pending' | 'sending' | 'acked' | 'rejected' | 'conflicts' | 'waiting'>;
  /** Already formatted "Synced …" text (time-dependent, so worked out by the caller). */
  syncedText: string;
}

/** FE-17: what the always-visible sync pill says. Pure, so the wording rules are unit-tested. */
export function syncPillState({ online, phase, authExpired, counts, syncedText }: SyncPillInput): { kind: SyncPillKind; text: string } {
  const waiting = counts.waiting;
  const problems = counts.rejected + counts.conflicts;
  if (authExpired || phase === 'expired') return { kind: 'expired', text: waiting ? `Sign in to send ${waiting}` : 'Sign in again' };
  if (problems) return { kind: 'problems', text: `${problems} to check` };
  if (!online || phase === 'offline') return { kind: 'offline', text: waiting ? `Offline · ${waiting} saved on phone` : 'Offline' };
  // "Sending N" only when N changes are really on their way (claimed). A cycle that is only pulling, or
  // confirming changes already sent ("acked"), says "Syncing" (Batch 3 fix: it used to say "Sending <waiting>").
  if (phase === 'syncing') return { kind: 'syncing', text: counts.sending ? `Sending ${counts.sending}…` : 'Syncing…' };
  if (waiting) return { kind: 'waiting', text: `${waiting} waiting` };
  return { kind: 'synced', text: syncedText };
}
