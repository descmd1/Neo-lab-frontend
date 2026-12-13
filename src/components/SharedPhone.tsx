'use client';
import { useEffect, useState } from 'react';
import { discardUnsent, heldForOthers, signOut, unsentSummary, type HeldGroup, type UnsentSummary } from '@/lib/auth/account';
import { useCan, useLive, useOnline, useSession } from '@/lib/hooks';
import { syncNow } from '@/lib/sync/engine';
import { Button, Sheet, useToast } from './ui';

/** FE-04.5: plain words for kinds of change. */
const KIND: Record<string, [string, string]> = {
  sale: ['sale', 'sales'], sale_void: ['undone sale', 'undone sales'], stock_in: ['delivery', 'deliveries'],
  spoilage: ['thrown-away item', 'thrown-away items'], adjustment: ['stock fix', 'stock fixes'], count: ['counted item', 'counted items'],
  'product.create': ['new product', 'new products'], 'product.update': ['product change', 'product changes'],
  'product.delete': ['deleted product', 'deleted products'], 'products.createMany': ['set of new products', 'sets of new products'], 'units.replace': ['units change', 'units changes'],
  'supplier.upsert': ['supplier change', 'supplier changes'], 'po.upsert': ['order change', 'order changes'],
  'audit.record': ['note about thrown-away changes', 'notes about thrown-away changes'],
};
export function describeKinds(byKind: Record<string, number>): string {
  return Object.entries(byKind).map(([k, n]) => `${n} ${(KIND[k] ?? ['change', 'changes'])[n === 1 ? 0 : 1]}`).join(', ');
}

/** Two-step confirmation used for every "throw away unsent changes" action. */
function DiscardConfirm({ total, whose, onConfirm, onCancel, busy }: { total: number; whose: string; onConfirm: () => void; onCancel: () => void; busy: boolean }) {
  const [understood, setUnderstood] = useState(false);
  return (
    <div className="space-y-3" data-testid="discard-confirm">
      <p className="rounded-xl bg-danger-100 p-3 text-sm text-danger-600">
        Other phones and reports will <b>never</b> include {whose} {total === 1 ? 'change' : `${total} changes`}. Stock on this phone will change back. This can&apos;t be undone.
        A note of what was thrown away is kept on this phone and sent to the shop.
      </p>
      <label className="flex min-h-tap items-center gap-3 text-sm">
        <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} className="h-5 w-5" data-testid="discard-understood" />
        I understand {total === 1 ? 'this change' : 'these changes'} will be lost
      </label>
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={onCancel} disabled={busy}>Keep them</Button>
        <Button variant="danger" className="flex-1" onClick={onConfirm} disabled={!understood || busy} data-testid="discard-confirm-button">
          Throw away {total} {total === 1 ? 'change' : 'changes'}
        </Button>
      </div>
    </div>
  );
}

/**
 * FE-04.5: changes on this phone made by someone else of this shop. They are held: never sent under the
 * current sign-in. Shows counts and kinds only. Owner/manager may throw them away (two steps, audited).
 */
export function HeldChangesBanner() {
  const held = useLive(() => heldForOthers()) ?? [];
  const canDiscard = useCan('deleteRecords');
  const toast = useToast();
  const [target, setTarget] = useState<HeldGroup | null>(null);
  const [busy, setBusy] = useState(false);
  if (!held.length) return null;
  return (
    <div className="space-y-2 border-b border-line bg-surface-sunk px-4 py-3 text-sm" data-testid="held-changes">
      {held.map((g) => (
        <div key={g.userId} className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1">
            <b>{g.total} {g.total === 1 ? 'change' : 'changes'} from {g.name}</b> {g.total === 1 ? 'is' : 'are'} waiting on this phone ({describeKinds(g.byKind)}).
            {' '}{g.total === 1 ? 'It' : 'They'}&apos;ll be sent when {g.name} signs in.
          </p>
          {canDiscard && <Button size="sm" variant="ghost" onClick={() => setTarget(g)} data-testid="held-discard">Throw away…</Button>}
        </div>
      ))}
      <Sheet open={!!target} onClose={() => setTarget(null)} title={`Throw away ${target?.name ?? ''}'s changes?`}>
        {target && (
          <DiscardConfirm total={target.total} whose={`${target.name}'s`} busy={busy} onCancel={() => setTarget(null)} onConfirm={async () => {
            setBusy(true);
            try {
              await discardUnsent({ ofUserId: target.userId, ofUserName: target.name });
              toast({ text: `${target.name}'s ${target.total} unsent changes were thrown away. A note was kept.` });
              setTarget(null);
            } catch (e) {
              toast({ text: (e as Error).message, tone: 'danger' });
            } finally { setBusy(false); }
          }} />
        )}
      </Sheet>
    </div>
  );
}

/** FE-05.4 + FE-04.5: sign out, with a choice when this person has unsent changes. */
export function SignOutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const session = useSession();
  const online = useOnline();
  const toast = useToast();
  const [summary, setSummary] = useState<UnsentSummary | null>(null);
  const [step, setStep] = useState<'choose' | 'discard'>('choose');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !session) return;
    setStep('choose');
    void unsentSummary(session.user.id).then(setSummary);
  }, [open, session]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast({ text: (e as Error).message, tone: 'danger' }); } finally { setBusy(false); }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Sign out">
      {!summary ? null : summary.total === 0 ? (
        <div className="space-y-3">
          <p className="text-sm text-ink-soft">Everything you did has reached the shop. Signing out removes the shop&apos;s data from this phone until someone signs in.</p>
          <Button block onClick={() => run(async () => { await signOut('none'); onClose(); })} disabled={busy} data-testid="signout-confirm">Sign out</Button>
        </div>
      ) : step === 'choose' ? (
        <div className="space-y-3" data-testid="signout-unsent">
          <p className="text-sm">
            <b>{summary.total} {summary.total === 1 ? 'change' : 'changes'} not sent yet</b>: {describeKinds(summary.byKind)}.
          </p>
          <Button block disabled={busy || !online} onClick={() => run(async () => { await syncNow(); setSummary(await unsentSummary(session!.user.id)); })} data-testid="signout-send">
            {online ? 'Send now (recommended)' : 'Send now (needs internet)'}
          </Button>
          <Button block variant="secondary" disabled={busy} onClick={() => run(async () => { await signOut('keep'); onClose(); })} data-testid="signout-keep">
            Sign out and keep them on this phone
          </Button>
          <p className="text-xs text-ink-soft">Kept changes are only sent when <b>you</b> sign in again on this phone. Nobody else can send them.</p>
          <Button block variant="ghost" className="text-danger-600" disabled={busy} onClick={() => setStep('discard')} data-testid="signout-discard">Throw them away…</Button>
        </div>
      ) : (
        <DiscardConfirm total={summary.total} whose="your" busy={busy} onCancel={() => setStep('choose')} onConfirm={() => run(async () => { await signOut('discard'); onClose(); })} />
      )}
    </Sheet>
  );
}
