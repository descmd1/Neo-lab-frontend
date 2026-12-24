'use client';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { API_MODE } from '@/lib/api';
import {
  clearOperatorSession, createRegistrationInvite, getOperatorSession, getRegistrationInvite, listRegistrationInvites,
  onOperatorSessionChange, operatorChangePassword, operatorConfirmEnrolment, operatorErrorMessage, operatorLogin,
  operatorLogout, operatorMe, operatorRevokeAll, operatorStartEnrolment, operatorVerify, revokeRegistrationInvite,
  type CreatedRegistrationInvite, type InviteStatus, type OperatorMe, type RegistrationInvite, type RegistrationInvitePage,
} from '@/lib/operator/client';
import { Badge, Button, Card, Chip, ConfirmSheet, Field, inputCls, Sheet, Skeleton, cx } from '@/components/ui';
import { QrCode } from '@/components/operator/QrCode';
import { ListSkeleton } from '@/components/PageSkeleton';

/**
 * Platform Operator area (backend D-070 to D-072). Its own screens, outside the business app: no
 * business navigation, no sync, and no link from business screens. The operator session is kept in
 * memory only, so reloading or closing the tab signs the operator out.
 */
export default function OperatorPage() {
  const session = useSyncExternalStore(onOperatorSessionChange, getOperatorSession, () => null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  // Leaving the operator area ends the operator session (it is never kept around).
  useEffect(() => () => clearOperatorSession(), []);

  let body: ReactNode;
  if (API_MODE !== 'http') {
    body = <Card><p className="font-semibold">The operator area needs the real server.</p><p className="mt-1 text-sm text-ink-soft">This is the demo version, which has no platform operators.</p></Card>;
  } else if (recoveryCodes) {
    body = <RecoveryCodes codes={recoveryCodes} onDone={() => setRecoveryCodes(null)} />;
  } else if (!session) {
    body = <SignIn onNotice={setNotice} />;
  } else if (session.stage === 'password_change_required') {
    body = <FirstPassword onDone={() => setNotice('Password changed. Sign in with your new password.')} onNotice={setNotice} />;
  } else if (session.stage === 'mfa_enrolment_required') {
    body = <Enrol onRecoveryCodes={setRecoveryCodes} onNotice={setNotice} />;
  } else if (session.stage === 'mfa_required') {
    body = <Verify onNotice={setNotice} />;
  } else {
    body = <Dashboard onNotice={setNotice} />;
  }

  const wide = !!session && session.stage === 'active' && !recoveryCodes;
  return (
    <div className="min-h-dvh bg-surface">
      <header className="border-b border-line bg-ink text-white">
        <div className={cx('mx-auto flex items-center gap-3 px-5 py-3', wide ? 'max-w-5xl' : 'max-w-md')}>
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent-400 font-black text-ink">S</span>
          <div className="min-w-0 flex-1">
            <p className="font-bold leading-tight">Platform operator</p>
            <p className="text-xs text-white/60">Stock · staff only</p>
          </div>
        </div>
      </header>
      <main className={cx('mx-auto space-y-5 px-5 py-8', wide ? 'max-w-5xl' : 'max-w-md')}>
        {notice && (
          <p className="flex items-start gap-3 rounded-xl bg-brand-50 px-3 py-2 text-sm font-medium text-brand-700" role="status" data-testid="operator-notice">
            <span className="flex-1">{notice}</span>
            <button type="button" className="font-bold" aria-label="Dismiss" onClick={() => setNotice(null)}>×</button>
          </p>
        )}
        {body}
      </main>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// shared bits
// ---------------------------------------------------------------------------------------------

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>, onError: (e: unknown) => string) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(onError(e)); } finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}

function ErrorBox({ text }: { text: string | null }) {
  if (!text) return null;
  return <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert" data-testid="operator-error">{text}</p>;
}

