'use client';
import { useCallback, useEffect, useState } from 'react';
import type { CsvExportKind, CurrencyCode, ReportQuery, ReportSummary } from '@/lib/api/contract';
import { NetworkError } from '@/lib/api/contract';
import { api } from '@/lib/api';
import { Badge, Button, Card, Chip, cx, EmptyState, PageHeader, Skeleton, Stat, useToast } from '@/components/ui';
import { IconDownload } from '@/components/icons';
import { addDays, localDate, relativeTime, weekStart } from '@/lib/domain/dates';
import { reportFigures, type ReportFigures } from '@/lib/domain/report-figures';
import { formatMoney } from '@/lib/domain/money';
import { formatQty } from '@/lib/domain/units';
import { kvGet, kvSet } from '@/lib/db/local-db';
import { useCan, useOnline, useSession } from '@/lib/hooks';

/**
 * FE-16 Reports & weekly summary. Plain words, no accounting jargon (PRD):
 *   gross margin → "Profit on goods sold", COGS → "What the goods cost you".
 * Online: fetched from GET /reports/summary. Offline: last copy from IndexedDB, clearly dated.
 */

type Period = 'this-week' | 'last-week' | 'last-30';
function range(p: Period): ReportQuery {
  const today = localDate();
  if (p === 'this-week') return { from: weekStart(today), to: today };
  if (p === 'last-week') { const s = addDays(weekStart(today), -7); return { from: s, to: addDays(s, 6) }; }
  return { from: addDays(today, -29), to: today };
}
const LABEL: Record<Period, string> = { 'this-week': 'This week', 'last-week': 'Last week', 'last-30': 'Last 30 days' };
const REASON: Record<string, string> = { expired: 'Went past expiry', spoiled: 'Went bad', damaged: 'Damaged', pests: 'Pests / rats', theft: 'Stolen / missing', other: 'Other' };

export default function ReportsPage() {
  const canSee = useCan('viewReports');
  if (!canSee) return <div><PageHeader title="Reports" /><EmptyState title="Reports are for owners and managers" body="Ask the shop owner if you need to see sales figures." /></div>;
  return <Reports />;
}

