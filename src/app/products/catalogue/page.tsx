'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import type { CatalogueTemplate } from '@/lib/api/contract';
import { Badge, Button, cx, EmptyState, inputCls, PageHeader, Skeleton, useToast } from '@/components/ui';
import { IconCheck, IconSearch } from '@/components/icons';
import { getCatalogueTemplates } from '@/lib/catalogue';
import { uuid } from '@/lib/domain/ids';
import { currencySymbol, parseMoney } from '@/lib/domain/money';
import { alreadyStocked, productFromTemplate } from '@/lib/domain/products';
import { useCan, useLocalView, useSession } from '@/lib/hooks';
import { createProducts } from '@/lib/sync/actions';

/**
 * FE-07 Catalogue picker: tick common afro food items, add a price, done.
 * Units (cup, derica, paint bucket, bag…) come ready-made from the template.
 */
export default function CataloguePage() {
  const canEdit = useCan('editProducts');
  const view = useLocalView();
  const [state, setState] = useState<{ templates: CatalogueTemplate[]; fromCache: boolean } | 'error' | null>(null);

  useEffect(() => {
    getCatalogueTemplates().then(setState, () => setState('error'));
  }, []);

  if (!canEdit) {
    return (
      <div>
        <PageHeader title="Common items" back="/products/" />
        <EmptyState title="Only the owner or an admin can add products" />
      </div>
    );
  }
  if (state === 'error') {
    return (
      <div>
        <PageHeader title="Common items" back="/products/" />
        <EmptyState title="Can't load the list right now" body="Connect to the internet once and it will be saved on this phone for next time." action={<Button variant="secondary" onClick={() => { setState(null); getCatalogueTemplates().then(setState, () => setState('error')); }}>Try again</Button>} />
      </div>
    );
  }
  if (!state || !view) return <div className="space-y-2"><Skeleton className="h-10" /><Skeleton className="h-64" /></div>;
  return <Picker templates={state.templates} have={alreadyStocked(state.templates, view.products)} />;
}

