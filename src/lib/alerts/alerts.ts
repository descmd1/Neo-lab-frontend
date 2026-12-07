import { api } from '../api';
import type { Alert } from '../api/contract';
import { getSession } from '../auth/session';
import { kvGet, kvSet } from '../db/local-db';
import { computeAlerts } from '../domain/alerts';
import { localDate } from '../domain/dates';
import { loadLocalView } from '../sync/local-stock';

/**
 * ALERTS CENTRE DATA (FE-15.1).
 *  - Online: the shop's current alerts (GET /alerts), labelled "current".
 *  - Offline or server unreachable: worked out on this phone from the data saved here, with the same rules
 *    as the server (computeAlerts), labelled "saved", plus when the shop was last checked.
 * Everything here lives in the per-person cache (kv), which is wiped whenever the person, shop or role
 * changes (FE-10.2), so alerts and read marks never carry over to someone else.
 */
export interface AlertsResult {
  alerts: Alert[];
  source: 'current' | 'saved';
  /** saved list shown while the shop is being asked (slow networks, right after sign-in) */
  checking?: boolean;
  /** last time the shop's alerts were fetched successfully (this person, this shop) */
  checkedAt?: string;
  reason?: 'offline' | 'unavailable';
}

const CACHE_KEY = 'alertsCache';
const READ_KEY = 'alertsRead';
interface AlertsCache { fetchedAt: string; userId: string; businessId: string; count: number }

/** Alerts worked out on the phone (no network). */
export async function localAlerts(): Promise<Alert[]> {
  const view = await loadLocalView();
  return computeAlerts(view.products, view.levels, view.batches, localDate());
}

/** Instant: the phone's own alerts plus the last check time, shown while the shop is asked. */
export async function savedAlerts(): Promise<AlertsResult> {
  const s = getSession();
  if (!s) return { alerts: [], source: 'saved' };
  const cache = await kvGet<AlertsCache>(CACHE_KEY);
  const mine = cache && cache.userId === s.user.id && cache.businessId === s.business.id ? cache : undefined;
  return { alerts: await localAlerts(), source: 'saved', checkedAt: mine?.fetchedAt, checking: true };
}

export async function loadAlerts(): Promise<AlertsResult> {
  const s = getSession();
  if (!s) return { alerts: [], source: 'saved' };
  try {
    const alerts = await api().listAlerts();
    const fetchedAt = new Date().toISOString();
    await kvSet<AlertsCache>(CACHE_KEY, { fetchedAt, userId: s.user.id, businessId: s.business.id, count: alerts.length });
    return { alerts, source: 'current', checkedAt: fetchedAt };
  } catch (e) {
    const cache = await kvGet<AlertsCache>(CACHE_KEY);
    const mine = cache && cache.userId === s.user.id && cache.businessId === s.business.id ? cache : undefined;
    const offline = (e as Error)?.name === 'NetworkError';
    return { alerts: await localAlerts(), source: 'saved', checkedAt: mine?.fetchedAt, reason: offline ? 'offline' : 'unavailable' };
  }
}

export async function readAlertIds(): Promise<Set<string>> {
  return new Set((await kvGet<string[]>(READ_KEY)) ?? []);
}

/** Mark alerts as seen (keeps only the last 500 ids). */
export async function markAlertsRead(ids: string[]): Promise<void> {
  const cur = await readAlertIds();
  ids.forEach((id) => cur.add(id));
  await kvSet(READ_KEY, [...cur].slice(-500));
}

/** Unread count for the bell, worked out on the phone (no network). */
export async function unreadAlertCount(): Promise<number> {
  const [alerts, read] = await Promise.all([localAlerts(), readAlertIds()]);
  return alerts.filter((a) => !read.has(a.id)).length;
}
