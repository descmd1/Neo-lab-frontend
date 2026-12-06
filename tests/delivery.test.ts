import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { buildSeed } from '@/lib/api/mock/seed';
import { checkDeliveryLine, deliveryTotal, deliveryUnit, type DeliveryLineDraft } from '@/lib/domain/delivery';

const today = '2026-12-06';
const products = buildSeed(today).products;
const garri = products.find((p) => p.name.startsWith('Garri'))!;
const bag = garri.units.find((u) => u.name === '50 kg bag')!;
const draft = (over: Partial<DeliveryLineDraft> = {}): DeliveryLineDraft => ({ key: 'k', productId: garri.id, unitId: bag.id, qty: '2', cost: '', costMode: 'unit', expiry: '', ...over });

describe('delivery lines (FE-11)', () => {
  it('defaults to the biggest unit', () => {
    expect(deliveryUnit(garri.units)?.name).toBe('50 kg bag');
  });

  it('accepts a line with no cost and no expiry', () => {
    const r = checkDeliveryLine(draft(), products, today);
    expect(r.ok && r.args).toMatchObject({ qty: 2, unit: { name: '50 kg bag' }, costPerUnitMinor: undefined, expiryDate: undefined });
  });

  it('works out cost per unit from a line total', () => {
    const r = checkDeliveryLine(draft({ qty: '3', cost: '100,000', costMode: 'total' }), products, today);
    expect(r.ok && r.args.costPerUnitMinor).toBe(3333333); // ₦33,333.33 per bag
    const u = checkDeliveryLine(draft({ cost: '47500', costMode: 'unit' }), products, today);
    expect(u.ok && u.args.costPerUnitMinor).toBe(4750000);
  });

  it('rejects missing product, zero or bad quantity', () => {
    const r = checkDeliveryLine(draft({ productId: '', qty: '0' }), products, today);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(['product', 'qty']);
    expect(checkDeliveryLine(draft({ qty: 'two' }), products, today).ok).toBe(false);
  });

  it('warns (but allows) short or past expiry dates', () => {
    const soon = checkDeliveryLine(draft({ expiry: '2026-12-08' }), products, today);
    expect(soon.ok && soon.warning).toMatch(/2 days/);
    const past = checkDeliveryLine(draft({ expiry: '2026-12-01' }), products, today);
    expect(past.ok && past.warning).toMatch(/passed/);
    const fine = checkDeliveryLine(draft({ expiry: '2027-03-01' }), products, today);
    expect(fine.ok && fine.warning).toBeUndefined();
  });

  it('totals known costs and counts unknown ones', () => {
    const a = checkDeliveryLine(draft({ qty: '2', cost: '50000' }), products, today);
    const b = checkDeliveryLine(draft({ qty: '1' }), products, today);
    if (!a.ok || !b.ok) throw new Error('bad setup');
    expect(deliveryTotal([a.args, b.args])).toEqual({ totalMinor: 10000000, unknown: 1 });
  });
});
