'use client';
import { useSyncExternalStore, type ReactNode } from 'react';
import { dismissTip, isTipDismissed, onTipsChange, type TipId } from '@/lib/tips/tips';
import { useSession } from '@/lib/hooks';
import { Button } from './ui';

/** FE-19.2 (DEF-014): a short first-run tip, shown to each person until they dismiss it ("Got it"). */
export function FirstRunTip({ id, title, children }: { id: TipId; title: string; children: ReactNode }) {
  const me = useSession()?.user.id;
  // Before the session is known (and on the server) nothing shows, so a dismissed tip never flashes.
  const dismissed = useSyncExternalStore(onTipsChange, () => !me || isTipDismissed(me, id), () => true);
  if (dismissed || !me) return null;
  return (
    <aside className="mb-4 rounded-xl2 border border-brand-100 bg-brand-50 p-3.5 text-sm text-ink" role="note" aria-label={title} data-testid={`tip-${id}`}>
      <p className="font-semibold text-brand-700">{title}</p>
      <div className="mt-1 text-ink-soft">{children}</div>
      <div className="mt-2 text-right">
        <Button size="sm" variant="ghost" onClick={() => dismissTip(me, id)} data-testid={`tip-${id}-dismiss`}>Got it</Button>
      </div>
    </aside>
  );
}
