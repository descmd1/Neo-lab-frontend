import type { Alert, Batch, ProductWithUnits, StockLevel } from '../api/contract';
import { daysBetween } from './dates';
import { baseUnit, formatQty } from './units';

/**
 * ALERT RULES (FE-14 / FE-15 / BE-18). One pure function used by BOTH the mock server and the phone's
 * offline fallback, so alerts worked out on the phone match the shop's exactly (same ids, same wording).
 *  - low_stock:   on hand at or below the product's reorder level (products with a level only)
 *  - near_expiry: a batch with stock left that expires within 3 days, or has expired
 * Ids include the date, so an alert is "new" again the next day. Messages never contain cost.
 */
export const NEAR_EXPIRY_DAYS = 3;

export function computeAlerts(products: ProductWithUnits[], levels: Map<string, StockLevel>, batches: Batch[], today: string, now = new Date().toISOString()): Alert[] {
  const live = products.filter((p) => !p.deletedAt);
  const byId = new Map(live.map((p) => [p.id, p]));
  const out: Alert[] = [];
  for (const p of live) {
    const qty = levels.get(p.id)?.qtyOnHandBase ?? 0;
    if (p.reorderLevelBase > 0 && qty <= p.reorderLevelBase) {
      const unit = baseUnit(p.units)?.name ?? '';
      out.push({ id: `low:${p.id}:${today}`, kind: 'low_stock', productId: p.id, message: qty <= 0 ? `${p.name}: none left` : `${p.name} is low: ${formatQty(qty)} ${unit} left`, createdAt: now });
    }
  }
  for (const b of batches) {
    const p = byId.get(b.productId);
    if (!p || !b.expiryDate || b.qtyRemainingBase <= 0) continue;
    const d = daysBetween(today, b.expiryDate);
    if (d > NEAR_EXPIRY_DAYS) continue;
    const unit = baseUnit(p.units)?.name ?? '';
    const when = d < 0 ? `expired ${-d} d ago` : d === 0 ? 'expires today' : `expires in ${d} d`;
    out.push({ id: `exp:${b.id}:${today}`, kind: 'near_expiry', productId: p.id, batchId: b.id, message: `${p.name}: ${formatQty(b.qtyRemainingBase)} ${unit} ${when}`, createdAt: now });
  }
  return out;
}
