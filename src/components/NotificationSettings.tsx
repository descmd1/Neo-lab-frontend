'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { AlertKind } from '@/lib/api/contract';
import {
  ALL_KINDS, disableNotifications, enableNotifications, notificationState, NotificationsError, onPushChange,
  readPushEnv, setNotificationKinds, wasDismissed, type NotificationState,
} from '@/lib/push/push';
import { useOnline, useSession } from '@/lib/hooks';
import { Badge, Button, Card, Chip, useToast } from './ui';

const KIND_LABEL: Record<AlertKind, string> = { low_stock: 'Running low', near_expiry: 'Expiring soon' };

const TEXT: Record<NotificationState, { badge: string; tone: 'ok' | 'warn' | 'neutral' | 'danger'; body: string }> = {
  unsupported: { badge: 'Not available', tone: 'neutral', body: "This phone's browser can't show notifications. You can still see every alert here in the app." },
  'install-needed': { badge: 'Add to Home Screen first', tone: 'warn', body: 'On iPhone and iPad, notifications only work after you add this app to the Home Screen: tap Share, then "Add to Home Screen", and open it from there.' },
  'not-configured': { badge: 'Not set up yet', tone: 'neutral', body: "Notifications aren't set up for this shop yet. You can still see every alert here in the app." },
  blocked: { badge: 'Blocked', tone: 'danger', body: 'Notifications are blocked for this app. To allow them, open your browser settings, find this site, and set Notifications to "Allow". Then come back here.' },
  off: { badge: 'Off', tone: 'neutral', body: '' },
  on: { badge: 'On', tone: 'ok', body: 'This phone will be told when something runs low or is about to expire, even when the app is closed. Only your shop, only for you.' },
};

/**
 * FE-15.2 Notification settings. Explains first; asks the browser only when the person taps "Turn on".
 * Push endpoints are PENDING backend confirmation; whether a push actually arrives can only be checked with
 * the real backend. This card never claims delivery.
 */
export function NotificationSettings() {
  const session = useSession();
  const online = useOnline();
  const toast = useToast();
  const version = useSyncExternalStore(onPushChange, () => pushVersion, () => 0);
  const [env, setEnv] = useState<Awaited<ReturnType<typeof readPushEnv>> | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  // Several reads can be in flight (the change listener and the button handler). Apply only the LATEST one,
  // so a read that started before turning on can't land afterwards and show "off" again.
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    const next = await readPushEnv();
    if (mine === seq.current) setEnv(next);
  }, []);
  useEffect(() => { void refresh(); }, [refresh, version, session?.user.id]);

  if (!env) return null;
  const state = notificationState(env);
  const t = TEXT[state];

  const turnOn = async () => {
    setBusy(true); setNote(null);
    try {
      const r = await enableNotifications(env.kinds.length ? env.kinds : ALL_KINDS);
      if (r === 'dismissed') setNote('You closed the question without choosing. Tap "Turn on" again whenever you like.');
      if (r === 'blocked') setNote(null);
      if (r === 'on') toast({ text: 'Notifications are on for this phone.' });
    } catch (e) {
      setNote(e instanceof NotificationsError ? e.message : 'Could not turn notifications on.');
    } finally { setBusy(false); await refresh(); }
  };
  const turnOff = async () => {
    setBusy(true);
    try { await disableNotifications(); toast({ text: 'Notifications are off for this phone.' }); }
    finally { setBusy(false); await refresh(); }
  };
  const toggleKind = async (k: AlertKind) => {
    const next = env.kinds.includes(k) ? env.kinds.filter((x) => x !== k) : [...env.kinds, k];
    setBusy(true); setNote(null);
    try { await setNotificationKinds(next); }
    catch (e) { setNote(e instanceof NotificationsError ? e.message : 'Could not change this.'); }
    finally { setBusy(false); await refresh(); }
  };

  return (
    <Card>
      <div data-testid="notification-settings" data-state={state}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold">Notifications on this phone</h2>
          <Badge tone={t.tone}>{t.badge}</Badge>
        </div>
        {state === 'off' ? (
          <div className="mt-2 space-y-1 text-sm text-ink-soft" data-testid="notification-explainer">
            <p>Get a message on this phone when an item <b>runs low</b> or is <b>about to expire</b>, even when the app is closed, so you can reorder or sell it in time.</p>
            <p>Only alerts for <b>your shop</b>, only for <b>you</b>. They stop when you sign out. You can turn them off any time.</p>
          </div>
        ) : t.body ? <p className="mt-2 text-sm text-ink-soft">{t.body}</p> : null}
        {state === 'off' && wasDismissed() && !note && <p className="mt-2 text-xs text-ink-faint" data-testid="notification-dismissed">Last time you closed the question without choosing.</p>}
        {note && <p className="mt-2 rounded-lg bg-warn-100 px-3 py-2 text-sm text-warn-600" role="status" data-testid="notification-note">{note}</p>}

        {state === 'off' && (
          <Button className="mt-3" block onClick={turnOn} disabled={busy || !online} data-testid="notifications-on">
            {busy ? 'Turning on…' : online ? 'Turn on notifications' : 'Turn on notifications (needs internet)'}
          </Button>
        )}
        {state === 'on' && (
          <div className="mt-3 space-y-3">
            <div>
              <p className="mb-1.5 text-sm font-semibold">Tell me about</p>
              <div className="flex gap-2">
                {ALL_KINDS.map((k) => <Chip key={k} active={env.kinds.includes(k)} onClick={() => toggleKind(k)} disabled={busy || !online} data-testid={`notify-kind-${k}`}>{KIND_LABEL[k]}</Chip>)}
              </div>
            </div>
            <Button variant="secondary" block onClick={turnOff} disabled={busy} data-testid="notifications-off">Turn off notifications</Button>
          </div>
        )}
        <p className="mt-3 text-xs text-ink-faint">Whether a notification actually arrives depends on the shop server and your phone. Every alert is always shown on this screen.</p>
      </div>
    </Card>
  );
}

let pushVersion = 0;
onPushChange(() => { pushVersion += 1; });
