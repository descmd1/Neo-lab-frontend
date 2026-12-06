import type { ProductWithUnits } from '@/lib/api/contract';

/** Product photo, or its first letter when there is no photo. */
export function ProductThumb({ p, size = 44 }: { p: Pick<ProductWithUnits, 'name' | 'photoUrl'>; size?: number }) {
  return p.photoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={p.photoUrl} alt="" width={size} height={size} className="shrink-0 rounded-xl object-cover" style={{ width: size, height: size }} loading="lazy" />
  ) : (
    <span className="grid shrink-0 place-items-center rounded-xl bg-brand-50 font-bold text-brand-700" style={{ width: size, height: size }} aria-hidden>
      {p.name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
