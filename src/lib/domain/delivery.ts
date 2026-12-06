import type { ProductWithUnits, Unit } from '../api/contract';
import { daysBetween } from './dates';
import { parseMoney } from './money';
import { parseQuantity } from './units';

/** FE-11: one line of a delivery, as typed. */
export interface DeliveryLineDraft {
  key: string;
  productId: string;
  unitId: string;
  qty: string;
  /** money as typed, either per unit or for the whole line */
  cost: string;
  costMode: 'unit' | 'total';
  /** 'YYYY-MM-DD' or '' */
  expiry: string;
}

export interface DeliveryLineArgs {
  product: ProductWithUnits;
  unit: Unit;
  qty: number;
  costPerUnitMinor?: number;
  expiryDate?: string;
}

export type DeliveryLineResult =
  | { ok: true; args: DeliveryLineArgs; warning?: string }
  | { ok: false; errors: Partial<Record<'product' | 'qty' | 'cost' | 'expiry', string>> };

/** Deliveries usually come in the biggest unit (bag, carton). */
export function deliveryUnit(units: Unit[]): Unit | undefined {
  return [...units].sort((a, b) => b.factor - a.factor)[0];
}

export function checkDeliveryLine(d: DeliveryLineDraft, products: ProductWithUnits[], today: string): DeliveryLineResult {
  const errors: Partial<Record<'product' | 'qty' | 'cost' | 'expiry', string>> = {};
  const product = products.find((p) => p.id === d.productId);
  const unit = product?.units.find((u) => u.id === d.unitId);
  if (!product) errors.product = 'Pick a product.';
  else if (!unit) errors.product = 'Pick a unit.';

  const qty = parseQuantity(d.qty);
  if (qty == null || qty <= 0) errors.qty = 'How many came? Enter a number above 0.';

  let costPerUnitMinor: number | undefined;
  if (d.cost.trim()) {
    const c = parseMoney(d.cost);
    if (c == null) errors.cost = 'Cost must be a number.';
    else if (qty && qty > 0) costPerUnitMinor = d.costMode === 'total' ? Math.round(c / qty) : c;
  }

  let warning: string | undefined;
  if (d.expiry) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.expiry)) errors.expiry = 'Use a full date.';
    else {
      const days = daysBetween(today, d.expiry);
      if (days < 0) warning = 'This expiry date has already passed.';
      else if (days <= 3) warning = `Expires in ${days} ${days === 1 ? 'day' : 'days'}. Sell it first.`;
    }
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, args: { product: product!, unit: unit!, qty: qty!, costPerUnitMinor, expiryDate: d.expiry || undefined }, warning };
}

/** Sum of line costs (minor units) for lines whose cost is known. */
export function deliveryTotal(lines: DeliveryLineArgs[]): { totalMinor: number; unknown: number } {
  let totalMinor = 0;
  let unknown = 0;
  for (const l of lines) {
    if (l.costPerUnitMinor == null) unknown++;
    else totalMinor += Math.round(l.costPerUnitMinor * l.qty);
  }
  return { totalMinor, unknown };
}
