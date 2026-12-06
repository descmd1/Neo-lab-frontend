'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { ApiError, NetworkError } from '@/lib/api/contract';
import { signIn } from '@/lib/auth/account';
import { useAuthState, useOutboxCounts, useSession } from '@/lib/hooks';
import { Button, Field, inputCls, Sheet } from './ui';

/**
 * FE-04.1 / DEF-022: shown when the server refused to renew the sign-in.
 * Data on this phone stays, and work can continue on it. Changes are kept and sent after the SAME
 * person signs in again. (Switching to another person is FE-04.5 / FE-05.4, Batch 2.)
 */
export function SessionExpiredBanner() {
  const auth = useAuthState();
  const counts = useOutboxCounts();
  const [open, setOpen] = useState(false);
  if (auth !== 'expired') return null;
  const waiting = counts.waiting;
  return (
    <div className="border-b border-accent-500 bg-accent-100 px-4 py-3 text-sm text-ink" role="status" data-testid="session-expired">
      <p className="font-semibold">Your sign-in has expired</p>
      <p className="mt-0.5 text-ink-soft">
        Everything on this phone is safe, and you can keep working.{' '}
        {waiting ? `${waiting} ${waiting === 1 ? 'change is' : 'changes are'} waiting and will be sent after you sign in again.` : 'Sign in again to sync with the shop.'}
      </p>
      <Button size="sm" className="mt-2" onClick={() => setOpen(true)} data-testid="reauth-open">Sign in again</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Sign in again">
        <ReauthForm onDone={() => setOpen(false)} />
      </Sheet>
    </div>
  );
}

function ReauthForm({ onDone }: { onDone: () => void }) {
  const profile = useSession();
  const [login, setLogin] = useState(profile?.user.phone ?? profile?.user.email ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const session = await api().login(login.trim(), password);
      // Same person: everything resumes. Someone else (FE-04.5): the previous person's unsent changes stay
      // held on this phone and are only ever sent when THEY sign in; cached shop data is replaced.
      await signIn(session);
      onDone();
    } catch (err) {
      setError(err instanceof NetworkError ? 'No internet. Connect and try again.' : err instanceof ApiError ? err.message : 'Could not sign in. Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-sm text-ink-soft">Signed in on this phone as <span className="font-semibold text-ink">{profile?.user.name}</span>. If someone else signs in, {profile?.user.name}&apos;s unsent changes stay on this phone until {profile?.user.name} signs in again.</p>
      <Field label="Phone number or email">
        <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" className={inputCls} required />
      </Field>
      <Field label="Password" error={error}>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className={inputCls} required />
      </Field>
      <Button type="submit" block disabled={busy} data-testid="reauth-submit">{busy ? 'Signing in…' : 'Sign in'}</Button>
    </form>
  );
}
