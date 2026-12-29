'use client';
import Link from 'next/link';
import { useEffect, useState, type ComponentType, type FormEvent, type ReactNode } from 'react';
import { api, loadDevTools } from '@/lib/api';
import { ApiError, NetworkError, type CurrencyCode, type Session } from '@/lib/api/contract';
import { registrationErrorMessage, toInternationalPhone } from '@/lib/domain/auth';
import { Button, Card, cx, Field, inputCls } from './ui';
import { IconCheck } from './icons';
import { GoogleButton } from './GoogleButton';

/**
 * Signing in sets up the phone's data (src/lib/auth/account.ts: database, sync). It is loaded when the person signs
 * in, not with the screen, so the first visit stays light (Batch 6, FE-20.1).
 */
const signIn = async (session: Session) => (await import('@/lib/auth/account')).signIn(session);

/**
 * FE-05: sign in, create a business (invite-only: needs a registration code from the platform
 * operator) or join a business with a staff invite code. Same screens for the real API and the demo
 * (mock) backend, which uses the same shapes. Signing in goes through signIn() (src/lib/auth/account.ts),
 * so the shared-phone rules apply: the previous person's notifications are released and cached shop data
 * that isn't theirs is wiped, while unsent changes are kept.
 *
 * Each tab has its own address (/login/, /join/, /signup/; /welcome/ opens on "Sign in"), so the screens
 * work offline from the precache and the route guard can send signed-out people here.
 */

export type AuthMode = 'signin' | 'register' | 'join';
type Mode = AuthMode;
const ROUTE: Record<Mode, string> = { signin: '/login/', join: '/join/', register: '/signup/' };

const CURRENCIES: CurrencyCode[] = ['NGN', 'GHS', 'GBP', 'USD', 'EUR'];
const ZONES = ['Africa/Lagos', 'Africa/Accra', 'Europe/London', 'Europe/Dublin', 'America/New_York', 'America/Toronto', 'UTC'];

function message(e: unknown): string {
  if (e instanceof NetworkError) {
    if (e.message.startsWith('Server ')) return 'The server had a problem. Please try again in a moment.';
    return navigator.onLine === false
      ? 'You are offline. Connect to the internet and try again.'
      : 'Cannot reach the server. It may be down or still starting — try again in a moment.';
  }
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error && e.message) return e.message;
  return 'Something went wrong. Please try again.';
}

export function AuthScreen({ mode }: { mode: Mode }) {
  // Demo builds only: one-tap demo sign-in. loadDevTools() is always null in production.
  const [Demo, setDemo] = useState<ComponentType | null>(null);
  useEffect(() => {
    let alive = true;
    loadDevTools()?.then((m) => { if (alive) setDemo(() => m.DemoSignInButtons); });
    return () => { alive = false; };
  }, []);
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* brand panel (desktop) */}
      <aside className="relative hidden overflow-hidden bg-brand-900 p-12 text-white lg:flex lg:flex-col">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-700/60 blur-3xl" aria-hidden />
        <div className="absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-accent-500/20 blur-3xl" aria-hidden />
        <div className="relative flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-accent-400 text-xl font-black text-brand-900">S</span>
          <span className="text-xl font-bold">Stock</span>
        </div>
        <div className="relative mt-auto max-w-md">
          <h2 className="text-4xl font-bold leading-tight xl:text-5xl">Know your shop in five minutes a day.</h2>
          <p className="mt-4 text-lg text-brand-100/80">Sales, deliveries, expiry dates and what to reorder: on your phone or computer, even when the internet is down.</p>
          <ul className="mt-10 space-y-4 text-brand-100">
            {['Sell in three taps, online or offline', 'Earliest-expiry stock is sold first, automatically', 'Profit, waste and reorder lists, ready for Excel'].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-accent-400"><IconCheck width={16} height={16} /></span>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative mt-12 text-sm text-brand-100/50">Inventory for African food businesses</p>
      </aside>

      {/* form */}
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 p-5 lg:max-w-lg lg:p-12">
        <div className="text-center lg:text-left">
          <h1 className="text-2xl font-bold text-brand-700 lg:hidden">Stock</h1>
          <p className="hidden text-3xl font-bold text-ink lg:block">{mode === 'signin' ? 'Welcome back' : mode === 'join' ? 'Join your shop' : 'Create your business'}</p>
          <p className="mt-1 text-ink-soft">
            {mode === 'signin' ? 'Sign in to continue.' : mode === 'join' ? 'Use the invite code your owner or admin sent you.' : 'Set up your shop in a minute.'}
          </p>
        </div>
        <div className="flex justify-center gap-2 rounded-xl2 bg-surface-sunk p-1 lg:justify-start" role="tablist">
          {/* D-073: staff are added by their owner or admin, so there is no "Join a shop" tab (the /join/ address still works for old invite codes) */}
          {(mode === 'join' ? ([['signin', 'Sign in'], ['join', 'Join a shop'], ['register', 'Create account']] as const) : ([['signin', 'Sign in'], ['register', 'Create account']] as const)).map(([m, label]) => (
            <Link
              key={m}
              href={ROUTE[m]}
              replace
              role="tab"
              aria-selected={mode === m}
              data-testid={`auth-tab-${m}`}
              className={cx('grid min-h-[40px] flex-1 place-items-center rounded-xl px-3 text-sm font-semibold transition', mode === m ? 'bg-white text-brand-700 shadow-card' : 'text-ink-soft hover:text-ink')}
            >
              {label}
            </Link>
          ))}
        </div>
        <Card className="lg:p-7">
          {mode === 'signin' && <WithGoogle text="continue_with"><SignIn /></WithGoogle>}
          {mode === 'join' && <Join />}
          {mode === 'register' && <WithGoogle text="signup_with"><Register /></WithGoogle>}
        </Card>
        {Demo && <Demo />}
      </main>
    </div>
  );
}

