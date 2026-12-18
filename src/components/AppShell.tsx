'use client';
import { usePathname, useRouter } from 'next/navigation';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { API_MISCONFIGURED, API_MODE, initApi } from '@/lib/api';
import { getRefreshStore, getSession } from '@/lib/auth/session';
import { markAppReady } from '@/lib/recovery/app-ready';
import { useSession } from '@/lib/hooks/session';
import { writeSwIdentity } from '@/lib/push/sw-identity';
import { controlStatus, ensureControlled } from '@/lib/sw/control';
import { ToastProvider } from './ui';

/**
 * The app's outer shell (every route). Kept light (Batch 6, FE-20.1): start-up, the route guard, the service worker
 * and the signed-out screens. The signed-in app (phone database, sync engine, navigation) is in SignedInShell and is
 * loaded only when someone is signed in, so a first visit doesn't download it.
 */
const SignedInShell = lazy(() => import('./SignedInShell'));

/** Screens anyone can open while signed out (FE-05.4). Every other route needs a session. */
export const PUBLIC_PATHS = ['/welcome/', '/signup/', '/login/', '/join/'];
const isPublic = (path: string | null) => !!path && PUBLIC_PATHS.some((p) => path === p || path === p.slice(0, -1));

export function AppShell({ children }: { children: ReactNode }) {
  const session = useSession();
  const path = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await initApi();
      // Real backend: a demo-shop session left in this browser by the demo version is never shown. The check is
      // cheap; the code that wipes it (phone database) is loaded only when there is one.
      if (API_MODE === 'http' && getSession() && getRefreshStore().get()?.startsWith('mock-refresh.')) {
        await (await import('@/lib/auth/account')).discardDemoSession().catch(() => false);
      }
      if (!cancelled) setReady(true);
    })();
    return () => { cancelled = true; };
  }, []);

  // Route guard: signed out → welcome; signed in → never stay on the public screens.
  useEffect(() => {
    if (!ready || API_MISCONFIGURED) return;
    if (!session && !isPublic(path)) router.replace('/welcome/');
    else if (session && isPublic(path)) router.replace('/');
  }, [ready, session, path, router]);

  // Load-failure recovery: a signed-out screen (or the "not configured" notice) is showing, so start-up is complete.
  // Signed in, SignedInShell says so once the person's data is confirmed and the screen renders.
  useEffect(() => {
    if (API_MISCONFIGURED || (ready && !session && isPublic(path))) markAppReady();
  }, [ready, session, path]);

  // FE-15: tell the service worker who is signed in (ids only), so it never shows another person's alerts.
  useEffect(() => {
    void writeSwIdentity(session ? { userId: session.user.id, businessId: session.business.id } : null).catch(() => undefined);
  }, [session?.user.id, session?.business.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      // DEF-027: then make sure THIS page is controlled (a load that overlapped activation can be missed).
      (window as unknown as { __afroinvSwControl?: typeof controlStatus }).__afroinvSwControl = controlStatus; // diagnostics only
      navigator.serviceWorker.register('/sw.js')
        .then(() => ensureControlled())
        .catch((e) => console.warn('SW registration failed', e));
    }
  }, []);

  if (API_MISCONFIGURED) return <NotConfigured />;
  if (!ready) return null;
  if (!session) {
    if (!isPublic(path)) return null; // redirecting to /welcome/
    return <ToastProvider>{children}</ToastProvider>; // the sign-in screens have their own full-page layout
  }
  if (isPublic(path)) return null; // redirecting home

  return (
    <ToastProvider>
      <Suspense fallback={null}>
        <SignedInShell>{children}</SignedInShell>
      </Suspense>
    </ToastProvider>
  );
}

/** Shown instead of the app when a production build was made without NEXT_PUBLIC_API_URL. */
function NotConfigured() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 p-6 text-center" data-testid="not-configured">
      <h1 className="text-xl font-bold">This app is not connected to its server yet</h1>
      <p className="text-ink-soft">
        It was built without a server address. Set <code className="rounded bg-surface-sunk px-1">NEXT_PUBLIC_API_URL</code> to the
        backend address in the hosting settings and deploy again.
      </p>
    </main>
  );
}
