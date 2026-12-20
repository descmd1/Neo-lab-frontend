'use client';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { ApiError, NetworkError } from '@/lib/api/contract';
import { signOut } from '@/lib/auth/account';
import { markPasswordChosen } from '@/lib/auth/session';
import { roleLabel } from '@/lib/auth/roles';
import { useSession } from '@/lib/hooks';
import { Button, Card, Field, inputCls } from './ui';

/**
 * Backend D-073: someone the owner or an admin added with a temporary password must choose their own
 * before using the app. The server refuses everything else until then (403 password_change_required),
 * so this is the only screen shown.
 */
export function FirstPassword() {
  const session = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (next.length < 10) { setError('Use at least 10 characters.'); return; }
    if (next !== repeat) { setError('The two new passwords are different.'); return; }
    if (next === current) { setError('Choose a password different from the temporary one.'); return; }
    setBusy(true);
    try {
      await api().changePassword(current, next);
      markPasswordChosen();
    } catch (err) {
      if (err instanceof NetworkError) setError('Cannot reach the server. Check your connection and try again.');
      else if (err instanceof ApiError && err.status === 401) setError('The temporary password is not right. Check the details you were given.');
      else setError(err instanceof Error && err.message ? err.message : 'Something went wrong. Please try again.');
    } finally { setBusy(false); }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 p-5" data-testid="first-password">
      <div>
        <h1 className="text-2xl font-bold">Welcome{session ? `, ${session.user.name.split(' ')[0]}` : ''}</h1>
        <p className="mt-1 text-ink-soft">
          {session ? <>You have been added to <strong>{session.business.name}</strong> as {roleLabel(session.user.role).toLowerCase()}. </> : null}
          Choose your own password to continue.
        </p>
      </div>
      <Card>
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <Field label="Temporary password" hint="The one you were given.">
            <input className={inputCls} type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required data-testid="first-current" />
          </Field>
          <Field label="New password" hint="At least 10 characters; not a common password, and not like your name.">
            <input className={inputCls} type="password" minLength={10} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required data-testid="first-new" />
          </Field>
          <Field label="New password again">
            <input className={inputCls} type="password" minLength={10} value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" required data-testid="first-repeat" />
          </Field>
          {error && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert" data-testid="first-error">{error}</p>}
          <Button type="submit" block size="lg" disabled={busy} data-testid="first-submit">{busy ? 'Saving…' : 'Save and continue'}</Button>
        </form>
      </Card>
      <button type="button" className="text-sm text-ink-soft" onClick={() => void signOut()}>Not you? Sign out</button>
    </main>
  );
}