function Reports() {
  const toast = useToast();
  const online = useOnline();
  const currency: CurrencyCode = useSession()?.business.currency ?? 'NGN';
  const [period, setPeriod] = useState<Period>('this-week');
  const [report, setReport] = useState<ReportSummary | null>(null);
  const [stale, setStale] = useState(false);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState<CsvExportKind | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const key = `report:${period}`;
    try {
      const r = await api().getReportSummary(range(period));
      setReport(r); setStale(false);
      await kvSet(key, r);
    } catch (e) {
      const cached = await kvGet<ReportSummary>(key);
      setReport(cached ?? null); setStale(true);
      if (!(e instanceof NetworkError)) toast({ text: (e as Error).message, tone: 'danger' });
    } finally {
      setLoading(false);
    }
  }, [period, toast]);

  useEffect(() => { void load(); }, [load, online]);

  const download = async (kind: CsvExportKind) => {
    setDownloading(kind);
    try {
      const q = range(period);
      const blob = await api().exportCsv(kind, q);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${kind === 'stock' ? 'stock-list' : kind === 'sales' ? 'sales' : 'summary'}-${q.from}-to-${q.to}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      toast({ text: e instanceof NetworkError ? 'Downloads need internet. Try again when you are online.' : (e as Error).message, tone: 'danger' });
    } finally {
      setDownloading(null);
    }
  };

  const r = report;
  const f = r && reportFigures(r);
  const money = (minor?: number) => (minor == null ? '–' : formatMoney(minor, currency, { compact: true }));
  const maxDay = Math.max(1, ...(r?.daily.map((d) => d.salesMinor) ?? [1]));
  const maxWaste = Math.max(1, ...(r?.wasteByReason.map((w) => w.valueMinor) ?? [1]));

  return (
    <div className="space-y-4">
      <PageHeader title="Reports" sub={r ? `${fmtDate(r.from)} – ${fmtDate(r.to)}` : undefined} />
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:px-0">
        {(Object.keys(LABEL) as Period[]).map((p) => <Chip key={p} active={period === p} onClick={() => setPeriod(p)}>{LABEL[p]}</Chip>)}
      </div>

      {stale && r && <p className="rounded-xl bg-warn-100 px-3 py-2 text-sm text-warn-600">You are offline. Showing figures from {relativeTime(r.generatedAt)}.</p>}

      {loading && !r ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : !r || !f ? (
        <EmptyState title="No figures yet" body="Reports need internet the first time. Connect and try again." action={<Button variant="secondary" onClick={load}>Try again</Button>} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4" data-testid="report-stats">
            <Stat label="Sales" value={formatMoney(r.salesMinor, currency, { compact: true })} sub={`${r.salesCount} sales`} />
            <Stat label="Profit on goods sold" value={money(f.profitMinor)} sub={profitNote(f)} />
            <Stat label="Thrown away" value={money(r.wasteValueMinor)} tone={(r.wasteValueMinor ?? 0) > 0 ? 'danger' : undefined} sub="spoiled, damaged, expired — at cost" />
            <Stat label="Stock on shelves" value={money(f.stockMinor)} sub={f.stockPartly ? 'what it cost you · some stock has no cost recorded, so it is left out' : 'what it cost you'} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
          <Card className="lg:col-span-2">
            <h2 className="font-bold lg:text-lg">Sales by day</h2>
            <div className="mt-3 flex h-32 items-end gap-1 lg:mt-5 lg:h-56 lg:gap-2" role="img" aria-label="Sales by day bar chart">
              {r.daily.map((d) => (
                <div key={d.date} className="flex h-full flex-1 flex-col items-center justify-end">
                  <div className="w-full max-w-[72px] rounded-t-md bg-brand-500 transition hover:bg-brand-600" style={{ height: `${Math.max(2, (d.salesMinor / maxDay) * 100)}%` }} title={`${fmtDate(d.date)}: ${formatMoney(d.salesMinor, currency)}`} />
                </div>
              ))}
            </div>
            <div className="mt-1 flex gap-1 text-[10px] text-ink-faint">
              {r.daily.map((d, i) => <span key={d.date} className="flex-1 text-center">{r.daily.length <= 7 ? dayName(d.date) : i % 5 === 0 ? d.date.slice(8) : ''}</span>)}
            </div>
          </Card>

          <Card className="p-0">
            <h2 className="px-4 pt-3 font-bold lg:px-5 lg:pt-4 lg:text-lg">Best sellers</h2>
            <ol className="divide-y divide-line">
              {r.topSellers.map((t, i) => (
                <li key={t.productId} className="flex items-center gap-3 px-4 py-2.5 text-sm lg:px-5 lg:py-3">
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">{i + 1}</span>
                  <span className="flex-1 truncate font-medium">{t.name}</span>
                  <span className="text-ink-soft">{formatQty(t.qtyBase)} {t.baseUnitName}</span>
                  <span className="w-20 text-right font-semibold tabular-nums">{formatMoney(t.salesMinor, currency, { compact: true })}</span>
                </li>
              ))}
              {!r.topSellers.length && <li className="px-4 py-3 text-sm text-ink-soft">No sales in this period.</li>}
            </ol>
          </Card>

          <Card className="p-0">
            <div className="flex items-center justify-between px-4 pt-3"><h2 className="font-bold">To reorder</h2><Badge tone={r.reorder.length ? 'danger' : 'ok'}>{r.reorder.length}</Badge></div>
            <ul className="divide-y divide-line">
              {r.reorder.map((x) => (
                <li key={x.productId} className="flex items-center gap-3 px-4 py-2.5 text-sm lg:px-5 lg:py-3">
                  <span className="flex-1 truncate font-medium">{x.name}</span>
                  <span className={cx('tabular-nums', x.onHandBase <= 0 ? 'font-semibold text-danger-600' : 'text-ink-soft')}>{formatQty(x.onHandBase)} / {formatQty(x.reorderLevelBase)} {x.baseUnitName}</span>
                </li>
              ))}
              {!r.reorder.length && <li className="px-4 py-3 text-sm text-ink-soft">Nothing below its reorder level.</li>}
            </ul>
          </Card>

          <Card>
            <h2 className="font-bold lg:text-lg">Where money was lost</h2>
            <ul className="mt-3 space-y-2.5">
              {r.wasteByReason.map((w) => (
                <li key={w.reason} className="text-sm">
                  <div className="flex justify-between"><span>{REASON[w.reason] ?? w.reason} <span className="text-ink-faint">· {w.count}×</span></span><span className="font-semibold tabular-nums">{formatMoney(w.valueMinor, currency)}</span></div>
                  <div className="mt-1 h-2 rounded-full bg-surface-sunk"><div className="h-full rounded-full bg-danger-600/70" style={{ width: `${(w.valueMinor / maxWaste) * 100}%` }} /></div>
                </li>
              ))}
              {!r.wasteByReason.length && <li className="text-sm text-ink-soft">Nothing thrown away. Well done.</li>}
            </ul>
          </Card>

          <Card className="p-0">
            <h2 className="px-4 pt-3 font-bold lg:px-5 lg:pt-4 lg:text-lg">Slow movers</h2>
            <p className="px-4 text-xs text-ink-faint">In stock but selling least — consider buying less.</p>
            <ul className="divide-y divide-line">
              {r.slowMovers.map((t) => (
                <li key={t.productId} className="flex items-center gap-3 px-4 py-2.5 text-sm lg:px-5 lg:py-3">
                  <span className="flex-1 truncate">{t.name}</span>
                  <span className="text-ink-soft tabular-nums">{t.qtyBase ? `${formatQty(t.qtyBase)} ${t.baseUnitName} sold` : 'none sold'}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card className="lg:col-span-2">
            <h2 className="font-bold">Download (opens in Excel or Google Sheets)</h2>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              {([['summary', 'Summary'], ['sales', 'Every sale'], ['stock', 'Stock list']] as const).map(([k, l]) => (
                <Button key={k} variant="secondary" onClick={() => download(k)} disabled={!!downloading}>
                  <IconDownload width={18} height={18} /> {downloading === k ? 'Preparing…' : l}
                </Button>
              ))}
            </div>
          </Card>
          </div>
        </>
      )}
    </div>
  );
}

function profitNote(f: ReportFigures): string {
  if (f.profitMinor == null) return 'Not known: no cost is recorded for what you sold. Add the cost when you record a delivery.';
  if (f.profitCoversPct != null) return `${f.profitPct != null ? `${f.profitPct}% · ` : ''}covers ${f.profitCoversPct}% of your sales, the rest have no cost recorded`;
  return f.profitPct != null ? `${f.profitPct}% of sales · before rent & bills` : 'before rent & bills';
}

function fmtDate(d: string) {
  return new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
function dayName(d: string) {
  return new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 2);
}
