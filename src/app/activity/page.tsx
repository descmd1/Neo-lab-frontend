'use client';
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { api } from '@/lib/api';
import type { ActivityEntry, ActivityKind, CurrencyCode } from '@/lib/api/contract';
import {
  ACTIVITY_KIND_LABEL, ACTIVITY_KINDS, ActivityFeed, activityValue, formatActivityTime, type ActivityFilters, type FeedError,
} from '@/lib/activity/feed';
import { formatMoney } from '@/lib/domain/money';
import { formatQty } from '@/lib/domain/units';
import { Button, Card, EmptyState, Field, inputCls, PageHeader, Skeleton } from '@/components/ui';
import { useCan, useLocalView, useOnline, useSession } from '@/lib/hooks';

/**
 * FE-18.1 Activity log (DEF-007). The shop's activity from GET /activity (pending backend; demo backend now):
 * newest first, "Load more", filters for product, person and type. Each entry: who, what, the product, how much
 * and when, exactly as the shop sent it. Money only for people whose effective permissions include cost.view.
 * Activity comes from the shop, so it needs internet; nothing is saved on the phone (the phone's own unsent
 * changes are FE-18.3, not here).
 */
export default function ActivityPage() {
  const s = useSession();
  // A change of person, shop or role (the FE-10.2 boundary) starts from nothing: no entries, filters or names carried over.
  return <ActivityScreen key={s ? `${s.user.id}:${s.business.id}:${s.user.role}` : 'none'} />;
}

function ActivityScreen() {
  const session = useSession();
  const online = useOnline();
  const canViewCost = useCan('viewCost');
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

  const products = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of view?.products ?? []) m.set(p.id, p.name);
    for (const e of s.entries) if (e.productId && e.productName && !m.has(e.productId)) m.set(e.productId, e.productName);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [view, s.entries]);
  const people = useMemo(() => [...s.people].sort((a, b) => a[1].localeCompare(b[1])), [s.people]);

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

function EntryRow({ e, canViewCost, currency, timeZone }: { e: ActivityEntry; canViewCost: boolean; currency: CurrencyCode; timeZone?: string }) {
  const value = activityValue(e, canViewCost);
  return (
    <li className="px-4 py-3 text-sm" data-testid="activity-entry" data-kind={e.kind} data-id={e.id}>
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
