'use client';
import { useState, type FormEvent, type ReactNode } from 'react';
import { httpApi } from '@/lib/api';
import { ApiError, NetworkError, type CurrencyCode } from '@/lib/api/contract';
import { startSession } from '@/lib/auth/account';
import { Button, Card, cx, Field, inputCls } from './ui';
import { IconCheck } from './icons';

/**
 * FE-05: sign in, create a business (invite-only: needs a registration code from the platform
 * operator) or join a business with a staff invite code. Real backend only.
 */

type Mode = 'signin' | 'register' | 'join';

const CURRENCIES: CurrencyCode[] = ['NGN', 'GHS', 'GBP', 'USD', 'EUR'];
const ZONES = ['Africa/Lagos', 'Africa/Accra', 'Europe/London', 'Europe/Dublin', 'America/New_York', 'America/Toronto', 'UTC'];

/**
 * Phone numbers must be international (E.164), e.g. +2348012345678. Accepts spaces, dashes,
 * "00" or a missing "+"; refuses a local number starting with 0, because the country is unknown.
 */
export function toInternationalPhone(raw: string): string {
  let p = raw.trim().replace(/[\s\-.()]/g, '');
  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  else if (/^[1-9]\d{6,14}$/.test(p)) p = `+${p}`;
  if (/^0\d+$/.test(p)) {
    throw new Error('Add your country code and drop the first 0, e.g. 08012345678 becomes +2348012345678.');
  }
  if (!/^\+[1-9]\d{6,14}$/.test(p)) {
    throw new Error('Enter the phone number in international format, e.g. +2348012345678.');
  }
  return p;
}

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

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>('signin');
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
            {mode === 'signin' ? 'Sign in to continue.' : mode === 'join' ? 'Use the invite code your owner or manager sent you.' : 'Set up your shop in a minute.'}
          </p>
        </div>
        <div className="flex justify-center gap-2 rounded-xl2 bg-surface-sunk p-1 lg:justify-start" role="tablist">
          {([['signin', 'Sign in'], ['join', 'Join a shop'], ['register', 'New business']] as const).map(([m, label]) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cx('min-h-[40px] flex-1 rounded-xl px-3 text-sm font-semibold transition', mode === m ? 'bg-white text-brand-700 shadow-card' : 'text-ink-soft hover:text-ink')}
            >
              {label}
            </button>
          ))}
        </div>
        <Card className="lg:p-7">
          {mode === 'signin' && <SignIn />}
          {mode === 'join' && <Join />}
          {mode === 'register' && <Register />}
        </Card>
      </main>
    </div>
  );
}

function Form({ onSubmit, children, submit, busy, error }: { onSubmit: () => Promise<void>; children: ReactNode; submit: string; busy: boolean; error: string | null }) {
  const handle = (e: FormEvent) => { e.preventDefault(); void onSubmit(); };
  return (
    <form onSubmit={handle} className="space-y-4">
      {children}
      {error && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert">{error}</p>}
      <Button type="submit" block size="lg" disabled={busy}>{busy ? 'Please wait…' : submit}</Button>
    </form>
  );
}

function useSubmit(fn: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(message(e)); } finally { setBusy(false); }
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
    const client = httpApi();
    if (!client) throw new Error('No server configured');
    await client.resetPassword(code, password);
    onDone();
  });
  return (
    <Form onSubmit={run} submit="Set new password" busy={busy} error={error}>
      <Field label="Reset code" hint="From the shop owner or manager.">
        <input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="one-time-code" />
      </Field>
      <Field label="New password" hint="At least 10 characters.">
        <input className={inputCls} type="password" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
      </Field>
      <button type="button" className="text-sm font-semibold text-brand-700" onClick={onCancel}>Back to sign in</button>
    </Form>
  );
}

function SignInForm({ onForgot, notice }: { onForgot: () => void; notice: string | null }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit(async () => {
    const client = httpApi();
    if (!client) throw new Error('No server configured');
    const id = identifier.trim();
    // phones are stored internationally; accept "234…" / "00234…" too (a local "0…" is sent as typed)
    let login = id;
    if (!id.includes('@')) { try { login = toInternationalPhone(id); } catch { /* sent as typed */ } }
    await startSession(await client.login(login, password));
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
      <p className="text-xs text-ink-faint">Forgot your password? Ask the shop owner or manager for a reset code, then <button type="button" className="font-semibold text-brand-700" onClick={onForgot}>enter it here</button>.</p>
    </Form>
  );
}

function Join() {
  const [code, setCode] = useState('');
  const [displayName, setName] = useState('');
  const [contact, setContact] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit(async () => {
    const client = httpApi();
    if (!client) throw new Error('No server configured');
    const c = contact.trim();
    const isEmail = c.includes('@');
    const phone = isEmail ? undefined : toInternationalPhone(c);
    await startSession(await client.acceptInvite({ code, displayName: displayName.trim(), password, email: isEmail ? c : undefined, phone }));
  });
  return (
    <Form onSubmit={run} submit="Join the shop" busy={busy} error={error}>
      <Field label="Invite code" hint="The code the owner or manager sent you.">
        <input className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="one-time-code" />
      </Field>
      <Field label="Your name">
        <input className={inputCls} value={displayName} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
      </Field>
      <Field label="Phone or email" hint="You will sign in with this. Phone in international format, e.g. +2348012345678">
        <input className={inputCls} value={contact} onChange={(e) => setContact(e.target.value)} required autoComplete="username" />
      </Field>
      <Field label="Choose a password" hint="At least 10 characters.">
        <input className={inputCls} type="password" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
      </Field>
    </Form>
  );
}

function Register() {
  const guessZone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'Africa/Lagos'; } })();
  const [registrationCode, setCode] = useState('');
  const [businessName, setBusiness] = useState('');
  const [currency, setCurrency] = useState<CurrencyCode>('NGN');
  const [timezone, setZone] = useState(ZONES.includes(guessZone) ? guessZone : 'Africa/Lagos');
  const [ownerName, setOwner] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit(async () => {
    const client = httpApi();
    if (!client) throw new Error('No server configured');
    await startSession(await client.register({ registrationCode: registrationCode.trim(), businessName: businessName.trim(), currency, timezone, ownerName: ownerName.trim(), email: email.trim(), password }));
  });
  return (
    <Form onSubmit={run} submit="Create my business" busy={busy} error={error}>
      <Field label="Registration code" hint="Sign-up is by invitation during the pilot. We send you this code.">
        <input className={inputCls} value={registrationCode} onChange={(e) => setCode(e.target.value)} required />
      </Field>
      <Field label="Business name">
        <input className={inputCls} value={businessName} onChange={(e) => setBusiness(e.target.value)} required />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Currency" hint="Cannot change once you have stock.">
          <select className={inputCls} value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Time zone">
          <select className={inputCls} value={timezone} onChange={(e) => setZone(e.target.value)}>
            {ZONES.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        </Field>
      </div>
      <Field label="Your name">
        <input className={inputCls} value={ownerName} onChange={(e) => setOwner(e.target.value)} required autoComplete="name" />
      </Field>
      <Field label="Email" hint="The owner signs in with email.">
        <input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
      </Field>
      <Field label="Choose a password" hint="At least 10 characters.">
        <input className={inputCls} type="password" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
      </Field>
    </Form>
  );
}
