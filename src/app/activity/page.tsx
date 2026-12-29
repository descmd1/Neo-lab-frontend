'use client';
import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { api } from '@/lib/api';
import type { ActivityEntry, ActivityKind, CurrencyCode } from '@/lib/api/contract';
import {
  ACTIVITY_KIND_LABEL, ACTIVITY_KINDS, ActivityFeed, activityValue, formatActivityTime, type ActivityFilters, type FeedError,
} from '@/lib/activity/feed';
import { formatMoney } from '@/lib/domain/money';
import { formatQty } from '@/lib/domain/units';
import { localActivity, type DiscardActivityEntry, type LocalActivityEntry } from '@/lib/activity/local';
import { describeKinds } from '@/components/SharedPhone';
import { Badge, Button, Card, EmptyState, Field, inputCls, PageHeader, Skeleton } from '@/components/ui';
import { db } from '@/lib/db/local-db';
import { FEATURES } from '@/lib/features';
import { useCan, useLive, useLocalView, useOnline, useSession } from '@/lib/hooks';

/**
 * FE-18.1 Activity log (DEF-007). The shop's activity from GET /activity (pending backend; demo backend now):
 * newest first, "Load more", filters for product, person and type. Each entry: who, what, the product, how much
 * and when, exactly as the shop sent it. Money only for people whose effective permissions include cost.view.
 * The shop's list needs internet; nothing from it is saved on the phone.
 * FE-18.3: above it, "On this phone, not sent yet" (outbox changes the shop doesn't have yet) and "Thrown away on
 * this phone" (shared-phone discard records). These come from the phone, so they show offline too; the same filters
 * and money rule apply (src/lib/activity/local.ts).
 */
export default function ActivityPage() {
  const s = useSession();
  // Reachable only by typing the address or from an old bookmark.
  if (!FEATURES.activity) return <><PageHeader title="Activity" back="/more/" /><EmptyState title="Not available yet" body="This screen is not ready for your shop yet." /></>;
  // A change of person, shop or role (the FE-10.2 boundary) starts from nothing: no entries, filters or names carried over.
  return <ActivityScreen key={s ? `${s.user.id}:${s.business.id}:${s.user.role}` : 'none'} />;
}