function Picker({ templates, have }: { templates: CatalogueTemplate[]; have: Set<string> }) {
  const router = useRouter();
  const toast = useToast();
  const currency = useSession()?.business.currency ?? 'NGN';
  const [step, setStep] = useState<'pick' | 'price'>('pick');
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = templates.filter((t) => !q || t.name.toLowerCase().includes(q) || t.category.toLowerCase().includes(q));
    const map = new Map<string, CatalogueTemplate[]>();
    for (const t of list) map.set(t.category, [...(map.get(t.category) ?? []), t]);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [templates, query]);

  const toggle = (key: string) => setPicked((x) => (x.includes(key) ? x.filter((k) => k !== key) : [...x, key]));
  const chosen = picked.map((k) => templates.find((t) => t.key === k)!).filter(Boolean);
  const saleUnit = (t: CatalogueTemplate) => t.units.find((u) => u.isDefaultSale) ?? t.units.find((u) => u.isBase) ?? t.units[0];

  const add = async () => {
    setBusy(true);
    try {
      const now = new Date().toISOString();
      await createProducts(chosen.map((t) => productFromTemplate(t, { id: uuid(), newId: uuid, now, priceMinor: prices[t.key]?.trim() ? parseMoney(prices[t.key]) : null })));
      const unpriced = chosen.filter((t) => !prices[t.key]?.trim()).length;
      toast({ text: `${chosen.length} ${chosen.length === 1 ? 'product' : 'products'} added.${unpriced ? ` ${unpriced} still need a price before you can sell them.` : ''}` }, 7000);
      router.push('/products/');
    } catch (e) {
      toast({ text: e instanceof Error ? e.message : 'Could not add products', tone: 'danger' });
      setBusy(false);
    }
  };

  if (step === 'price') {
    return (
      <div className="pb-24 lg:max-w-4xl">
        <PageHeader title="Set your prices" back="/products/" sub="You can change these, and add prices for other units, later." />
        <ul className="space-y-2" data-testid="catalogue-prices">
          {chosen.map((t) => {
            const u = saleUnit(t);
            return (
              <li key={t.key} className="rounded-xl2 border border-line bg-white p-3">
                <p className="font-semibold">{t.name}</p>
                <p className="text-xs text-ink-faint">{t.units.map((x) => x.name).join(' · ')}</p>
                <div className="mt-2 flex items-center gap-2">
                  <label className="relative flex-1">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint">{currencySymbol(currency)}</span>
                    <input inputMode="decimal" value={prices[t.key] ?? ''} onChange={(e) => setPrices((p) => ({ ...p, [t.key]: e.target.value }))} placeholder="Price later" className={cx(inputCls, 'pl-10 tabular-nums')} aria-label={`Price for 1 ${u.name} of ${t.name}`} />
                  </label>
                  <span className="shrink-0 text-sm text-ink-soft">per {u.name}</span>
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-center text-xs text-ink-faint">Items without a price won&apos;t show on the Sell screen until you add one.</p>
        <Footer>
          <Button variant="secondary" size="lg" onClick={() => setStep('pick')} className="flex-1">Back</Button>
          <Button size="lg" onClick={add} disabled={busy} className="flex-[2]" data-testid="catalogue-add">Add {chosen.length} {chosen.length === 1 ? 'product' : 'products'}</Button>
        </Footer>
      </div>
    );
  }

  return (
    <div className="pb-24 lg:max-w-4xl">
      <PageHeader title="Common items" back="/products/" sub="Tick what you sell. Units like cup, derica and bag are set up for you." />
      <div className="sticky top-[60px] lg:top-[72px] z-20 -mx-4 lg:-mx-8 lg:px-8 xl:-mx-10 xl:px-10 bg-surface px-4 pb-2 pt-1">
        <label className="relative block">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" width={20} height={20} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search common items" className={cx(inputCls, 'pl-10')} aria-label="Search common items" />
        </label>
      </div>

      {!groups.length && <div className="mt-4"><EmptyState title={`Nothing called "${query}"`} body="You can add it yourself from the Products screen." /></div>}

      <div className="mt-2 space-y-4" data-testid="catalogue-list">
        {groups.map(([cat, items]) => {
          const free = items.filter((t) => !have.has(t.key));
          const allOn = free.length > 0 && free.every((t) => picked.includes(t.key));
          return (
            <section key={cat}>
              <div className="mb-1.5 flex items-center justify-between">
                <h2 className="text-sm font-bold text-ink-soft">{cat}</h2>
                {free.length > 1 && (
                  <button className="min-h-[36px] px-2 text-sm font-semibold text-brand-700" onClick={() => setPicked((x) => (allOn ? x.filter((k) => !free.some((t) => t.key === k)) : [...new Set([...x, ...free.map((t) => t.key)])]))}>
                    {allOn ? 'Untick all' : 'Tick all'}
                  </button>
                )}
              </div>
              <ul className="divide-y divide-line overflow-hidden rounded-xl2 border border-line bg-white">
                {items.map((t) => {
                  const owned = have.has(t.key);
                  const on = picked.includes(t.key);
                  return (
                    <li key={t.key}>
                      <button disabled={owned} onClick={() => toggle(t.key)} aria-pressed={on} className={cx('flex min-h-[56px] w-full items-center gap-3 px-3 py-2 text-left', on && 'bg-brand-50', owned && 'opacity-60')}>
                        <span className={cx('grid h-6 w-6 shrink-0 place-items-center rounded-md border-2', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-line')}>
                          {on && <IconCheck width={16} height={16} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{t.name}</span>
                          <span className="block truncate text-xs text-ink-faint">{t.units.map((u) => u.name).join(' · ')}</span>
                        </span>
                        {owned && <Badge>Already added</Badge>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <Footer>
        <Button block size="lg" disabled={!picked.length} onClick={() => setStep('price')} data-testid="catalogue-next">
          {picked.length ? `Next: prices for ${picked.length}` : 'Tick some items'}
        </Button>
      </Footer>
    </div>
  );
}

function Footer({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-[60px] z-20 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:bottom-0 lg:left-64 lg:px-8 xl:px-10">
      <div className="mx-auto flex max-w-2xl gap-3 lg:mr-0 lg:max-w-md">{children}</div>
    </div>
  );
}
