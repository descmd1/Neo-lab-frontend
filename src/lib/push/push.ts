import { api } from '../api';
import type { AlertKind } from '../api/contract';
import { getSession } from '../auth/session';
import { deviceId } from '../db/local-db';

/**
 * PUSH NOTIFICATIONS (FE-15.2). Permission, subscription and preferences on THIS phone.
 *
 *  - Permission is only ever requested from a button the person taps, after an explanation.
 *  - A subscription belongs to the person who turned it on. It is removed when they sign out or someone
 *    else signs in, so one person's (or another shop's) alerts never arrive for the next person.
 *  - Turning on and off are single-flight: repeated taps never create duplicate subscriptions.
 *  - Endpoints POST/DELETE /push/subscriptions are PENDING backend confirmation.
 *  - Nothing here sends, simulates or confirms delivery of a push. Delivery needs the real backend (BE-18).
 */

export type NotificationState =
  | 'unsupported' // this browser can't do web push
  | 'install-needed' // iPhone/iPad: only works once the app is added to the Home Screen
  | 'not-configured' // the shop server hasn't provided a push key yet
  | 'blocked' // the person (or browser) said no; only the browser settings can undo it
  | 'off' // can be turned on
  | 'on'; // permission granted, subscribed, registered for the signed-in person

export interface PushEnv {
  supported: boolean;
  isIos: boolean;
  standalone: boolean;
  permission: NotificationPermission | 'unsupported';
  /** the browser has a push subscription */
  subscribed: boolean;
  /** our record says that subscription is registered for the person signed in now */
  registeredForMe: boolean;
  vapidKey: string | undefined;
}

/** Pure: which state to show. */
export function notificationState(env: PushEnv): NotificationState {
  if (!env.supported) return env.isIos && !env.standalone ? 'install-needed' : 'unsupported';
  if (!env.vapidKey) return 'not-configured';
  if (env.permission === 'denied') return 'blocked';
  if (env.permission === 'granted' && env.subscribed && env.registeredForMe) return 'on';
  return 'off';
}

export const ALL_KINDS: AlertKind[] = ['low_stock', 'near_expiry'];

// ---------- platform (swappable in tests) ----------

export interface PushPlatform {
  supported(): boolean;
  isIos(): boolean;
  standalone(): boolean;
  permission(): NotificationPermission;
  requestPermission(): Promise<NotificationPermission>;
  getSubscription(): Promise<PushSubscriptionLike | null>;
  subscribe(vapidKey: string): Promise<PushSubscriptionLike>;
}
export interface PushSubscriptionLike {
  endpoint: string;
  toJSON(): { endpoint?: string; keys?: Record<string, string> };
  unsubscribe(): Promise<boolean>;
}

function base64UrlToBytes(s: string): Uint8Array {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

const browserPlatform: PushPlatform = {
  supported: () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  isIos: () => typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent),
  standalone: () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true),
  permission: () => Notification.permission,
  requestPermission: () => Notification.requestPermission(),
  // Reading must not wait for the worker to finish installing (first visit, slow 3G): no registration yet
  // simply means "not subscribed". Only subscribe() needs the active worker.
  getSubscription: async () => { const reg = await navigator.serviceWorker.getRegistration(); return reg ? reg.pushManager.getSubscription() : null; },
  subscribe: async (key) => (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(key) as BufferSource }),
};

let platform: PushPlatform = browserPlatform;
let vapidKey: string | undefined = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || undefined;
export function __setPushPlatformForTests(p: PushPlatform | null, key?: string): void {
  platform = p ?? browserPlatform;
  vapidKey = key;
}

// ---------- device-owned record (survives sign-out; never holds secrets) ----------

interface PushRecord { endpoint: string; userId: string; businessId: string; kinds: AlertKind[] }
const RECORD_KEY = 'afroinv.push';
const CLEANUP_KEY = 'afroinv.push.cleanup'; // server-side removals still to send: [{ endpoint, userId }]
const DISMISSED_KEY = 'afroinv.push.dismissed';
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
export function onPushChange(fn: () => void): () => void { listeners.add(fn); return () => listeners.delete(fn); }

const ls = () => { try { return globalThis.localStorage; } catch { return undefined; } };
const readJson = <T,>(k: string, fallback: T): T => { try { const r = ls()?.getItem(k); return r ? (JSON.parse(r) as T) : fallback; } catch { return fallback; } };
const writeJson = (k: string, v: unknown) => { try { if (v == null) ls()?.removeItem(k); else ls()?.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };

export function pushRecord(): PushRecord | null { return readJson<PushRecord | null>(RECORD_KEY, null); }
export function pendingCleanup(): Array<{ endpoint: string; userId: string }> { return readJson(CLEANUP_KEY, []); }
export function wasDismissed(): boolean { return !!readJson<string | null>(DISMISSED_KEY, null); }

/** Everything the settings card needs, read from the browser + our record. */
export async function readPushEnv(): Promise<PushEnv & { kinds: AlertKind[] }> {
  const s = getSession();
  const supported = platform.supported();
  const rec = pushRecord();
  let subscribed = false;
  if (supported) { try { subscribed = !!(await platform.getSubscription()); } catch { subscribed = false; } }
  return {
    supported, isIos: platform.isIos(), standalone: platform.standalone(),
    permission: supported ? platform.permission() : 'unsupported',
    subscribed,
    registeredForMe: !!rec && !!s && rec.userId === s.user.id && rec.businessId === s.business.id,
    vapidKey,
    kinds: rec?.kinds ?? ALL_KINDS,
  };
}

export class NotificationsError extends Error {}

export const SUBSCRIBE_TIMEOUT_MS = 20_000;
function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new NotificationsError(message)), ms))]);
}
export type EnableResult = 'on' | 'blocked' | 'dismissed';