function Step({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{title}</h1>
        {sub && <p className="mt-1 text-ink-soft">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

const SIX_DIGITS = /^\d{6}$/;
const fmt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const fmtTime = (iso: string | undefined) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');

// ---------------------------------------------------------------------------------------------
// sign-in steps
// ---------------------------------------------------------------------------------------------

function SignIn({ onNotice }: { onNotice: (t: string | null) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => { await operatorLogin(email, password); onNotice(null); }, (err) => operatorErrorMessage(err, 'login'));
  };
  return (
    <Step title="Operator sign-in" sub="For the people who run the platform. Shop owners and staff sign in on the main app.">
      <Card>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email">
            <input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required data-testid="operator-email" />
          </Field>
          <Field label="Password">
            <input className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required data-testid="operator-password" />
          </Field>
          <ErrorBox text={error} />
          <Button type="submit" block size="lg" disabled={busy} data-testid="operator-signin">{busy ? 'Signing in…' : 'Continue'}</Button>
        </form>
      </Card>
      <p className="text-xs text-ink-faint">Forgot your password? Ask another operator to reset it from the backend command line.</p>
    </Step>
  );
}

/** First sign-in with a temporary password: choose your own. Ends the session; sign in again afterwards. */
function FirstPassword({ onDone, onNotice }: { onDone: () => void; onNotice: (t: string | null) => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const { busy, error, setError, run } = useSubmit();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (next !== repeat) { setError('The two new passwords are different.'); return; }
    void run(async () => { await operatorChangePassword({ currentPassword: current, newPassword: next }); onDone(); }, (err) => {
      if (!getOperatorSession()) onNotice('Your sign-in step expired. Sign in again with your temporary password.');
      return operatorErrorMessage(err, 'password');
    });
  };
  return (
    <Step title="Choose your password" sub="You signed in with a temporary password. Choose your own; you will then sign in again with it.">
      <Card>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Temporary password">
            <input className={inputCls} type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
          </Field>
          <Field label="New password" hint="At least 10 characters; not a common password, and not like your email.">
            <input className={inputCls} type="password" minLength={10} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required data-testid="operator-new-password" />
          </Field>
          <Field label="New password again">
            <input className={inputCls} type="password" minLength={10} value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" required />
          </Field>
          <ErrorBox text={error} />
          <Button type="submit" block size="lg" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</Button>
        </form>
      </Card>
    </Step>
  );
}

/** Authenticator set-up: QR code (and the key for manual entry), then the first 6-digit code. */
function Enrol({ onRecoveryCodes, onNotice }: { onRecoveryCodes: (codes: string[]) => void; onNotice: (t: string | null) => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');
  const { busy, error, setError, run } = useSubmit();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    operatorStartEnrolment().then(setSetup).catch((e) => {
      if (!getOperatorSession()) onNotice('Your sign-in step expired. Sign in again.');
      setError(operatorErrorMessage(e));
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!SIX_DIGITS.test(code.trim())) { setError('Enter the 6-digit code from your authenticator app.'); return; }
    void run(async () => { onRecoveryCodes(await operatorConfirmEnrolment(code)); }, (err) => {
      if (!getOperatorSession()) onNotice('Your sign-in step expired. Sign in again.');
      return operatorErrorMessage(err, 'code');
    });
  };

  return (
    <Step title="Set up your authenticator" sub="Every operator sign-in needs a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…).">
      <Card className="space-y-4">
        {!setup ? (
          error ? null : <div className="space-y-3" aria-busy="true" aria-label="Loading"><Skeleton className="mx-auto h-52 w-52" /><Skeleton className="h-10" /></div>
        ) : (
          <>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-soft">
              <li>Open your authenticator app and add an account.</li>
              <li>Scan this QR code, or type the key below.</li>
              <li>Enter the 6-digit code the app shows.</li>
            </ol>
            <div className="flex justify-center"><QrCode value={setup.otpauthUri} label="Authenticator set-up QR code" /></div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">Key (if you can&apos;t scan)</p>
              <p className="mt-1 select-all break-all rounded-lg bg-surface-sunk px-3 py-2 font-mono text-sm" data-testid="operator-secret">{setup.secret}</p>
            </div>
            <form onSubmit={submit} className="space-y-4">
              <Field label="6-digit code">
                <input className={cx(inputCls, 'font-mono tracking-widest')} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required data-testid="operator-enrol-code" />
              </Field>
              <ErrorBox text={error} />
              <Button type="submit" block size="lg" disabled={busy}>{busy ? 'Checking…' : 'Confirm'}</Button>
            </form>
          </>
        )}
        {!setup && <ErrorBox text={error} />}
      </Card>
    </Step>
  );
}

/** Shown once after set-up: the 10 recovery codes. They cannot be retrieved again. */
function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <Step title="Save your recovery codes" sub="If you lose your phone, one of these lets you sign in once and set up a new authenticator. They are shown only now and cannot be retrieved again.">
      <Card className="space-y-4">
        <ul className="grid grid-cols-2 gap-2 font-mono text-sm" data-testid="operator-recovery-codes">
          {codes.map((c) => <li key={c} className="select-all rounded-lg bg-surface-sunk px-3 py-2 text-center">{c}</li>)}
        </ul>
        <Button variant="secondary" block onClick={() => void navigator.clipboard?.writeText(codes.join('\n')).then(() => setCopied(true))}>
          {copied ? 'Copied' : 'Copy all codes'}
        </Button>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-1 h-5 w-5" checked={saved} onChange={(e) => setSaved(e.target.checked)} data-testid="operator-codes-saved" />
          <span>I have saved these codes somewhere safe (a password manager or a printed copy kept private).</span>
        </label>
        <Button block size="lg" disabled={!saved} onClick={onDone} data-testid="operator-codes-done">Continue</Button>
      </Card>
    </Step>
  );
}

/** The 6-digit code, or a recovery code (which replaces the authenticator). */
function Verify({ onNotice }: { onNotice: (t: string | null) => void }) {
  const [useRecovery, setUseRecovery] = useState(false);
  const [value, setValue] = useState('');
  const { busy, error, setError, run } = useSubmit();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    if (!useRecovery && !SIX_DIGITS.test(v)) { setError('Enter the 6-digit code from your authenticator app.'); return; }
    if (useRecovery && !v) { setError('Enter one of your recovery codes.'); return; }
    void run(async () => {
      const next = await operatorVerify(useRecovery ? { recoveryCode: v } : { code: v });
      if (next === 'mfa_enrolment_required') onNotice('Recovery code accepted. Your old authenticator and recovery codes no longer work: set up your authenticator again now.');
    }, (err) => {
      // five wrong codes end the pending session: back to the password step
      if (!getOperatorSession()) onNotice('Too many wrong codes, or the sign-in step expired. Sign in again.');
      return operatorErrorMessage(err, 'code');
    });
  };
  return (
    <Step title="Enter your code" sub={useRecovery ? 'Using a recovery code replaces your authenticator: you will set up a new one straight after.' : 'Open your authenticator app and enter the 6-digit code for Stock.'}>
      <Card>
        <form onSubmit={submit} className="space-y-4">
          <Field label={useRecovery ? 'Recovery code' : '6-digit code'} hint={useRecovery ? 'For example a1b2-c3d4-e5f6. Each one works once.' : 'Each code works once. If it is refused, wait for the next one.'}>
            <input
              className={cx(inputCls, 'font-mono tracking-widest')}
              inputMode={useRecovery ? 'text' : 'numeric'}
              autoComplete="one-time-code"
              maxLength={useRecovery ? 40 : 6}
              value={value}
              onChange={(e) => setValue(useRecovery ? e.target.value : e.target.value.replace(/\D/g, ''))}
              required
              data-testid="operator-code"
            />
          </Field>
          <ErrorBox text={error} />
          <Button type="submit" block size="lg" disabled={busy} data-testid="operator-verify">{busy ? 'Checking…' : 'Sign in'}</Button>
        </form>
      </Card>
      <div className="flex justify-between text-sm">
        <button type="button" className="font-semibold text-brand-700" onClick={() => { setUseRecovery((x) => !x); setValue(''); setError(null); }}>
          {useRecovery ? 'Use my authenticator instead' : 'Lost your phone? Use a recovery code'}
        </button>
        <button type="button" className="text-ink-soft" onClick={() => clearOperatorSession()}>Start again</button>
      </div>
    </Step>
  );
}

