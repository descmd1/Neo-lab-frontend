import type { Unit } from '../api/contract';
import { minorToMajorString, parseMoney } from './money';

/** Round to 4 decimal places — matches numeric(14,4) on the server and kills float dust. */
export function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function toBase(qty: number, unit: Pick<Unit, 'factor'>): number {
  return round4(qty * unit.factor);
}

export function fromBase(qtyBase: number, unit: Pick<Unit, 'factor'>): number {
  return round4(qtyBase / unit.factor);
}

export function convert(qty: number, from: Pick<Unit, 'factor'>, to: Pick<Unit, 'factor'>): number {
  return round4((qty * from.factor) / to.factor);
}

const VULGAR: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };

/**
 * Parse what people type at the counter: "2", "1.5", "1,5", "1/2", "1 1/2", "½", "1½".
 * Returns null for anything that isn't a non-negative number.
 */
export function parseQuantity(input: string): number | null {
  let s = input.trim().replace(',', '.');
  if (!s) return null;
  let extra = 0;
  for (const [glyph, val] of Object.entries(VULGAR)) {
    if (s.endsWith(glyph)) {
      extra = val;
      s = s.slice(0, -glyph.length).trim();
      break;
    }
  }
  if (!s) return round4(extra);
  const mixed = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) {
    const d = Number(mixed[3]);
    if (!d) return null;
    return round4(Number(mixed[1]) + Number(mixed[2]) / d + extra);
  }
  const frac = s.match(/^(\d+)\/(\d+)$/);
  if (frac) {
    const d = Number(frac[2]);
    if (!d) return null;
    return round4(Number(frac[1]) / d + extra);
  }
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? round4(n + extra) : null;
}

/** "1.5" → "1½", "0.25" → "¼", "2" → "2", "0.3333" → "0.33" */
export function formatQty(n: number): string {
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(round4(n));
  const whole = Math.floor(a);
  const frac = round4(a - whole);
  const glyph = Object.entries(VULGAR).find(([, v]) => Math.abs(v - frac) < 0.0001)?.[0];
  if (frac === 0) return `${sign}${whole}`;
  if (glyph && glyph !== '⅛') return `${sign}${whole || ''}${glyph}`;
  return `${sign}${Number(a.toFixed(2))}`;
}

/** Display a base quantity readably: base unit ("95 kg"), or the next unit up for very large counts ("24 pack (100)"). */
export function formatInBestUnit(qtyBase: number, units: Unit[]): string {
  if (!units.length) return formatQty(qtyBase);
  const base = units.find((u) => u.isBase) ?? [...units].sort((a, b) => a.factor - b.factor)[0];
  if (Math.abs(qtyBase) < 1000) return `${formatQty(qtyBase)} ${base.name}`;
  const bigger = [...units].filter((u) => u.factor > 1).sort((a, b) => a.factor - b.factor)[0];
  const u = bigger ?? base;
  return `${formatQty(fromBase(qtyBase, u))} ${u.name}`;
}

export function baseUnit(units: Unit[]): Unit | undefined {
  return units.find((u) => u.isBase);
}

export function defaultSaleUnit(units: Unit[]): Unit | undefined {
  return units.find((u) => u.isDefaultSale && u.sellPriceMinor != null) ?? units.find((u) => u.sellPriceMinor != null);
}

// ---------- Units editor model (FE-08) ----------

/**
 * The editor lets owners define each unit relative to ANY other unit:
 *   "1 bag = 50 kg", "1 kg = 4 cup", "1 paint bucket = 5 cup".
 * This is how people think; we resolve to factors-to-base when saving.
 */
export interface UnitDraft {
  key: string; // stable client key
  id?: string; // existing unit id
  name: string;
  isBase: boolean;
  /** "1 of this = `amount` of `relativeToKey`" (ignored for the base unit) */
  amount: string;
  relativeToKey: string;
  sellPrice: string; // major units as typed, e.g. "1500"
  isDefaultSale: boolean;
  allowFraction: boolean;
}

export interface ResolvedUnit {
  key: string;
  factor: number;
}

export type ResolveResult =
  | { ok: true; factors: Record<string, number> }
  | { ok: false; errors: Record<string, string> };