function ActivityScreen() {
  const session = useSession();
  const online = useOnline();
  const canViewCost = useCan('viewCost');
  const canSeeOthersDetails = useCan('deleteRecords');
  const view = useLocalView();
  const currency: CurrencyCode = session?.business.currency ?? 'NGN';

  const feed = useMemo(() => new ActivityFeed((q) => api().getActivity(q)), []);
  const s = useSyncExternalStore(feed.subscribe, feed.get, feed.get);

  // First page on open.
  useEffect(() => { void feed.reload(); }, [feed]);
  // Back online after a failed load: try again by itself.
  const wasOnline = useRef(online);
  useEffect(() => {
    if (online && !wasOnline.current && (feed.get().status === 'error' || feed.get().more === 'error')) void feed.retry();
    wasOnline.current = online;
  }, [online, feed]);

  // FE-18.3: the phone's own records, live (they change as changes are sent or thrown away).
  const phone = useLive(async () => {
    const d = db();
    const [outbox, deviceAudit, users] = await Promise.all([d.outbox.toArray(), d.deviceAudit.toArray(), d.users.toArray()]);
    return { outbox, deviceAudit, names: new Map(users.map((u) => [u.id, u.name])) };
  });
  const local = useMemo(() => {
    if (!session || !phone) return { unsent: [], discards: [] };
    return localActivity({
      me: { userId: session.user.id, userName: session.user.name, businessId: session.business.id },
      outbox: phone.outbox, deviceAudit: phone.deviceAudit, names: phone.names,
      products: view?.products ?? [], state: view?.state,
      canViewCost, canSeeOthersDetails, filters: s.filters, serverIds: new Set(s.entries.map((e) => e.id)),
    });
  }, [session, phone, view, canViewCost, canSeeOthersDetails, s.filters, s.entries]);

  const products = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of view?.products ?? []) m.set(p.id, p.name);
    for (const e of s.entries) if (e.productId && e.productName && !m.has(e.productId)) m.set(e.productId, e.productName);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [view, s.entries]);
  const people = useMemo(() => {
    const m = new Map(s.people);
    for (const e of [...local.unsent, ...local.discards]) if (!m.has(e.userId)) m.set(e.userId, e.userName);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [s.people, local]);

  const setFilter = (patch: Partial<ActivityFilters>) => { void feed.setFilters({ ...s.filters, ...patch }); };
  const filtered = !!(s.filters.productId || s.filters.userId || s.filters.type);

  return (
    <div className="space-y-4 lg:max-w-3xl">
      <PageHeader title="Activity" back="/more/" sub="Who did what in the shop, newest first."
        action={<Button size="sm" variant="secondary" onClick={() => void feed.reload()} disabled={!online || s.status === 'loading'} data-testid="activity-refresh">Refresh</Button>} />

      <Card>
        <div className="grid gap-3 sm:grid-cols-3" data-testid="activity-filters">
          <Field label="Product">
            <select className={inputCls} value={s.filters.productId ?? ''} disabled={!online} onChange={(e) => setFilter({ productId: e.target.value || undefined })} data-testid="activity-filter-product">
              <option value="">All products</option>
              {products.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </Field>
          <Field label="Person">
            <select className={inputCls} value={s.filters.userId ?? ''} disabled={!online} onChange={(e) => setFilter({ userId: e.target.value || undefined })} data-testid="activity-filter-person">
              <option value="">Everyone</option>
              {people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </Field>
          <Field label="Type">
            <select className={inputCls} value={s.filters.type ?? ''} disabled={!online} onChange={(e) => setFilter({ type: (e.target.value || undefined) as ActivityKind | undefined })} data-testid="activity-filter-type">
              <option value="">All types</option>
              {ACTIVITY_KINDS.map((k) => <option key={k} value={k}>{ACTIVITY_KIND_LABEL[k]}</option>)}
            </select>
          </Field>
        </div>
        {filtered && <Button className="mt-3" size="sm" variant="ghost" disabled={!online} onClick={() => void feed.setFilters({})} data-testid="activity-clear-filters">Clear filters</Button>}
      </Card>

      <OnThisPhone unsent={local.unsent} discards={local.discards} canViewCost={canViewCost} currency={currency} timeZone={session?.timezone} />

      {!online && s.status === 'ready' && (
        <p className="rounded-xl bg-warn-100 px-3 py-2 text-sm text-warn-600" role="status" data-testid="activity-offline-banner">
          You&apos;re offline. These are the entries loaded before; filters and older entries need internet.
        </p>
      )}

      {s.status === 'loading' ? (
        <div className="space-y-2" data-testid="activity-loading" aria-busy="true" aria-label="Loading activity">
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20" />)}
        </div>
      ) : s.status === 'error' ? (
        <LoadError error={s.error!} online={online} onRetry={() => void feed.retry()} testid="activity-error" />
      ) : s.entries.length === 0 ? (
        <div data-testid="activity-empty">
          {filtered
            ? <EmptyState title="Nothing matches these filters" body="Try another product, person or type." action={<Button variant="secondary" onClick={() => void feed.setFilters({})}>Clear filters</Button>} />
            : <EmptyState title="No activity yet" body="Sales, deliveries, counts and other changes appear here once they reach the shop." />}
        </div>
      ) : (
        <>
          <Card className="p-0">
            <ul className="divide-y divide-line" data-testid="activity-list">
              {s.entries.map((e) => <EntryRow key={e.id} e={e} canViewCost={canViewCost} currency={currency} timeZone={session?.timezone} />)}
            </ul>
          </Card>
          {s.more === 'error' ? (
            <LoadError error={s.moreError!} online={online} onRetry={() => void feed.retry()} testid="activity-more-error" compact />
          ) : s.next ? (
            <Button block variant="secondary" onClick={() => void feed.loadMore()} disabled={s.more === 'loading' || !online} data-testid="activity-load-more">
              {s.more === 'loading' ? 'Loading…' : 'Load more'}
            </Button>
          ) : (
            <p className="text-center text-sm text-ink-soft" data-testid="activity-end">That&apos;s everything{filtered ? ' for these filters' : ''}.</p>
          )}
        </>
      )}
    </div>
  );
}

const STATUS_TEXT: Record<LocalActivityEntry['status'], { text: string; tone: 'neutral' | 'warn' | 'danger' }> = {
  waiting: { text: 'Waiting', tone: 'neutral' }, sending: { text: 'Sending', tone: 'warn' }, refused: { text: 'Not accepted', tone: 'danger' },
};

/** FE-18.3: what exists only on this phone. Hidden when there is nothing (like the alerts sections). */
function OnThisPhone({ unsent, discards, canViewCost, currency, timeZone }: { unsent: LocalActivityEntry[]; discards: DiscardActivityEntry[]; canViewCost: boolean; currency: CurrencyCode; timeZone?: string }) {
  if (!unsent.length && !discards.length) return null;
  return (
    <section className="space-y-3" data-testid="activity-local">
      {unsent.length > 0 && (
        <div>
          <h2 className="mb-1 flex items-center gap-2 font-bold">On this phone, not sent yet <Badge tone="warn">{unsent.length}</Badge></h2>
          <p className="mb-2 text-sm text-ink-soft">The shop doesn&apos;t have these yet, so they are not in the list below.</p>
          <Card className="p-0">
            <ul className="divide-y divide-line" data-testid="activity-unsent">
              {unsent.map((e) => (
                <EntryRow key={e.id} e={e} canViewCost={canViewCost} currency={currency} timeZone={timeZone} testid="activity-unsent-entry"
                  extra={<>
                    <Badge tone={STATUS_TEXT[e.status].tone}><span data-testid="activity-status">{STATUS_TEXT[e.status].text}</span></Badge>
                    {e.held && <span data-testid="activity-held">Held until {e.userName} signs in on this phone</span>}
                  </>} />
              ))}
            </ul>
          </Card>
        </div>
      )}
      {discards.length > 0 && (
        <div>
          <h2 className="mb-2 font-bold">Thrown away on this phone</h2>
          <Card className="p-0">
            <ul className="divide-y divide-line" data-testid="activity-discards">
              {discards.map((e) => (
                <EntryRow key={e.id} e={e} canViewCost={false} currency={currency} timeZone={timeZone} testid="activity-discard-entry"
                  extra={<>
                    <span data-testid="activity-discard-kinds">{describeKinds(e.counts)}</span>
                    {e.notSentYet && <Badge tone="neutral">Note not sent to the shop yet</Badge>}
                    {e.items && e.items.length > 0 && (
                      <ul className="mt-1 w-full list-disc pl-5" data-testid="activity-discard-items">
                        {e.items.map((i, n) => (
                          <li key={n}>{[i.productName, i.qty != null ? `${formatQty(i.qty)}${i.unitName ? ` ${i.unitName}` : ''}` : undefined].filter(Boolean).join(' · ') || i.kind}</li>
                        ))}
                      </ul>
                    )}
                  </>} />
              ))}
            </ul>
          </Card>
        </div>
      )}
    </section>
  );
}

function EntryRow({ e, canViewCost, currency, timeZone, extra, testid = 'activity-entry' }: { e: ActivityEntry; canViewCost: boolean; currency: CurrencyCode; timeZone?: string; extra?: ReactNode; testid?: string }) {
  const value = activityValue(e, canViewCost);
  return (
    <li className="px-4 py-3 text-sm" data-testid={testid} data-kind={e.kind} data-id={e.id}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate font-semibold" data-testid="activity-actor">{e.userName}</span>
        <time className="shrink-0 text-xs text-ink-soft" dateTime={e.at} data-testid="activity-time">{formatActivityTime(e.at, timeZone)}</time>
      </div>
      <p className="mt-0.5" data-testid="activity-summary">{e.summary}</p>
      {(e.productName || e.qty != null || value || e.countedBy) && (
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-ink-soft">
          {e.productName && <span data-testid="activity-product">{e.productName}</span>}
          {e.qty != null && <span className="tabular-nums" data-testid="activity-qty">{formatQty(e.qty)}{e.unitName ? ` ${e.unitName}` : ''}</span>}
          {e.countedBy && <span data-testid="activity-counted-by">Counted by {e.countedBy.name}</span>}
          {value && <span className="font-semibold text-ink tabular-nums" data-testid="activity-value">{value.label}: {formatMoney(value.minor, currency)}</span>}
        </div>
      )}
      {extra && <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">{extra}</div>}
    </li>
  );
}

function LoadError({ error, online, onRetry, testid, compact }: { error: FeedError; online: boolean; onRetry: () => void; testid: string; compact?: boolean }) {
  const offline = error.kind === 'network' && !online;
  const title = offline ? "You're offline" : error.kind === 'network' ? "The shop couldn't be reached" : "Activity couldn't be loaded";
  const body = offline
    ? 'Activity comes from the shop, so it needs internet. It loads again by itself when you are back online.'
    : error.kind === 'network' ? 'Check the connection and try again.' : error.message;
  const retry = <Button variant="secondary" onClick={onRetry} disabled={offline} data-testid={`${testid}-retry`}>Try again</Button>;
  return (
    <div data-testid={testid} data-reason={offline ? 'offline' : error.kind} role="alert">
      {compact
        ? <div className="flex items-center gap-3 rounded-xl bg-warn-100 px-3 py-2 text-sm text-warn-600"><span className="flex-1"><b>{title}.</b> {body}</span>{retry}</div>
        : <EmptyState title={title} body={body} action={retry} />}
    </div>
  );
}
