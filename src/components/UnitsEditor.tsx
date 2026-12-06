'use client';
import { useMemo } from 'react';
import type { CurrencyCode } from '@/lib/api/contract';
import { currencySymbol } from '@/lib/domain/money';
import { uuid } from '@/lib/domain/ids';
import { describeChain, resolveFactors, UNIT_SUGGESTIONS, type UnitDraft } from '@/lib/domain/units';
import { Badge, Button, Chip, cx, inputCls } from './ui';
import { IconPlus, IconTrash } from './icons';

/**
 * FE-08 Units editor. Owners describe each unit the way they think about it —
 * "1 bag = 50 kg", "1 paint bucket = 16 cup" — and we resolve factors to the base unit on save.
 * Used by the units screen and by add/edit product (FE-06).
 */
export function UnitsEditor({ drafts, onChange, errors, currency, baseLocked }: {
  drafts: UnitDraft[];
  onChange: (next: UnitDraft[]) => void;
  /** from resolveFactors; shown only after the first save attempt */
  errors?: Record<string, string>;
  currency: CurrencyCode;
  /** Once a product has stock history, its base unit cannot change (stock is stored in it). */
  baseLocked?: boolean;
}) {
  const base = drafts.find((d) => d.isBase);
  const preview = useMemo(() => {
    const r = resolveFactors(drafts);
    if (!r.ok) return null;
    return describeChain(drafts.map((d) => ({ name: d.name.trim(), factor: r.factors[d.key] })));
  }, [drafts]);

  const update = (key: string, patch: Partial<UnitDraft>) => onChange(drafts.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const setDefault = (key: string) => onChange(drafts.map((d) => ({ ...d, isDefaultSale: d.key === key })));

  const makeBase = (key: string) => onChange(drafts.map((d) => {
    if (d.key === key) return { ...d, isBase: true, amount: '1', relativeToKey: key };
    // the old base now needs to be described relative to something
    if (d.isBase) return { ...d, isBase: false, amount: '', relativeToKey: key };
    return d.relativeToKey === d.key ? { ...d, relativeToKey: key } : d;
  }));

  const remove = (key: string) => onChange(drafts
    .filter((d) => d.key !== key)
    // anything measured in the removed unit is re-linked to the base unit and must be re-entered
    .map((d) => (d.relativeToKey === key ? { ...d, relativeToKey: base?.key ?? d.key, amount: '' } : d)));

  const add = (name = '') => {
    const key = uuid();
    const first = drafts.length === 0;
    onChange([...drafts, {
      key, name, isBase: first, amount: first ? '1' : '', relativeToKey: first ? key : base?.key ?? key,
      sellPrice: '', isDefaultSale: first, allowFraction: false,
    }]);
  };

  const used = new Set(drafts.map((d) => d.name.trim().toLowerCase()));
  const suggestions = UNIT_SUGGESTIONS.filter((s) => !used.has(s.toLowerCase())).slice(0, 10);
  const sym = currencySymbol(currency);

  return (
    <div className="space-y-3" data-testid="units-editor">
      {errors?._form && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert">{errors._form}</p>}

      <ul className="space-y-3">
        {drafts.map((d) => {
          const err = errors?.[d.key];
          const label = d.name.trim() || 'this unit';
          return (
            <li key={d.key} className={cx('rounded-xl2 border bg-white p-3', err ? 'border-danger-600/60' : 'border-line')}>
              <div className="flex items-center gap-2">
                <input
                  value={d.name}
                  onChange={(e) => update(d.key, { name: e.target.value })}
                  placeholder="Unit name, e.g. kg or cup"
                  className={cx(inputCls, 'flex-1 font-semibold')}
                  aria-label="Unit name"
                />
                {d.isBase ? (
                  <Badge tone="brand">Stock unit</Badge>
                ) : (
                  <button type="button" onClick={() => remove(d.key)} className="grid min-h-tap min-w-tap place-items-center rounded-full text-ink-soft hover:bg-surface-sunk" aria-label={`Remove ${label}`}>
                    <IconTrash width={20} height={20} />
                  </button>
                )}
              </div>

              {!d.isBase && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium text-ink-soft">1 {label} =</span>
                  <input
                    inputMode="decimal"
                    value={d.amount}
                    onChange={(e) => update(d.key, { amount: e.target.value })}
                    placeholder="how many"
                    className={cx(inputCls, 'w-24 text-center font-semibold tabular-nums')}
                    aria-label={`How many in 1 ${label}`}
                  />
                  <select
                    value={d.relativeToKey}
                    onChange={(e) => update(d.key, { relativeToKey: e.target.value })}
                    className={cx(inputCls, 'w-auto min-w-[110px] flex-1')}
                    aria-label={`Measured in`}
                  >
                    {drafts.filter((o) => o.key !== d.key).map((o) => <option key={o.key} value={o.key}>{o.name.trim() || '(no name)'}</option>)}
                  </select>
                </div>
              )}

              <div className="mt-2 flex items-center gap-2">
                <label className="relative flex-1">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint">{sym}</span>
                  <input
                    inputMode="decimal"
                    value={d.sellPrice}
                    onChange={(e) => update(d.key, { sellPrice: e.target.value })}
                    placeholder="Not sold this way"
                    className={cx(inputCls, 'pl-10 tabular-nums')}
                    aria-label={`Selling price for 1 ${label}`}
                  />
                </label>
                <span className="shrink-0 text-sm text-ink-soft">per {label}</span>
              </div>

              <div className="mt-2 flex flex-wrap gap-2">
                <Chip active={d.isDefaultSale} disabled={!d.sellPrice.trim()} onClick={() => setDefault(d.key)} title={d.sellPrice.trim() ? undefined : 'Add a price first'}>
                  Usual at the counter
                </Chip>
                <Chip active={d.allowFraction} onClick={() => update(d.key, { allowFraction: !d.allowFraction })}>Can sell ½ or ¼</Chip>
                {!d.isBase && !baseLocked && (
                  <Chip onClick={() => makeBase(d.key)}>Make stock unit</Chip>
                )}
              </div>

              {err && <p className="mt-2 text-xs font-medium text-danger-600" role="alert">{err}</p>}
            </li>
          );
        })}
      </ul>

      <div>
        <Button type="button" variant="secondary" block onClick={() => add()} data-testid="add-unit"><IconPlus width={20} height={20} /> Add a unit</Button>
        {!!suggestions.length && (
          <div className="mt-2 flex flex-wrap gap-2">
            {suggestions.map((s) => <Chip key={s} onClick={() => add(s)}>+ {s}</Chip>)}
          </div>
        )}
      </div>

      <div className="rounded-xl2 bg-surface-sunk p-3 text-sm">
        <p className="font-semibold">How it adds up</p>
        {preview && preview.length ? (
          <ul className="mt-1 space-y-0.5 tabular-nums text-ink-soft" data-testid="units-preview">{preview.map((l) => <li key={l}>{l}</li>)}</ul>
        ) : (
          <p className="mt-1 text-ink-soft">{preview ? 'Add a bigger unit (like a bag) to see how they convert.' : 'Fill in every unit to see how they convert.'}</p>
        )}
        {base?.name.trim() && <p className="mt-2 text-xs text-ink-faint">Stock is kept in {base.name.trim()}. Changing the other units does not change how much stock you have.</p>}
      </div>
    </div>
  );
}
