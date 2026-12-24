'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import type { CurrencyCode, ProductWithUnits } from '@/lib/api/contract';
import { Badge, Button, Card, Chip, ConfirmSheet, cx, EmptyState, inputCls, PageHeader, Skeleton, Stat, useToast } from '@/components/ui';
import { IconCheck, IconSearch } from '@/components/icons';
import { db, type CountLine, type CountSession } from '@/lib/db/local-db';
import { uuid } from '@/lib/domain/ids';
import { formatMoney } from '@/lib/domain/money';
import { baseUnit, formatInBestUnit, formatQty, parseQuantity, round4 } from '@/lib/domain/units';
import { relativeTime } from '@/lib/domain/dates';
import { useCan, useLive, useLocalView, useSession } from '@/lib/hooks';
import { submitCount } from '@/lib/sync/actions';
import { sendCountForReview } from '@/lib/counts/review';
import { CountReviews } from '@/components/CountReviews';
import type { LocalView } from '@/lib/sync/local-stock';
import { FirstRunTip } from '@/components/FirstRunTip';

/**
 * FE-13 Stock count. Fully offline: the session lives in IndexedDB and survives reloads.
 * Blind count — people type what they see; expected stock is only shown at review.
 * Each line is timestamped when counted, so sales during the count are handled correctly.
 */
export default function CountPage() {
  return <Suspense fallback={<Skeleton className="h-40" />}><CountInner /></Suspense>;
}

function CountInner() {
  const view = useLocalView();
  const me = useSession()?.user.id;
  // Counts belong to the person who started them (shared phones, FE-10.2).
  const active = useLive(async () => (await db().counts.where('status').equals('counting').toArray()).find((c) => c.userId === me) ?? null, [me]);
  const params = useSearchParams();
  const preselect = params.get('product');

  if (!view || active === undefined && !view) return <Skeleton className="h-40" />;
  if (active) return <ActiveCount session={active} view={view} />;
  return <StartCount view={view} preselect={preselect} />;
}