function Form({ onSubmit, children, submit, busy, error }: { onSubmit: () => Promise<void>; children: ReactNode; submit: string; busy: boolean; error: string | null }) {
  const handle = (e: FormEvent) => { e.preventDefault(); void onSubmit(); };
  return (
    <form onSubmit={handle} className="space-y-4">
      {children}
      {error && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert" data-testid="auth-error">{error}</p>}
      <Button type="submit" block size="lg" disabled={busy} data-testid="auth-submit">{busy ? 'Please wait…' : submit}</Button>
    </form>
  );
}

function useSubmit(fn: () => Promise<void>, describe: (e: unknown) => string | null = () => null) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(describe(e) ?? message(e)); } finally { setBusy(false); }
  };
  return { busy, error, run };
}

function SignIn() {
  const [resetting, setResetting] = useState(false);
  const [done, setDone] = useState(false);
  if (resetting) return <ResetPassword onDone={() => { setResetting(false); setDone(true); }} onCancel={() => setResetting(false)} />;
  return <SignInForm onForgot={() => setResetting(true)} notice={done ? 'Password changed. Sign in with your new password.' : null} />;
}

function ResetPassword({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit(async () => {
    const client = api();
    await client.resetPassword(code, password);
    onDone();
  });
  return (
    <Form onSubmit={run} submit="Set new password" busy={busy} error={error}>
      <Field label="Reset code" hint="From the shop owner or admin.">
        <input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="one-time-code" data-testid="reset-code" />
      </Field>
      <Field label="New password" hint="At least 10 characters.">
        <input className={inputCls} type="password" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" data-testid="reset-password" />
      </Field>
      <button type="button" className="text-sm font-semibold text-brand-700" onClick={onCancel}>Back to sign in</button>
    </Form>
  );
}

function SignInForm({ onForgot, notice }: { onForgot: () => void; notice: string | null }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit(async () => {
    const client = api();
    const id = identifier.trim();
    // phones are stored internationally; accept "234…" / "00234…" too (a local "0…" is sent as typed)
    let login = id;
    if (!id.includes('@')) { try { login = toInternationalPhone(id); } catch { /* sent as typed */ } }
    await signIn(await client.login(login, password));
  });
  return (
    <Form onSubmit={run} submit="Sign in" busy={busy} error={error}>
      <Field label="Email or phone number" hint="Phone in international format, e.g. +2348012345678">
        <input className={inputCls} value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required data-testid="login-identifier" />
      </Field>
      <Field label="Password">
        <input className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required data-testid="login-password" />
      </Field>
      {notice && <p className="rounded-xl bg-ok-100 px-3 py-2 text-sm font-medium text-ok-600">{notice}</p>}
      <p className="text-xs text-ink-faint">Forgot your password? Ask the shop owner or admin for a reset code, then <button type="button" className="font-semibold text-brand-700" onClick={onForgot} data-testid="forgot-password">enter it here</button>.</p>
    </Form>
  );
}

/**
 * "Continue with Google" above the email form (backend D-091). Google proves the email; an account with it
 * is signed in (owner, admin or staff). When none exists, the person names their business and it is created
 * with them as Owner. The Google token is kept in memory only while that short form is open.
 */
function WithGoogle({ text, children }: { text: 'continue_with' | 'signup_with'; children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onCredential = async (idToken: string) => {
    setBusy(true);
    setError(null);
    try {
      await signIn(await api().googleSignIn(idToken));
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setToken(idToken);
      else setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  if (token) return <GoogleFinish idToken={token} onCancel={() => setToken(null)} />;
  return (
    <div className="space-y-4">
      <GoogleButton text={text} onCredential={(t) => void onCredential(t)} disabled={busy} divider />
      {busy && <p className="text-center text-sm text-ink-soft" role="status">Signing in with Google…</p>}
      {error && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert" data-testid="google-error">{error}</p>}
      {children}
    </div>
  );
}

function GoogleFinish({ idToken, onCancel }: { idToken: string; onCancel: () => void }) {
  const [businessName, setBusiness] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('NGN');
  const [timezone, setZone] = useState(guessZone());
  const { busy, error, run } = useSubmit(async () => {
    await signIn(await api().googleRegister({ idToken, businessName: businessName.trim(), currency, timezone }));
  }, (e) => (e instanceof ApiError && e.status === 401 ? 'Your Google sign-in has expired. Go back and continue with Google again.' : registrationErrorMessage(e)));
  return (
    <Form onSubmit={run} submit="Create my shop" busy={busy} error={error}>
      <div>
        <p className="font-semibold">Almost there</p>
        <p className="text-sm text-ink-soft">No shop uses this Google account yet. Name your business to create it; you will be its owner.</p>
      </div>
      <Field label="Business name">
        <input className={inputCls} value={businessName} onChange={(e) => setBusiness(e.target.value)} required autoFocus data-testid="google-business" />
      </Field>
      <CurrencyAndZone currency={currency} setCurrency={setCurrency} timezone={timezone} setZone={setZone} />
      <button type="button" className="text-sm font-semibold text-brand-700" onClick={onCancel}>Back</button>
    </Form>
  );
}

function guessZone(): string {
  try {
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return ZONES.includes(z) ? z : 'Africa/Lagos';
  } catch { return 'Africa/Lagos'; }
}

function CurrencyAndZone({ currency, setCurrency, timezone, setZone }: { currency: CurrencyCode; setCurrency: (c: CurrencyCode) => void; timezone: string; setZone: (z: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label="Currency" hint="Cannot change once you have stock.">
        <select className={inputCls} data-testid="register-currency" value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)}>
          {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </Field>
      <Field label="Time zone">
        <select className={inputCls} value={timezone} onChange={(e) => setZone(e.target.value)}>
          {ZONES.map((z) => <option key={z} value={z}>{z}</option>)}
        </select>
      </Field>
    </div>
  );
}

function Join() {
  const [code, setCode] = useState('');
  const [displayName, setName] = useState('');
  const [contact, setContact] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit(async () => {
    const client = api();
    const c = contact.trim();
    const isEmail = c.includes('@');
    const phone = isEmail ? undefined : toInternationalPhone(c);
    await signIn(await client.acceptInvite({ code, displayName: displayName.trim(), password, email: isEmail ? c : undefined, phone }));
  });
  return (
    <Form onSubmit={run} submit="Join the shop" busy={busy} error={error}>
      <Field label="Invite code" hint="The code the owner or admin sent you.">
        <input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="one-time-code" data-testid="join-code" />
      </Field>
      <Field label="Your name">
        <input className={inputCls} value={displayName} onChange={(e) => setName(e.target.value)} required autoComplete="name" data-testid="join-name" />
      </Field>
      <Field label="Phone or email" hint="You will sign in with this. Phone in international format, e.g. +2348012345678">
        <input className={inputCls} value={contact} onChange={(e) => setContact(e.target.value)} required autoComplete="username" data-testid="join-contact" />
      </Field>
      <Field label="Choose a password" hint="At least 10 characters.">
        <input className={inputCls} type="password" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" data-testid="join-password" />
      </Field>
    </Form>
  );
}

function Register() {
  const [businessName, setBusiness] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('NGN');
  const [timezone, setZone] = useState(guessZone());
  const [ownerName, setOwner] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit(async () => {
    // open sign-up (backend D-073): no registration code
    const client = api();
    await signIn(await client.register({ businessName: businessName.trim(), currency, timezone, ownerName: ownerName.trim(), email: email.trim(), password }));
  }, registrationErrorMessage);
  return (
    <Form onSubmit={run} submit="Create my shop" busy={busy} error={error}>
      <Field label="Business name">
        <input className={inputCls} value={businessName} onChange={(e) => setBusiness(e.target.value)} required data-testid="register-business" />
      </Field>
      <CurrencyAndZone currency={currency} setCurrency={setCurrency} timezone={timezone} setZone={setZone} />
      <Field label="Your name">
        <input className={inputCls} value={ownerName} onChange={(e) => setOwner(e.target.value)} required autoComplete="name" data-testid="register-owner" />
      </Field>
      <Field label="Email" hint="You will sign in with it.">
        <input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" data-testid="register-email" />
      </Field>
      <Field label="Choose a password" hint="At least 10 characters; not a common password, and not like your name or email.">
        <input className={inputCls} type="password" minLength={10} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" data-testid="register-password" />
      </Field>
    </Form>
  );
}
