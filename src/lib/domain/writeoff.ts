import type { AdjustmentReason, SpoilageReason, Unit } from '../api/contract';
import { parseQuantity, round4, toBase } from './units';

/** FE-12: plain-word labels for reasons, in the order shown. */
export const SPOILAGE_REASONS: Array<{ value: SpoilageReason; label: string }> = [
  { value: 'expired', label: 'Expired' },
  { value: 'spoiled', label: 'Gone bad / rotten' },
  { value: 'damaged', label: 'Damaged / spilled' },
  { value: 'pests', label: 'Rats / insects' },
  { value: 'theft', label: 'Stolen / missing' },
  { value: 'other', label: 'Other' },
];

export const ADJUSTMENT_REASONS: Array<{ value: AdjustmentReason; label: string }> = [
  { value: 'found', label: 'Found extra' },
  { value: 'returned', label: 'Customer returned it' },
  { value: 'correction', label: 'Fixing a mistake' },
  { value: 'other', label: 'Other' },
];

export interface WriteOffInput {
  mode: 'spoilage' | 'adjustment';
  unit: Pick<Unit, 'factor' | 'name'> | undefined;
  qty: string;
  reason: SpoilageReason | AdjustmentReason | undefined;
  note: string;
  /** adjustments only: add to or take from stock */
  direction: 'add' | 'remove';
  onHandBase: number;
}

export type WriteOffResult =
  | { ok: true; qty: number; qtyBase: number; /** signed change to stock in base units */ deltaBase: number; warning?: string }
  | { ok: false; errors: Partial<Record<'unit' | 'qty' | 'reason' | 'note', string>> };

export function checkWriteOff(i: WriteOffInput): WriteOffResult {
  const errors: Partial<Record<'unit' | 'qty' | 'reason' | 'note', string>> = {};
  if (!i.unit) errors.unit = 'Pick a unit.';
  const qty = parseQuantity(i.qty);
  if (qty == null || qty <= 0) errors.qty = 'Enter how many — a number above 0.';
  const allowed = (i.mode === 'spoilage' ? SPOILAGE_REASONS : ADJUSTMENT_REASONS).map((r) => r.value as string);
  if (!i.reason || !allowed.includes(i.reason)) errors.reason = 'Pick a reason.';
  else if (i.reason === 'other' && !i.note.trim()) errors.note = 'Say what happened.';
  if (Object.keys(errors).length) return { ok: false, errors };

  const qtyBase = toBase(qty!, i.unit!);
  const removing = i.mode === 'spoilage' || i.direction === 'remove';
  const deltaBase = round4(removing ? -qtyBase : qtyBase);
  const warning = removing && qtyBase > round4(Math.max(0, i.onHandBase))
    ? 'That is more than the app thinks you have. It will be saved, and stock will show below zero until you count.'
    : undefined;
  return { ok: true, qty: qty!, qtyBase, deltaBase, warning };
}
