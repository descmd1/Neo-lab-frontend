import type { ConflictKind } from '../api/contract';

const TITLE: Record<ConflictKind, string> = {
  negative_stock: 'Sold more than we had',
  product_deleted: 'Sale for a deleted product',
  out_of_order: 'Changes arrived out of order',
  // Often another phone's record, so it must not say "this phone".
  clock_suspect: 'Check the date and time on the phone used',
  unit_mismatch: 'Unit size does not match',
  expired_stock: 'Expired stock was needed',
};

/** The server may add kinds before this app knows them, so an unknown one still gets a title. */
export function conflictTitle(kind: string): string {
  return Object.hasOwn(TITLE, kind) ? TITLE[kind as ConflictKind] : 'Something to check';
}
