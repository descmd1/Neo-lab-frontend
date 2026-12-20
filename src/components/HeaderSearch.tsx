'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { matchesProduct } from '@/lib/domain/products';
import { useCan, useLocalView } from '@/lib/hooks';
import { IconBox, IconChevron, IconSearch } from './icons';
import { cx } from './ui';

export interface SearchPage { href: string; label: string }

interface Result { key: string; label: string; sub: string; href: string; kind: 'product' | 'page' }

const MAX_PRODUCTS = 6;

/**
 * Desktop header search: products in this shop (from the on-device data, so it works offline) and the
 * app's pages. Ctrl+K / ⌘K focuses it; arrow keys move, Enter opens, Escape closes.
 */
export function HeaderSearch({ pages }: { pages: SearchPage[] }) {
  const router = useRouter();
  const view = useLocalView();
  const canEdit = useCan('editProducts');
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [isMac, setIsMac] = useState(false);

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const results = useMemo<Result[]>(() => {
    const q = query.trim();
    if (!q) return [];
    const products = (view?.products ?? [])
      .filter((p) => !p.deletedAt && matchesProduct(p, q))
      .slice(0, MAX_PRODUCTS)
      .map<Result>((p) => ({
        key: `p:${p.id}`, kind: 'product', label: p.name, sub: p.category || 'Product',
        // people who can edit open the product; others go to Sell, where they can find it
        href: canEdit ? `/products/edit/?id=${p.id}` : '/sale/',
      }));
    const lower = q.toLowerCase();
    const matchedPages = pages
      .filter((pg) => pg.label.toLowerCase().includes(lower))
      .map<Result>((pg) => ({ key: `g:${pg.href}`, kind: 'page', label: pg.label, sub: 'Page', href: pg.href }));
    return [...products, ...matchedPages];
  }, [query, view, pages, canEdit]);

  useEffect(() => { setActive(0); }, [query]);

  const go = (r: Result) => {
    setOpen(false);
    setQuery('');
    input.current?.blur();
    router.push(r.href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { setOpen(false); input.current?.blur(); return; }
    if (!results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % results.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + results.length) % results.length); }
    else if (e.key === 'Enter') { e.preventDefault(); const r = results[active]; if (r) go(r); }
  };

  const showList = open && query.trim() !== '';
  return (
    <div className="relative w-full max-w-md">
      <label className="flex h-11 items-center gap-2.5 rounded-xl border border-line bg-white px-3.5 shadow-card focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-100">
        <IconSearch width={18} height={18} className="shrink-0 text-ink-faint" />
        <input
          ref={input}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
          placeholder="Search products and pages"
          className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint"
          aria-label="Search products and pages"
          role="combobox"
          aria-expanded={showList}
          aria-controls="header-search-results"
          data-testid="header-search"
        />
        <kbd className="hidden shrink-0 rounded-md border border-line bg-surface-sunk px-1.5 py-0.5 font-sans text-[11px] font-semibold text-ink-soft xl:inline">
          {isMac ? '⌘K' : 'Ctrl K'}
        </kbd>
      </label>

      {showList && (
        <div id="header-search-results" role="listbox" className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 overflow-hidden rounded-xl border border-line bg-white shadow-lift" data-testid="header-search-results">
          {results.length === 0 ? (
            <p className="px-4 py-3 text-sm text-ink-soft">Nothing matches &ldquo;{query.trim()}&rdquo;.</p>
          ) : (
            <ul className="max-h-80 overflow-y-auto py-1">
              {results.map((r, i) => (
                <li key={r.key} role="option" aria-selected={i === active}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()} // keep focus so the click lands before blur closes the list
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(r)}
                    className={cx('flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm', i === active ? 'bg-brand-50' : 'hover:bg-surface-sunk')}
                  >
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-sunk text-ink-soft">
                      {r.kind === 'product' ? <IconBox width={16} height={16} /> : <IconChevron width={16} height={16} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-ink">{r.label}</span>
                      <span className="block truncate text-xs text-ink-soft">{r.sub}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