// ---------------------------------------------------------------------------------------------
// dashboard
// ---------------------------------------------------------------------------------------------

const STATUS_LABEL: Record<InviteStatus, { text: string; tone: 'ok' | 'neutral' | 'warn' | 'danger' | 'brand' }> = {
  UNUSED: { text: 'Waiting', tone: 'brand' },
  USED: { text: 'Registered', tone: 'ok' },
  EXPIRED: { text: 'Expired', tone: 'neutral' },
  REVOKED: { text: 'Revoked', tone: 'danger' },
};
const PAGE_SIZE = 20;

function Dashboard({ onNotice }: { onNotice: (t: string | null) => void }) {
  const session = useSyncExternalStore(onOperatorSessionChange, getOperatorSession, () => null);
  const [me, setMe] = useState<OperatorMe | null>(null);
  const [created, setCreated] = useState<CreatedRegistrationInvite | null>(null);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<RegistrationInvitePage | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'ALL' | InviteStatus>('ALL');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<RegistrationInvite | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);

  const ended = useCallback((e: unknown) => {
    if (!getOperatorSession()) onNotice('Your operator session ended. Sign in again.');
    return operatorErrorMessage(e);
  }, [onNotice]);

  useEffect(() => { operatorMe().then(setMe).catch(ended); }, [ended]);

  const load = useCallback(async (p: number) => {
    try {
      setData(await listRegistrationInvites(p, PAGE_SIZE));
      setListError(null);
    } catch (e) { setListError(ended(e)); }
  }, [ended]);
  useEffect(() => { void load(page); }, [page, load]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.items ?? []).filter((i) => (filter === 'ALL' || i.status === filter) && (!q || i.email.includes(q) || i.note.toLowerCase().includes(q)));
  }, [data, filter, query]);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const signOut = async () => { await operatorLogout().catch(() => undefined); onNotice('Signed out.'); };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">Registration invitations</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {me ? <>Signed in as <strong>{me.displayName}</strong> ({me.handle})</> : 'Signed in'}
            {session?.idleExpiresAt && <> · signs out after 15 minutes idle (now {fmtTime(session.idleExpiresAt)})</>}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => setConfirmAll(true)}>Sign out everywhere</Button>
          <Button variant="secondary" size="sm" onClick={() => void signOut()} data-testid="operator-signout">Sign out</Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-4">
          {created
            ? <OneTimeCode invite={created} onClose={() => setCreated(null)} />
            : <CreateInvite onCreated={(c) => { setCreated(c); setPage(1); void load(1); }} onError={ended} />}
        </div>

        <Card className="overflow-hidden p-0 lg:p-0">
          <div className="space-y-3 border-b border-line p-4">
            <input className={inputCls} placeholder="Find by email or note (this page)" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find invitations" />
            <div className="flex flex-wrap gap-2">
              {(['ALL', 'UNUSED', 'USED', 'EXPIRED', 'REVOKED'] as const).map((s) => (
                <Chip key={s} active={filter === s} onClick={() => setFilter(s)}>{s === 'ALL' ? 'All' : STATUS_LABEL[s].text}</Chip>
              ))}
            </div>
          </div>
          {listError && <div className="p-4"><ErrorBox text={listError} /></div>}
          {!data ? (
            !listError && <div className="p-4"><ListSkeleton rows={4} className="border-0 p-0 shadow-none" /></div>
          ) : rows.length === 0 ? (
            <p className="p-4 text-sm text-ink-soft">{data.total === 0 ? 'No invitations yet. Create the first one.' : 'Nothing matches on this page.'}</p>
          ) : (
            <ul className="divide-y divide-line" data-testid="operator-invites">
              {rows.map((i) => (
                <li key={i.id}>
                  <button className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-sunk" onClick={() => setDetail(i)}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{i.email}</p>
                      <p className="truncate text-xs text-ink-soft">{i.note || 'No note'} · by {i.issuedBy} · {i.status === 'UNUSED' ? `expires ${fmt(i.expiresAt)}` : `created ${fmt(i.createdAt)}`}</p>
                    </div>
                    <Badge tone={STATUS_LABEL[i.status].tone}>{STATUS_LABEL[i.status].text}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {data && pages > 1 && (
            <div className="flex items-center justify-between border-t border-line px-4 py-2 text-sm">
              <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Newer</Button>
              <span className="text-ink-soft">Page {page} of {pages}</span>
              <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Older</Button>
            </div>
          )}
        </Card>
      </div>

      <InviteDetail
        invite={detail}
        onClose={() => setDetail(null)}
        onChanged={(inv) => { setDetail(inv); void load(page); }}
        onError={ended}
      />
      <ConfirmSheet
        open={confirmAll}
        title="Sign out everywhere?"
        body="This ends every operator session you have open, including this one."
        confirmLabel="Sign out everywhere"
        cancelLabel="Cancel"
        onCancel={() => setConfirmAll(false)}
        onConfirm={() => { setConfirmAll(false); void operatorRevokeAll().catch(() => undefined).then(() => onNotice('Signed out everywhere.')); }}
      />
    </div>
  );
}

function CreateInvite({ onCreated, onError }: { onCreated: (c: CreatedRegistrationInvite) => void; onError: (e: unknown) => string }) {
  const [email, setEmail] = useState('');
  const [days, setDays] = useState('14');
  const [note, setNote] = useState('');
  const { busy, error, setError, run } = useSubmit();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(days);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Enter a valid email address.'); return; }
    if (!Number.isInteger(n) || n < 1 || n > 90) { setError('Valid for must be a whole number of days, from 1 to 90.'); return; }
    if (note.length > 200) { setError('The note can be at most 200 characters.'); return; }
    void run(async () => {
      onCreated(await createRegistrationInvite({ email, validityDays: n, note }));
      setEmail(''); setNote(''); setDays('14');
    }, onError);
  };
  return (
    <Card>
      <h2 className="text-lg font-bold">New invitation</h2>
      <p className="mt-1 text-sm text-ink-soft">Lets one business owner create their shop. Only this email address can use the code.</p>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <Field label="Owner's email">
          <input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="invite-email" />
        </Field>
        <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
          <Field label="Valid for (days)">
            <input className={inputCls} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} required data-testid="invite-days" />
          </Field>
          <Field label="Note (optional)" hint="For your records, e.g. the shop name.">
            <input className={inputCls} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} data-testid="invite-note" />
          </Field>
        </div>
        <ErrorBox text={error} />
        <Button type="submit" block disabled={busy} data-testid="invite-create">{busy ? 'Creating…' : 'Create invitation'}</Button>
      </form>
    </Card>
  );
}

