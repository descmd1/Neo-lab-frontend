/**
 * FE-19.2 (Batch 5, DEF-014): first-run tips, once per person on this phone. A tip shows until that person dismisses
 * it, then never again for them. Kept in localStorage per person (not in IndexedDB, whose cached shop data is wiped
 * when the person changes, FE-10.2), so on a shared phone each person sees each tip once. Not synced between phones.
 */
export type TipId = 'sell' | 'count' | 'delivery' | 'products';

const PREFIX = 'afroinv.tips.';
const listeners = new Set<() => void>();
const storage = (): Storage | undefined => { try { return globalThis.localStorage; } catch { return undefined; } };

function read(userId: string): TipId[] {
  try { return JSON.parse(storage()?.getItem(PREFIX + userId) ?? '[]') as TipId[]; } catch { return []; }
}

export function isTipDismissed(userId: string, tip: TipId): boolean {
  return read(userId).includes(tip);
}

export function dismissTip(userId: string, tip: TipId): void {
  const done = read(userId);
  if (!done.includes(tip)) {
    try { storage()?.setItem(PREFIX + userId, JSON.stringify([...done, tip])); } catch { /* storage blocked: shown again next time */ }
  }
  listeners.forEach((l) => l());
}

export function onTipsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
