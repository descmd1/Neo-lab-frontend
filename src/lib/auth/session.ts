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

// ---------- permissions (mirror of the backend's D-012 matrix; UI hides, server enforces) ----------

export type Permission =
  | 'viewCost' // cost price, stock value, margin
  | 'viewReports'
  | 'adjustStock' // adjustments, resolve conflicts
  | 'editProducts' // products, units, reorder levels
  | 'manageSuppliers'
  | 'deleteRecords' // void any sale, delete
  | 'recordDelivery'
  | 'submitCount' // confirm a stock count (sets stock)
  | 'manageStaff'; // invite and manage attendants

/** UI permission → backend permission (GET /me returns the backend names). */
const SERVER_PERMISSION: Record<Permission, string> = {
  viewCost: 'cost.view',
  viewReports: 'report.view',
  adjustStock: 'stock.adjust',
  editProducts: 'catalogue.write',
  manageSuppliers: 'catalogue.write',
  deleteRecords: 'record.archive',
  recordDelivery: 'stock.in',
  submitCount: 'count.submit',
  manageStaff: 'staff.manage_attendants',
};

const ALL: Permission[] = ['viewCost', 'viewReports', 'adjustStock', 'editProducts', 'manageSuppliers', 'deleteRecords', 'recordDelivery', 'submitCount', 'manageStaff'];

/** Fallback when the server's list is not known (mock mode). Attendants: sell, record spoilage, count. */
const MATRIX: Record<Role, Permission[]> = {
  owner: ALL,
  manager: ALL,
  attendant: [],
};

export function can(role: Role | undefined, p: Permission): boolean {
  if (!role) return false;
  const s = getSession();
  if (s?.permissions && s.user.role === role) return s.permissions.includes(SERVER_PERMISSION[p]);
  return MATRIX[role].includes(p);
}