const CODE_VISIBLE_MS = 5 * 60_000;

/** The code, shown once. Kept in component state only; cleared on close, unmount, or after 5 minutes. */
function OneTimeCode({ invite, onClose }: { invite: CreatedRegistrationInvite; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const t = setTimeout(onClose, CODE_VISIBLE_MS);
    return () => clearTimeout(t);
  }, [onClose]);
  return (
    <Card className="space-y-4 border-accent-400 ring-2 ring-accent-100">
      <div>
        <h2 className="text-lg font-bold">Invitation created</h2>
        <p className="mt-1 text-sm font-semibold text-warn-600">Copy this code now. It is shown only once and cannot be retrieved again.</p>
      </div>
      <p className="select-all break-all rounded-xl bg-ink px-4 py-3 font-mono text-base text-white" data-testid="invite-code">{invite.code}</p>
      <Button block onClick={() => void navigator.clipboard?.writeText(invite.code).then(() => setCopied(true))} data-testid="invite-copy">
        {copied ? 'Copied' : 'Copy code'}
      </Button>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        <dt className="text-ink-soft">For</dt><dd className="font-semibold break-all">{invite.email}</dd>
        <dt className="text-ink-soft">Expires</dt><dd>{fmt(invite.expiresAt)}</dd>
      </dl>
      <p className="text-sm text-ink-soft">
        No email is sent. Share the code privately with the owner, and tell them to sign up at the app&apos;s <strong>New business</strong> screen
        with <strong>{invite.email}</strong>: the code works only with that address.
      </p>
      <Button variant="secondary" block onClick={onClose}>Done</Button>
    </Card>
  );
}

