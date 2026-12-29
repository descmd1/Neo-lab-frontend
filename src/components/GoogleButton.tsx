'use client';
import { useEffect, useRef, useState } from 'react';

/**
 * "Continue with Google" (backend D-091), using Google Identity Services. Google draws its own button in
 * a popup flow and hands back an ID token (the `credential`), which the backend verifies. Nothing shows
 * when NEXT_PUBLIC_GOOGLE_CLIENT_ID is unset, or when Google's script can't load (offline).
 */
export const GOOGLE_CLIENT_ID = (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? '').trim();

const SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

interface GoogleId {
  initialize(options: {
    client_id: string;
    callback: (response: { credential?: string }) => void;
    ux_mode?: 'popup' | 'redirect';
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    use_fedcm_for_button?: boolean;
  }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
}
declare global {
  interface Window { google?: { accounts?: { id?: GoogleId } } }
}

let loading: Promise<GoogleId> | null = null;
/** Loads Google's script once per page; a failed load can be tried again later. */
function loadGoogle(): Promise<GoogleId> {
  const ready = window.google?.accounts?.id;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const id = window.google?.accounts?.id;
      if (id) resolve(id); else reject(new Error('Google sign-in did not load.'));
    };
    script.onerror = () => { script.remove(); reject(new Error('Google sign-in could not load.')); };
    document.head.appendChild(script);
  }).catch((e: unknown) => { loading = null; throw e; });
  return loading;
}

export function GoogleButton({ onCredential, text = 'continue_with', disabled, divider }: {
  onCredential: (idToken: string) => void;
  /** show "or" below the button (hidden with it) */
  divider?: boolean;
  /** Google's wording: continue_with ("Continue with Google"), signin_with, signup_with */
  text?: 'continue_with' | 'signin_with' | 'signup_with';
  disabled?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const callback = useRef(onCredential);
  callback.current = onCredential;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    let alive = true;
    loadGoogle().then((google) => {
      if (!alive || !box.current) return;
      google.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (r) => { if (r.credential) callback.current(r.credential); },
        ux_mode: 'popup',
        auto_select: false,
        cancel_on_tap_outside: true,
        use_fedcm_for_button: true,
      });
      const width = Math.min(400, Math.max(200, Math.round(box.current.getBoundingClientRect().width)));
      google.renderButton(box.current, { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text, logo_alignment: 'center', width });
    }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [text]);

  if (!GOOGLE_CLIENT_ID || failed) return null;
  return (
    <div className="space-y-4">
      <div className={disabled ? 'pointer-events-none opacity-60' : undefined} aria-busy={disabled || undefined} data-testid="google-signin">
        <div ref={box} className="flex min-h-[44px] w-full justify-center" />
      </div>
      {divider && (
        <div className="flex items-center gap-3 text-xs font-medium uppercase tracking-wide text-ink-faint" aria-hidden>
          <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
        </div>
      )}
    </div>
  );
}
