'use client';
import { clockSkewMessage } from '@/lib/sync/clock';
import { useClockSkew } from '@/lib/hooks';

/**
 * FE-17.1 (frontend part of DEF-012): tell people when the phone's clock is wrong, instead of
 * silently saving sales with misleading dates. Measured against the server's time on every sync.
 */
export function ClockSkewWarning({ compact }: { compact?: boolean }) {
  const skew = useClockSkew();
  const msg = clockSkewMessage(skew?.skewMs);
  if (!msg) return null;
  return (
    <div className={compact ? 'border-b border-warn-600/40 bg-warn-100 px-4 py-2.5 text-sm text-warn-600' : 'rounded-xl2 border border-warn-600/40 bg-warn-100 p-4 text-sm text-warn-600'} role="alert" data-testid="clock-skew-warning">
      <p className="font-semibold">{msg.title}</p>
      {!compact && <p className="mt-0.5">{msg.body}</p>}
      {compact && <p className="mt-0.5">Fix the date and time in the phone settings so sales are saved with the right time.</p>}
    </div>
  );
}
