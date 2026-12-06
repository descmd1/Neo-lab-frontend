import type { CatalogueTemplate, ProductPatch, ProductWithUnits, Unit } from '../api/contract';
import { parseQuantity } from './units';

/** FE-06 add/edit product form, as typed. */
export interface ProductForm {
  name: string;
  category: string;
  sku: string;
  /** in the base unit, as typed */
  reorderLevel: string;
  isFavourite: boolean;
  photoUrl?: string;
}

export function formFromProduct(p: ProductWithUnits): ProductForm {
  return { name: p.name, category: p.category, sku: p.sku ?? '', reorderLevel: p.reorderLevelBase ? String(p.reorderLevelBase) : '', isFavourite: p.isFavourite, photoUrl: p.photoUrl };
}

export const emptyProductForm = (category = ''): ProductForm => ({ name: '', category, sku: '', reorderLevel: '', isFavourite: false });

/** Errors keyed by field. `others` = the shop's other products (to stop duplicates). */
export function validateProductForm(f: ProductForm, others: Array<Pick<ProductWithUnits, 'id' | 'name' | 'deletedAt'>>, selfId?: string): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = f.name.trim();
  if (!name) errors.name = 'Give the product a name.';
  else if (others.some((o) => o.id !== selfId && !o.deletedAt && o.name.trim().toLowerCase() === name.toLowerCase())) {
    errors.name = `You already have "${name}". Use a different name.`;
  }
  if (!f.category.trim()) errors.category = 'Pick or type a shelf / category.';
  if (f.reorderLevel.trim() && parseQuantity(f.reorderLevel) == null) errors.reorderLevel = 'Enter a number, or leave it empty.';
  return errors;
}

export function buildProduct(f: ProductForm, id: string, units: Unit[], now: string): ProductWithUnits {
  return {
    id,
    name: f.name.trim(),
    category: f.category.trim(),
    sku: f.sku.trim() || undefined,
    photoUrl: f.photoUrl,
    reorderLevelBase: parseQuantity(f.reorderLevel) ?? 0,
    isFavourite: f.isFavourite,
    updatedAt: now,
    units: units.map((u) => ({ ...u, productId: id })),
  };
}

/** Only the fields that changed, so two phones editing different fields don't overwrite each other. */
export function patchFromForm(f: ProductForm, p: ProductWithUnits): ProductPatch {
  const next = buildProduct(f, p.id, p.units, p.updatedAt);
  const patch: ProductPatch = {};
  if (next.name !== p.name) patch.name = next.name;
  if (next.category !== p.category) patch.category = next.category;
  if ((next.sku ?? '') !== (p.sku ?? '')) patch.sku = next.sku ?? '';
  if (next.photoUrl !== p.photoUrl) patch.photoUrl = next.photoUrl ?? '';
  if (next.reorderLevelBase !== p.reorderLevelBase) patch.reorderLevelBase = next.reorderLevelBase;
  if (next.isFavourite !== p.isFavourite) patch.isFavourite = next.isFavourite;
  return patch;
}

/** Search used by the product list: name, category, or exact SKU. */
export function matchesProduct(p: Pick<ProductWithUnits, 'name' | 'category' | 'sku'>, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q) || p.sku?.toLowerCase() === q;
}

/**
 * FE-07: a catalogue template → a real product. `priceMinor` is the price of the template's
 * usual sale unit (owners fill it in on the picker); other units can be priced later.
 * Exactly one unit ends up as the default sale unit.
 */
export function productFromTemplate(t: CatalogueTemplate, opts: { id: string; newId: () => string; now: string; priceMinor?: number | null }): ProductWithUnits {
  const def = t.units.some((u) => u.isDefaultSale) ? t.units.findIndex((u) => u.isDefaultSale) : Math.max(0, t.units.findIndex((u) => u.isBase));
  const units: Unit[] = t.units.map((u, i) => ({
    id: opts.newId(),
    productId: opts.id,
    name: u.name,
    factor: u.factor,
    isBase: u.isBase,
    isDefaultSale: i === def,
    allowFraction: u.allowFraction,
    sellPriceMinor: i === def && opts.priceMinor != null ? opts.priceMinor : undefined,
  }));
  return { id: opts.id, name: t.name, category: t.category, reorderLevelBase: 0, isFavourite: false, updatedAt: opts.now, units };
}

/** Template names the shop already has (so the picker can mark them). */
export function alreadyStocked(templates: CatalogueTemplate[], products: Array<Pick<ProductWithUnits, 'name' | 'deletedAt'>>): Set<string> {
  const have = new Set(products.filter((p) => !p.deletedAt).map((p) => p.name.trim().toLowerCase()));
  return new Set(templates.filter((t) => have.has(t.name.trim().toLowerCase())).map((t) => t.key));
}
