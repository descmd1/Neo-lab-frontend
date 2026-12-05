import type { Role, Session } from '../api/contract';

/**
 * Session store. FE-05 (Pascal) owns the login/onboarding screens and calls setSession();
 * everything else reads from here. Persisted in localStorage so the shop stays signed in offline.
 */
const KEY = 'afroinv.session';
let current: Session | null | undefined;
const listeners = new Set<() => void>();

export function getSession(): Session | null {
  if (current !== undefined) return current;
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    current = raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    current = null;
  }
  return current;
}

export function setSession(s: Session | null): void {
  current = s;
  try {
    if (s) globalThis.localStorage?.setItem(KEY, JSON.stringify(s));
    else globalThis.localStorage?.removeItem(KEY);
  } catch { /* ignore */ }
  listeners.forEach((l) => l());
}

export function onSessionChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---------- permissions (mirror of BE-05; UI hides, server enforces) ----------

export type Permission =
  | 'viewCost' // cost price, stock value, margin
  | 'viewReports'
  | 'adjustStock' // adjustments, resolve conflicts
  | 'editProducts' // products, units, reorder levels
  | 'manageSuppliers'
  | 'deleteRecords' // void any sale, delete
  | 'recordDelivery';

const MATRIX: Record<Role, Permission[]> = {
  owner: ['viewCost', 'viewReports', 'adjustStock', 'editProducts', 'manageSuppliers', 'deleteRecords', 'recordDelivery'],
  manager: ['viewCost', 'viewReports', 'adjustStock', 'editProducts', 'manageSuppliers', 'deleteRecords', 'recordDelivery'],
  attendant: ['recordDelivery'],
};

export function can(role: Role | undefined, p: Permission): boolean {
  return !!role && MATRIX[role].includes(p);
}