export function resolveFactors(drafts: UnitDraft[]): ResolveResult {
  const errors: Record<string, string> = {};
  const base = drafts.filter((d) => d.isBase);
  if (base.length !== 1) {
    errors._form = 'Choose exactly one base unit (the smallest unit you track stock in).';
    return { ok: false, errors };
  }
  const names = new Map<string, string>();
  for (const d of drafts) {
    const n = d.name.trim().toLowerCase();
    if (!n) errors[d.key] = 'Give this unit a name.';
    else if (names.has(n)) errors[d.key] = `There is already a unit called "${d.name.trim()}".`;
    names.set(n, d.key);
  }
  const byKey = new Map(drafts.map((d) => [d.key, d]));
  const factors: Record<string, number> = { [base[0].key]: 1 };

  const resolve = (key: string, seen: Set<string>): number | null => {
    if (factors[key] != null) return factors[key];
    const d = byKey.get(key);
    if (!d) return null;
    if (seen.has(key)) {
      errors[key] = errors[key] ?? 'These units refer to each other in a loop. Link one to the base unit.';
      return null;
    }
    seen.add(key);
    const amount = parseQuantity(d.amount);
    if (amount == null || amount <= 0) {
      errors[key] = errors[key] ?? 'Enter how many — a number above 0.';
      return null;
    }
    if (d.relativeToKey === key) {
      errors[key] = 'A unit cannot be measured in itself.';
      return null;
    }
    const parent = resolve(d.relativeToKey, seen);
    if (parent == null) {
      errors[key] = errors[key] ?? 'Linked unit is not set up correctly.';
      return null;
    }
    factors[key] = round4(amount * parent);
    return factors[key];
  };

  for (const d of drafts) if (!d.isBase) resolve(d.key, new Set());
  for (const d of drafts) {
    if (d.sellPrice.trim() && !(Number(d.sellPrice.replace(/,/g, '')) >= 0)) errors[d.key] = 'Price must be a number.';
  }
  const sellable = drafts.filter((d) => d.sellPrice.trim());
  if (sellable.length && !sellable.some((d) => d.isDefaultSale)) {
    errors._form = 'Pick which unit you sell in most (it is pre-selected at the counter).';
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, factors };
}

/** Human chain for preview: "1 bag = 50 kg = 200 cup" */
export function describeChain(units: Array<{ name: string; factor: number }>): string[] {
  const sorted = [...units].sort((a, b) => b.factor - a.factor);
  return sorted
    .filter((u) => sorted.some((o) => o.factor < u.factor))
    .map((u) => {
      const parts = sorted.filter((o) => o.factor < u.factor).map((o) => `${formatQty(round4(u.factor / o.factor))} ${o.name}`);
      return `1 ${u.name} = ${parts.join(' = ')}`;
    });
}

/** Show a factor the way people type it ("¼", "50") when that is exact; otherwise the plain number. */
function amountText(n: number): string {
  const pretty = formatQty(n);
  return parseQuantity(pretty) === round4(n) ? pretty : String(round4(n));
}

/** Saved units → editor rows. Every non-base unit is shown relative to the base unit. */
export function draftsFromUnits(units: Unit[]): UnitDraft[] {
  const base = units.find((u) => u.isBase) ?? [...units].sort((a, b) => a.factor - b.factor)[0];
  return [...units]
    .sort((a, b) => a.factor - b.factor)
    .map((u) => ({
      key: u.id,
      id: u.id,
      name: u.name,
      isBase: u.id === base?.id,
      amount: u.id === base?.id ? '1' : amountText(u.factor),
      relativeToKey: base?.id ?? u.id,
      sellPrice: minorToMajorString(u.sellPriceMinor),
      isDefaultSale: u.isDefaultSale,
      allowFraction: u.allowFraction,
    }));
}

/**
 * Editor rows + resolved factors → units to save. Keeps existing ids (past events point at them)
 * and guarantees exactly one default sale unit: the chosen priced one, else the base unit.
 */
export function unitsFromDrafts(drafts: UnitDraft[], factors: Record<string, number>, productId: string, newId: () => string): Unit[] {
  const units: Unit[] = drafts.map((d) => {
    const price = d.sellPrice.trim() ? parseMoney(d.sellPrice) : null;
    return {
      id: d.id ?? newId(),
      productId,
      name: d.name.trim(),
      factor: d.isBase ? 1 : factors[d.key],
      isBase: d.isBase,
      sellPriceMinor: price ?? undefined,
      isDefaultSale: false,
      allowFraction: d.allowFraction,
    };
  });
  const chosen = drafts.findIndex((d, i) => d.isDefaultSale && units[i].sellPriceMinor != null);
  const fallback = units.findIndex((u) => u.sellPriceMinor != null);
  const def = chosen >= 0 ? chosen : fallback >= 0 ? fallback : units.findIndex((u) => u.isBase);
  if (def >= 0) units[def].isDefaultSale = true;
  return units;
}

/** Common market measures, offered as quick-pick chips in the editor. */
export const UNIT_SUGGESTIONS = [
  'kg', 'g', '50 kg bag', '25 kg bag', 'paint bucket', 'mudu', 'derica', 'cup', 'tuber', 'bunch', 'finger',
  'piece', 'pack', 'carton', 'tin', 'bottle', 'litre', '25 L keg', 'bale', 'basket', 'heap',
];
