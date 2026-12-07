import { describe, expect, it } from 'vitest';
import { syncPillState, type SyncPillInput } from '@/lib/sync/pill';

const NONE = { pending: 0, sending: 0, acked: 0, rejected: 0, conflicts: 0, waiting: 0 };
type Over = Partial<Omit<SyncPillInput, 'counts'>> & { counts?: Partial<SyncPillInput['counts']> };
const input = ({ counts: c, ...over }: Over = {}): SyncPillInput => {
  const counts = { ...NONE, ...c };
  counts.waiting = counts.pending + counts.sending + counts.acked;
  return { online: true, phase: 'idle', authExpired: false, syncedText: 'Synced', ...over, counts };
};

describe('sync pill wording (FE-17)', () => {
  // Batch 3 fix. Before: while syncing, the pill said "Sending <waiting>", counting changes that were only
  // queued or already sent and awaiting confirmation, e.g. "Sending 2" during a pull that sent nothing.
  it('AUD-PILL-01 says "Sending N" only for changes actually being sent; a pull or confirmation says "Syncing"', () => {
    expect(syncPillState(input({ phase: 'syncing', counts: { acked: 2 } })).text).toBe('Syncing…');
    expect(syncPillState(input({ phase: 'syncing', counts: { pending: 3 } })).text).toBe('Syncing…');
    expect(syncPillState(input({ phase: 'syncing', counts: { pending: 3, sending: 1, acked: 2 } })).text).toBe('Sending 1…');
    expect(syncPillState(input({ phase: 'syncing' })).text).toBe('Syncing…');
  });

  it('AUD-PILL-02 the other states keep their wording and order (expired > problems > offline > syncing > waiting > synced)', () => {
    expect(syncPillState(input({ authExpired: true, counts: { pending: 2 } }))).toEqual({ kind: 'expired', text: 'Sign in to send 2' });
    expect(syncPillState(input({ phase: 'expired' }))).toEqual({ kind: 'expired', text: 'Sign in again' });
    expect(syncPillState(input({ phase: 'syncing', counts: { rejected: 1, conflicts: 1 } }))).toEqual({ kind: 'problems', text: '2 to check' });
    expect(syncPillState(input({ online: false, counts: { pending: 2 } }))).toEqual({ kind: 'offline', text: 'Offline · 2 saved on phone' });
    expect(syncPillState(input({ phase: 'offline' }))).toEqual({ kind: 'offline', text: 'Offline' });
    expect(syncPillState(input({ counts: { pending: 1, acked: 1 } }))).toEqual({ kind: 'waiting', text: '2 waiting' });
    expect(syncPillState(input({ syncedText: 'Synced 2 min ago' }))).toEqual({ kind: 'synced', text: 'Synced 2 min ago' });
  });
});