function InviteDetail({ invite, onClose, onChanged, onError }: {
  invite: RegistrationInvite | null; onClose: () => void; onChanged: (i: RegistrationInvite) => void; onError: (e: unknown) => string;
}) {
  const [fresh, setFresh] = useState<RegistrationInvite | null>(null);
  const [confirm, setConfirm] = useState(false);
  const { busy, error, setError, run } = useSubmit();

  useEffect(() => {
    setFresh(null);
    setError(null);
    if (!invite) return;
    getRegistrationInvite(invite.id).then(setFresh).catch((e) => setError(onError(e)));
  }, [invite?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const i = fresh ?? invite;
  const revoke = () => {
    if (!i) return;
    setConfirm(false);
    void run(async () => { onChanged(await revokeRegistrationInvite(i.id)); }, (e) => {
      const m = operatorErrorMessage(e, 'revoke');
      if (getOperatorSession()) void getRegistrationInvite(i.id).then(setFresh).catch(() => undefined); // refresh after a 409
      return m;
    });
  };

  return (
    <>
      <Sheet open={!!invite} onClose={onClose} title="Invitation" footer={
        i?.status === 'UNUSED'
          ? <Button variant="danger" block disabled={busy} onClick={() => setConfirm(true)} data-testid="invite-revoke">Revoke</Button>
          : undefined
      }>
        {i && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 break-all font-semibold">{i.email}</p>
              <Badge tone={STATUS_LABEL[i.status].tone}>{STATUS_LABEL[i.status].text}</Badge>
            </div>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink-soft">Note</dt><dd>{i.note || '—'}</dd>
              <dt className="text-ink-soft">Issued by</dt><dd>{i.issuedBy}</dd>
              <dt className="text-ink-soft">Created</dt><dd>{fmt(i.createdAt)}</dd>
              <dt className="text-ink-soft">Expires</dt><dd>{fmt(i.expiresAt)}</dd>
              {i.usedAt && <><dt className="text-ink-soft">Registered</dt><dd>{fmt(i.usedAt)}</dd></>}
              {i.revokedAt && <><dt className="text-ink-soft">Revoked</dt><dd>{fmt(i.revokedAt)}</dd></>}
            </dl>
            <p className="text-xs text-ink-faint">The code itself is never shown again. If it was lost, create a new invitation for the same email and revoke this one.</p>
            <ErrorBox text={error} />
          </div>
        )}
      </Sheet>
      <ConfirmSheet
        open={confirm}
        title="Revoke this invitation?"
        body={<>The code for <strong>{i?.email}</strong> will stop working. This cannot be undone.</>}
        confirmLabel="Revoke"
        cancelLabel="Keep it"
        busy={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={revoke}
        testid="invite-revoke-confirm"
      />
    </>
  );
}
