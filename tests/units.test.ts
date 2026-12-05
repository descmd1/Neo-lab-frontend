import { describe, expect, it } from 'vitest';
import { convert, describeChain, formatQty, parseQuantity, resolveFactors, toBase, fromBase, type UnitDraft } from '@/lib/domain/units';

describe('parseQuantity (fractional input at the counter)', () => {
  it.each([
    ['2', 2], ['1.5', 1.5], ['1,5', 1.5], ['1/2', 0.5], ['1 1/2', 1.5], ['½', 0.5], ['1½', 1.5], ['0.25', 0.25], ['.5', 0.5],
  ])('%s → %s', (input, out) => expect(parseQuantity(input)).toBe(out));
  it.each(['', 'abc', '-1', '1/0', '2 kg'])('rejects %s', (input) => expect(parseQuantity(input)).toBeNull());
});

describe('formatQty', () => {
  it('uses fraction glyphs people read easily', () => {
    expect(formatQty(1.5)).toBe('1½');
    expect(formatQty(0.25)).toBe('¼');
    expect(formatQty(3)).toBe('3');
    expect(formatQty(2.3333)).toBe('2⅓');
    expect(formatQty(2.37)).toBe('2.37');
  });
});

describe('units editor: bag → kg → cup (FE-08 / BE-09)', () => {
  const drafts: UnitDraft[] = [
    { key: 'kg', name: 'kg', isBase: true, amount: '1', relativeToKey: 'kg', sellPrice: '1200', isDefaultSale: false, allowFraction: true },
    { key: 'bag', name: '50 kg bag', isBase: false, amount: '50', relativeToKey: 'kg', sellPrice: '52000', isDefaultSale: false, allowFraction: true },
    { key: 'cup', name: 'cup', isBase: false, amount: '1/4', relativeToKey: 'kg', sellPrice: '350', isDefaultSale: true, allowFraction: false },
    { key: 'bucket', name: 'paint bucket', isBase: false, amount: '16', relativeToKey: 'cup', sellPrice: '', isDefaultSale: false, allowFraction: false },
  ];
  it('resolves factors relative to any unit', () => {
    const r = resolveFactors(drafts);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.factors).toEqual({ kg: 1, bag: 50, cup: 0.25, bucket: 4 });
  });
  it('converts correctly both ways', () => {
    const bag = { factor: 50 }, cup = { factor: 0.25 }, kg = { factor: 1 };
    expect(convert(1, bag, cup)).toBe(200);
    expect(convert(200, cup, bag)).toBe(1);
    expect(toBase(1.5, bag)).toBe(75);
    expect(fromBase(75, bag)).toBe(1.5);
    expect(convert(3, cup, kg)).toBe(0.75);
  });
  it('detects loops and missing base', () => {
    const loop: UnitDraft[] = [
      { ...drafts[0] },
      { ...drafts[1], relativeToKey: 'cup' },
      { ...drafts[2], relativeToKey: 'bag' },
    ];
    expect(resolveFactors(loop).ok).toBe(false);
    expect(resolveFactors(drafts.map((d) => ({ ...d, isBase: false }))).ok).toBe(false);
  });
  it('describes the chain in plain words', () => {
    expect(describeChain([{ name: 'kg', factor: 1 }, { name: 'bag', factor: 50 }, { name: 'cup', factor: 0.25 }])).toEqual([
      '1 bag = 50 kg = 200 cup',
      '1 kg = 4 cup',
    ]);
  });
});
