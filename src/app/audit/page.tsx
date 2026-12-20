'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { ApiError, type AuditCategory, type AuditEntry } from '@/lib/api/contract';
import { formatActivityTime } from '@/lib/activity/feed';
import { AUDIT_FILTERS, describeAudit } from '@/lib/domain/audit';
import { Badge, Button, Card, Chip, EmptyState, PageHeader, Skeleton } from '@/components/ui';
import { useCan, useLocalView, useOnline, useSession } from '@/lib/hooks';

const PAGE_SIZE = 30;

/**
 * Audit log: who signed in, who added or changed staff and products, who decided stock counts, and what
 * the server refused. Read from GET /audit (owner and admin only); nothing is saved on the phone.
 */
export default function AuditPage() {
  const s = useSession();
  const canSee = useCan('viewReports');
  if (!canSee) return <div><PageHeader title="Audit log" /><EmptyState title="The audit log is for owners and admins" body="Ask the shop owner if you need to check who did what." /></div>;
  // A change of person or shop starts from nothing.
  return <AuditScreen key={s ? `${s.user.id}:${s.business.id}` : 'none'} />;
}

type Status = 'loading' | 'ready' | 'error';

function errorText(e: unknown, online: boolean): string {
  if (!online) return 'You are offline. The audit log needs internet.';
  if (e instanceof ApiError && e.status === 403) return 'Only owners and admins can see the audit log.';
  return 'The audit log could not be loaded. Try again in a moment.';
}

function AuditScreen() {
  const session = useSession();
  const online = useOnline();
  const view = useLocalView();
  const [category, setCategory] = useState<AuditCategory | undefined>(undefined);
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<Status>('loading');
  const [more, setMore] = useState<'idle' | 'loading' | 'error'>('idle');
  const [error, setError] = useState('');

  const load = useCallback(async (cat: AuditCategory | undefined) => {
    setStatus('loading'); setError('');
    try {
      const res = await api().listAudit({ page: 1, pageSize: PAGE_SIZE, category: cat });
      setEntries(res.entries); setPage(1); setTotal(res.total); setStatus('ready');
    } catch (e) {
      setError(errorText(e, navigator.onLine)); setStatus('error');
    }
  }, []);

  useEffect(() => { void load(category); }, [load, category]);

  const loadMore = async () => {
    setMore('loading');
    try {
      const res = await api().listAudit({ page: page + 1, pageSize: PAGE_SIZE, category });
      const seen = new Set(entries.map((e) => e.id));
      setEntries([...entries, ...res.entries.filter((e) => !seen.has(e.id))]);
      setPage(page + 1); setTotal(res.total); setMore('idle');
    } catch {
      setMore('error');
    }
  };

  const productName = useMemo(() => {
    const m = new Map((view?.products ?? []).map((p) => [p.id, p.name]));
    return (id: string) => m.get(id);
  }, [view]);

  return (
    <div className="space-y-4">
      <PageHeader title="Audit log" sub="Sign-ins, staff changes, product edits and stock decisions, newest first." />

      <div className="flex flex-wrap gap-2" role="group" aria-label="Show" data-testid="audit-filters">
        {AUDIT_FILTERS.map((f) => (
          <Chip key={f.label} active={category === f.category} onClick={() => setCategory(f.category)}>{f.label}</Chip>
        ))}
      </div>

      {status === 'loading' && (
        <div className="space-y-2" aria-busy="true" aria-label="Loading the audit log">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16" />)}
        </div>
      )}

      {status === 'error' && (
        <EmptyState title="Could not load the audit log" body={error}
          action={<Button variant="secondary" onClick={() => void load(category)} disabled={!online}>Try again</Button>} />
      )}

      {status === 'ready' && entries.length === 0 && (
        <EmptyState title={category ? 'Nothing of this kind yet' : 'Nothing recorded yet'}
          body="Entries appear here as people sign in and make changes." />
      )}

      {status === 'ready' && entries.length > 0 && (
        <>
          <Card className="p-0">
            <ul className="divide-y divide-line" data-testid="audit-list">
              {entries.map((e) => {
                const line = describeAudit(e, productName);
                const denied = e.outcome === 'denied' || e.action === 'auth.sign_in_failed';
                return (
                  <li key={e.id} className={denied ? 'bg-danger-100/40 px-4 py-3' : 'px-4 py-3'} data-testid="audit-entry">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium">{line.title}</p>
                        {line.detail && <p className="text-sm text-ink-soft">{line.detail}</p>}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-xs text-ink-soft">{formatActivityTime(e.at, session?.timezone)}</p>
                        {denied && <Badge tone="danger" className="mt-1">{e.outcome === 'denied' ? 'Refused' : 'Failed'}</Badge>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
          <p className="text-center text-sm text-ink-soft">Showing {entries.length} of {total}</p>
          {entries.length < total && (
            <div className="text-center">
              <Button variant="secondary" onClick={() => void loadMore()} disabled={more === 'loading' || !online} data-testid="audit-more">
                {more === 'loading' ? 'Loading…' : more === 'error' ? 'Try again' : 'Load more'}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