function StartCount({ view, preselect }: { view: LocalView; preselect: string | null }) {
  const session = useSession();
  const [scope, setScope] = useState<'full' | 'partial'>(preselect ? 'partial' : 'full');
  const [cats, setCats] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>(preselect ? [preselect] : []);
  const past = useLive(async () => (await db().counts.where('status').equals('submitted').reverse().sortBy('submittedAt')).filter((c) => c.userId === session?.user.id && !c.sentForReviewAt), [session?.user.id]);
  const categories = useMemo(() => [...new Set(view.products.map((p) => p.category))].sort(), [view]);

  const chosen = scope === 'full'
    ? view.products
    : view.products.filter((p) => cats.includes(p.category) || picked.includes(p.id));

  const start = async () => {
    const s: CountSession = {
      id: uuid(), scope, status: 'counting', startedAt: new Date().toISOString(), userId: session!.user.id,
      productIds: chosen.map((p) => p.id), lines: {},
      label: scope === 'full' ? 'Full count' : cats.length ? cats.join(', ') : `${chosen.length} item${chosen.length === 1 ? '' : 's'}`,
    };
    await db().counts.add(s);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Count stock" sub="Count what is on the shelf. Works with no internet." />
      <FirstRunTip id="count" title="How counting works">Count the whole shop or just some shelves. Type what you see for each item; you can stop and carry on later. At the end the phone shows any differences before stock is changed.</FirstRunTip>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {(['full', 'partial'] as const).map((s) => (
          <button key={s} onClick={() => setScope(s)} className={cx('rounded-xl2 border-2 p-4 text-left', scope === s ? 'border-brand-600 bg-brand-50' : 'border-line bg-white')} aria-pressed={scope === s}>
            <p className="font-bold">{s === 'full' ? 'Everything' : 'Some items'}</p>
            <p className="mt-0.5 text-sm text-ink-soft">{s === 'full' ? `All ${view.products.length} products` : 'Pick a shelf or a few items'}</p>
          </button>
        ))}
      </div>

      {scope === 'partial' && (
        <Card>
          <p className="mb-2 text-sm font-semibold">By shelf / category</p>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => <Chip key={c} active={cats.includes(c)} onClick={() => setCats((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))}>{c}</Chip>)}
          </div>
          <p className="mb-2 mt-4 text-sm font-semibold">Or single items</p>
          <div className="flex flex-wrap gap-2">
            {view.products.filter((p) => !cats.includes(p.category)).map((p) => (
              <Chip key={p.id} active={picked.includes(p.id)} onClick={() => setPicked((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id]))}>{p.name}</Chip>
            ))}
          </div>
        </Card>
      )}

      <Button size="lg" block disabled={!chosen.length} onClick={start} data-testid="start-count">
        Start counting {chosen.length} {chosen.length === 1 ? 'item' : 'items'}
      </Button>

      <CountReviews products={view.products} />

      {!!past?.length && (
        <section>
          <h2 className="mb-2 text-sm font-bold text-ink-soft">Earlier counts on this phone</h2>
          <ul className="divide-y divide-line rounded-xl2 border border-line bg-white">
            {past.slice(0, 5).map((s) => {
              const lines = Object.values(s.lines);
              const off = lines.filter((l) => Math.abs(l.countedBase - l.expectedBase) > 0.0001).length;
              return (
                <li key={s.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <div className="flex-1">
                    <p className="font-medium">{s.label}</p>
                    <p className="text-xs text-ink-faint">{relativeTime(s.submittedAt!)} · {lines.length} counted</p>
                  </div>
                  <Badge tone={off ? 'warn' : 'ok'}>{off ? `${off} different` : 'All matched'}</Badge>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function ActiveCount({ session, view }: { session: CountSession; view: LocalView }) {
  const [step, setStep] = useState<'count' | 'review' | 'done'>('count');
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<'todo' | 'done' | 'all'>('todo');
  const [confirmStop, setConfirmStop] = useState(false);
  const products = useMemo(() => session.productIds.map((id) => view.products.find((p) => p.id === id)).filter(Boolean) as ProductWithUnits[], [session, view]);
  const counted = Object.keys(session.lines).length;
  const pct = products.length ? Math.round((counted / products.length) * 100) : 0;

  const visible = products.filter((p) => {
    if (query && !p.name.toLowerCase().includes(query.toLowerCase())) return false;
    if (show === 'todo') return !session.lines[p.id];
    if (show === 'done') return !!session.lines[p.id];
    return true;
  });

  if (step === 'review' || step === 'done') return <Review session={session} products={products} view={view} done={step === 'done'} onBack={() => setStep('count')} onDone={() => setStep('done')} />;

  return (
    <div>
      <PageHeader title={session.label} sub={`Started ${relativeTime(session.startedAt)}`} action={
        <Button variant="ghost" size="sm" onClick={() => setConfirmStop(true)} data-testid="count-stop">Stop</Button>
      } />
      <ConfirmSheet open={confirmStop} title="Stop this count?" body="What you typed will be thrown away." confirmLabel="Stop the count" cancelLabel="Keep counting" testid="count-stop-confirm"
        onCancel={() => setConfirmStop(false)} onConfirm={async () => { setConfirmStop(false); await db().counts.update(session.id, { status: 'cancelled' }); }} />
      <div className="sticky top-[60px] lg:top-[72px] z-20 -mx-4 lg:-mx-8 lg:px-8 xl:-mx-10 xl:px-10 space-y-2 bg-surface px-4 pb-2 pt-1">
        <div>
          <div className="flex justify-between text-sm"><span className="font-semibold">{counted} of {products.length} counted</span><span className="text-ink-soft">{pct}%</span></div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-sunk"><div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${pct}%` }} /></div>
        </div>
        <label className="relative block">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" width={20} height={20} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an item" className={cx(inputCls, 'pl-10')} />
        </label>
        <div className="flex gap-2">
          <Chip active={show === 'todo'} onClick={() => setShow('todo')}>To count ({products.length - counted})</Chip>
          <Chip active={show === 'done'} onClick={() => setShow('done')}>Counted ({counted})</Chip>
          <Chip active={show === 'all'} onClick={() => setShow('all')}>All</Chip>
        </div>
      </div>

      <ul className="mt-2 grid gap-2 lg:grid-cols-2 lg:gap-3" data-testid="count-list">
        {visible.map((p) => <CountRow key={p.id} product={p} session={session} expectedBase={view.levels.get(p.id)?.qtyOnHandBase ?? 0} />)}
        {!visible.length && (
          <li><EmptyState title={show === 'todo' ? 'All counted' : 'Nothing here'} body={show === 'todo' ? 'Review the differences, then confirm.' : undefined} /></li>
        )}
      </ul>

      <div className="fixed inset-x-0 bottom-[60px] z-20 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:bottom-0 lg:left-64 lg:px-8 xl:px-10">
        <div className="mx-auto max-w-2xl lg:mr-0 lg:max-w-md">
          <Button block size="lg" disabled={!counted} onClick={() => setStep('review')} data-testid="review-count">Review {counted} counted</Button>
        </div>
      </div>
    </div>
  );
}


/** One product row. Bulk products get two boxes: e.g. [2] bags + [13] kg. */
function CountRow({ product, session, expectedBase }: { product: ProductWithUnits; session: CountSession; expectedBase: number }) {
  const base = baseUnit(product.units)!;
  const bulk = [...product.units].filter((u) => u.factor > 1).sort((a, b) => b.factor - a.factor)[0];
  const fields = bulk ? [bulk, base] : [base];
  const line = session.lines[product.id];
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries((line?.parts ?? []).map((x) => [x.unitId, x.text])));

  useEffect(() => {
    setTexts(Object.fromEntries((line?.parts ?? []).map((x) => [x.unitId, x.text])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line?.countedAt]);

  const save = async (next: Record<string, string>) => {
    setTexts(next);
    const parts = fields.map((u) => ({ unitId: u.id, text: next[u.id] ?? '' })).filter((x) => x.text.trim() !== '');
    const nums = parts.map((x) => ({ ...x, n: parseQuantity(x.text) }));
    const lines = { ...session.lines };
    if (!parts.length) delete lines[product.id];
    else if (nums.every((x) => x.n != null)) {
      const countedBase = round4(nums.reduce((t, x) => t + x.n! * product.units.find((u) => u.id === x.unitId)!.factor, 0));
      const l: CountLine = { productId: product.id, unitId: base.id, qty: countedBase, countedBase, countedAt: new Date().toISOString(), expectedBase, parts };
      lines[product.id] = l;
    } else return; // keep typing
    await db().counts.update(session.id, { lines });
  };

  return (
    <li className={cx('rounded-xl2 border bg-white p-3', line ? 'border-brand-500/50' : 'border-line')}>
      <div className="flex items-center gap-2">
        <p className="flex-1 font-semibold">{product.name}</p>
        {line && <span className="flex items-center gap-1 text-xs font-semibold text-brand-600"><IconCheck width={14} height={14} /> {formatInBestUnit(line.countedBase, product.units)}</span>}
      </div>
      <div className="mt-2 flex items-center gap-2">
        {fields.map((u, i) => (
          <div key={u.id} className="flex flex-1 items-center gap-1.5">
            {i > 0 && <span className="text-ink-faint">+</span>}
            <input
              inputMode="decimal"
              value={texts[u.id] ?? ''}
              onChange={(e) => void save({ ...texts, [u.id]: e.target.value })}
              placeholder="0"
              className={cx(inputCls, 'w-full text-center text-lg font-semibold tabular-nums', texts[u.id] && parseQuantity(texts[u.id]) == null && 'border-danger-600')}
              aria-label={`${product.name} — number of ${u.name}`}
            />
            <span className="shrink-0 text-sm text-ink-soft">{u.name}</span>
          </div>
        ))}
      </div>
    </li>
  );
}

function Review({ session, products, view, done, onBack, onDone }: { session: CountSession; products: ProductWithUnits[]; view: LocalView; done: boolean; onBack: () => void; onDone: () => void }) {
  const toast = useToast();
  const canCost = useCan('viewCost');
  const canSubmit = useCan('submitCount');
  const canRequest = useCan('requestCountReview');
  const [sent, setSent] = useState(false);
  const currency: CurrencyCode = useSession()?.business.currency ?? 'NGN';
  const [busy, setBusy] = useState(false);
  const lines = Object.values(session.lines);

  const rows = lines.map((l) => {
    const p = products.find((x) => x.id === l.productId)!;
    const diff = round4(l.countedBase - l.expectedBase);
    const cost = view.levels.get(l.productId)?.lastCostPerBaseMinor;
    return { l, p, diff, value: cost != null ? Math.round(diff * cost) : undefined };
  }).filter((r) => r.p).sort((a, b) => Math.abs(b.value ?? b.diff) - Math.abs(a.value ?? a.diff));
  const different = rows.filter((r) => Math.abs(r.diff) > 0.0001);
  const missing = rows.filter((r) => r.diff < 0).reduce((t, r) => t + (r.value ?? 0), 0);
  const extra = rows.filter((r) => r.diff > 0).reduce((t, r) => t + (r.value ?? 0), 0);
  const uncounted = products.length - lines.length;

  const confirm = async () => {
    setBusy(true);
    const n = await submitCount(session);
    toast({ text: `Count saved for ${n} items. Stock updated.` });
    onDone();
  };

  // DEF-028: attendants send their count for an owner or manager to confirm. Queued under the counter; stock unchanged.
  const sendForReview = async () => {
    setBusy(true);
    try {
      await sendCountForReview(session.id);
      setSent(true);
      toast({ text: 'Count sent for review. An owner or admin will confirm it.' });
      onDone();
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'danger' });
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 lg:max-w-4xl">
      <PageHeader title={done ? (sent ? 'Count sent for review' : 'Count saved') : 'Check the differences'} sub={session.label} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <Stat label="Counted" value={lines.length} sub={uncounted ? `${uncounted} not counted — left as they are` : 'Every item'} />
        <Stat label="Different" value={different.length} tone={different.length ? 'warn' : undefined} sub={`${lines.length - different.length} matched`} />
        {canCost && <Stat label="Missing" value={formatMoney(-missing, currency)} tone={missing < 0 ? 'danger' : undefined} sub="at cost price" />}
        {canCost && <Stat label="Extra found" value={formatMoney(extra, currency)} sub="at cost price" />}
      </div>

      <div className="overflow-hidden rounded-xl2 border border-line bg-white" data-testid="variance-table">
        <table className="w-full text-sm">
          <thead className="bg-surface-sunk text-left text-xs uppercase tracking-wide text-ink-faint">
            <tr><th className="px-3 py-2 font-semibold">Item</th><th className="px-2 py-2 text-right font-semibold">Expected</th><th className="px-2 py-2 text-right font-semibold">Counted</th><th className="px-3 py-2 text-right font-semibold">Difference</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map(({ l, p, diff, value }) => {
              const bu = baseUnit(p.units)!;
              return (
                <tr key={p.id}>
                  <td className="px-3 py-2.5 font-medium">{p.name}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums text-ink-soft">{formatQty(l.expectedBase)}</td>
                  <td className="px-2 py-2.5 text-right tabular-nums">{formatQty(l.countedBase)} <span className="text-ink-faint">{bu.name}</span></td>
                  <td className={cx('px-3 py-2.5 text-right tabular-nums font-semibold', diff < 0 ? 'text-danger-600' : diff > 0 ? 'text-ok-600' : 'text-ink-faint')}>
                    {diff === 0 ? '—' : `${diff > 0 ? '+' : ''}${formatQty(diff)}`}
                    {canCost && value != null && diff !== 0 && <span className="block text-xs font-medium">{formatMoney(value, currency)}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {done ? (
        <Link href="/" className="block"><Button block size="lg">Done</Button></Link>
      ) : (
        <div className="flex gap-3">
          <Button variant="secondary" size="lg" onClick={onBack} className="flex-1">Keep counting</Button>
          {canSubmit
            ? <Button size="lg" onClick={confirm} disabled={busy} className="flex-[2]" data-testid="confirm-count">Confirm count</Button>
            : <Button size="lg" onClick={sendForReview} disabled={busy || !canRequest} className="flex-[2]" data-testid="send-for-review">Send for review</Button>}
        </div>
      )}
      {!done && !canSubmit && <p className="text-center text-sm font-medium text-warn-600">Only an owner or admin can confirm a count. Send it for review: it is sent under your name, and stock changes only when they confirm it.</p>}
      {done && sent && <p className="text-center text-sm text-ink-soft" data-testid="sent-for-review-note">It is sent the next time this phone is online. You can follow it under “Counts sent for review”.</p>}
      {!done && canSubmit && <p className="text-center text-xs text-ink-faint">Confirming sets stock to what you counted. Sales made after you counted an item still count.</p>}
    </div>
  );
}