let enabling: Promise<EnableResult> | null = null;
/**
 * Turn notifications on for the signed-in person (from a button tap only). Single-flight. Reuses an
 * existing browser subscription; registration is an upsert by endpoint, so repeats never duplicate.
 */
export function enableNotifications(kinds: AlertKind[] = ALL_KINDS): Promise<EnableResult> {
  if (!enabling) enabling = doEnable(kinds).finally(() => { enabling = null; emit(); });
  return enabling;
}

async function doEnable(kinds: AlertKind[]): Promise<EnableResult> {
  const s = getSession();
  if (!s) throw new NotificationsError('Sign in first.');
  if (!platform.supported()) throw new NotificationsError("This phone's browser can't show notifications.");
  if (!vapidKey) throw new NotificationsError("Notifications aren't set up for this shop yet.");
  let permission = platform.permission();
  if (permission === 'default') {
    permission = await platform.requestPermission();
    if (permission === 'default') { writeJson(DISMISSED_KEY, new Date().toISOString()); return 'dismissed'; }
  }
  if (permission === 'denied') return 'blocked';
  writeJson(DISMISSED_KEY, null);
  // subscribe() needs the app's service worker to be installed; on a first visit over slow 3G that can take
  // a while, so don't leave the button busy for ever.
  const sub = (await platform.getSubscription()) ?? (await withTimeout(platform.subscribe(vapidKey), SUBSCRIBE_TIMEOUT_MS,
    'The app is still getting ready on this phone. Try again in a moment.'));
  const json = sub.toJSON();
  try {
    await api().subscribePush({ endpoint: sub.endpoint, keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' }, deviceId: deviceId(), kinds });
  } catch {
    throw new NotificationsError('Needs internet to turn notifications on. Try again when you are online.');
  }
  writeJson(RECORD_KEY, { endpoint: sub.endpoint, userId: s.user.id, businessId: s.business.id, kinds } satisfies PushRecord);
  return 'on';
}

/** Change which kinds of alert to receive (re-registers; needs internet). */
export async function setNotificationKinds(kinds: AlertKind[]): Promise<void> {
  if (!kinds.length) { await disableNotifications(); return; }
  await enableNotifications(kinds);
}

let disabling: Promise<void> | null = null;
/**
 * Turn notifications off on this phone. Single-flight. The browser subscription is removed at once (so
 * nothing more can be delivered to this phone, even offline); the server is told when possible, and
 * if that fails the removal is retried later as the same person.
 */
export function disableNotifications(): Promise<void> {
  if (!disabling) disabling = doDisable().finally(() => { disabling = null; emit(); });
  return disabling;
}

async function doDisable(): Promise<void> {
  const rec = pushRecord();
  let endpoint = rec?.endpoint;
  if (platform.supported()) {
    try {
      const sub = await platform.getSubscription();
      if (sub) { endpoint = endpoint ?? sub.endpoint; await sub.unsubscribe(); }
    } catch { /* browser-level removal failed; the server-side removal below still runs */ }
  }
  writeJson(RECORD_KEY, null);
  const owner = rec?.userId ?? getSession()?.user.id;
  if (!endpoint || !owner) return;
  if (getSession()?.user.id === owner) {
    try { await api().unsubscribePush({ endpoint }); return; } catch { /* offline: retry later */ }
  }
  writeJson(CLEANUP_KEY, [...pendingCleanup().filter((c) => c.endpoint !== endpoint), { endpoint, userId: owner }]);
}

/** Send server-side removals that failed earlier, for the person signed in now (called on sync). */
export async function retryPushCleanup(): Promise<number> {
  const me = getSession()?.user.id;
  if (!me) return 0;
  const all = pendingCleanup();
  let done = 0;
  const left: typeof all = [];
  for (const c of all) {
    if (c.userId !== me) { left.push(c); continue; }
    try { await api().unsubscribePush({ endpoint: c.endpoint }); done += 1; } catch { left.push(c); }
  }
  writeJson(CLEANUP_KEY, left);
  return done;
}

/**
 * Called when the person on this phone changes (sign-out, or someone else signing in): notifications
 * registered for the previous person are turned off while their session can still tell the server.
 */
export async function releasePushForPersonChange(nextUserId: string | null): Promise<void> {
  const rec = pushRecord();
  if (!rec || rec.userId === nextUserId) return;
  await disableNotifications();
}
