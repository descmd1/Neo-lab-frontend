'use client';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { ApiError, NetworkError, type StaffInvite, type StaffMember } from '@/lib/api/contract';
import { Badge, Button, Card, Chip, EmptyState, Field, PageHeader, Sheet, inputCls, useToast } from '@/components/ui';
import { roleLabel } from '@/lib/auth/roles';
import { Skeleton } from '@/components/ui';
import { suggestPassword, toInternationalPhone } from '@/lib/domain/auth';
import { useCan, useRole, useSession } from '@/lib/hooks';

/**
 * Staff (FE-05.3; backend D-073). The owner adds admins and staff; an admin adds staff (the server
 * enforces this too). A person is added directly with a temporary password: they sign in with it and
 * choose their own password straight away. Online only.
 */

interface Added { name: string; login: string; password: string; role: StaffMember['role'] }

export default function StaffPage() {
  const client = api();
  const role = useRole();
  const me = useSession()?.user.id;
  const canStaff = useCan('manageStaff');
  const toast = useToast();
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [invites, setInvites] = useState<StaffInvite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<Added | null>(null);
  /** DEF-020: the reset code is shown in the app's own sheet, never a native alert(). */
  const [resetFor, setResetFor] = useState<{ name: string; code: string; expiresAt: string } | null>(null);

  const fail = (e: unknown) => setError(e instanceof NetworkError ? 'You are offline. Staff can be managed when you are connected.' : e instanceof ApiError ? e.message : 'Something went wrong.');

  const load = useCallback(async () => {
    try {
      const [s, i] = await Promise.all([client.listStaff(), client.listInvites()]);
      setStaff(s);
      setInvites(i.filter((x) => x.status === 'pending'));
      setError(null);
    } catch (e) { fail(e); }
  }, [client]);

  useEffect(() => { void load(); }, [load]);

  if (!canStaff) return <EmptyState title="Owners and admins only" />;

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast({ text: ok }); await load(); } catch (e) { fail(e); }
  };

  const resetCode = async (m: StaffMember) => {
    try {
      const r = await client.issueResetCode(m.id);
      setResetFor({ name: m.displayName, code: r.code, expiresAt: r.expiresAt });
    } catch (e) { fail(e); }
  };

  return (
    <div className="space-y-4 lg:max-w-3xl">
      <PageHeader title="Staff" back="/more/" sub={role === 'owner' ? 'Add admins to help you run the shop, and staff to sell and count.' : 'Add staff to sell and count.'} />
      {error && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert">{error}</p>}

      {added
        ? <AddedCard added={added} onDone={() => setAdded(null)} />
        : <AddPerson canAddAdmin={role === 'owner'} onAdded={(a) => { setAdded(a); void load(); }} />}

      <Card className="p-0">
        <h2 className="px-4 pt-3 font-bold">People</h2>
        {!staff ? <div className="p-4 pt-3"><StaffRowsSkeleton /></div> : (
          <ul className="divide-y divide-line">
            {staff.map((m) => {
              const editable = m.id !== me && m.role !== 'owner' && (role === 'owner' || m.role === 'attendant');
              return (
                <li key={m.id} className="px-4 py-3" data-testid="staff-member" data-name={m.displayName} data-status={m.status}>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="flex-1 font-medium">{m.displayName}{m.id === me && <span className="text-ink-soft"> (you)</span>}</p>
                    <Badge tone={m.role === 'owner' ? 'brand' : 'neutral'}>{roleLabel(m.role)}</Badge>
                    {m.awaitingFirstSignIn && m.status === 'active' && <Badge tone="warn">Not signed in yet</Badge>}
                    {m.status === 'deactivated' && <Badge tone="danger">Deactivated</Badge>}
                  </div>
                  <p className="text-xs text-ink-soft">{m.email ?? m.phone}</p>
                  {editable && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {m.status === 'active'
                        ? <Button size="sm" variant="secondary" onClick={() => act(() => client.updateStaff(m.id, { status: 'deactivated' }), `${m.displayName} can no longer sign in`)}>Deactivate</Button>
                        : <Button size="sm" variant="secondary" onClick={() => act(() => client.updateStaff(m.id, { status: 'active' }), `${m.displayName} reactivated`)}>Reactivate</Button>}
                      {m.status === 'active' && <Button size="sm" variant="secondary" onClick={() => resetCode(m)}>Password reset code</Button>}
                      {role === 'owner' && m.status === 'active' && (
                        <Button size="sm" variant="ghost" onClick={() => act(() => client.updateStaff(m.id, { role: m.role === 'manager' ? 'attendant' : 'manager' }), 'Role changed')}>
                          Make {m.role === 'manager' ? 'staff' : 'admin'}
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {invites.length > 0 && (
        <Card className="p-0">
          <h2 className="px-4 pt-3 font-bold">Old invite codes</h2>
          <p className="px-4 text-xs text-ink-faint">Codes created before people could be added directly. Cancel any you no longer need.</p>
          <ul className="divide-y divide-line">
            {invites.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-4 py-3" data-testid="staff-invite">
                <div className="flex-1"><p className="font-medium">{i.inviteeName ?? 'Unnamed'}</p><p className="text-xs text-ink-soft">{roleLabel(i.role)} · expires {new Date(i.expiresAt).toLocaleDateString()}</p></div>
                <Button size="sm" variant="ghost" onClick={() => act(() => client.revokeInvite(i.id), 'Invite cancelled')}>Cancel</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Sheet open={!!resetFor} onClose={() => setResetFor(null)} title={`Password reset code for ${resetFor?.name ?? ''}`}>
        {resetFor && (
          <div className="space-y-3 text-sm" data-testid="reset-code">
            <p className="text-center text-3xl font-bold tracking-widest tabular-nums" data-testid="reset-code-value">{resetFor.code}</p>
            <p className="text-ink-soft">They enter it on the sign-in screen (&ldquo;Forgot your password?&rdquo;) with a new password. It works once and expires {new Date(resetFor.expiresAt).toLocaleString()}.</p>
            <Button block variant="secondary" onClick={() => setResetFor(null)}>Done</Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function AddPerson({ canAddAdmin, onAdded }: { canAddAdmin: boolean; onAdded: (a: Added) => void }) {
  const [newRole, setNewRole] = useState<'attendant' | 'manager'>('attendant');
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [password, setPassword] = useState(() => suggestPassword());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const c = contact.trim();
    const isEmail = c.includes('@');
    let phone: string | undefined;
    if (!isEmail) {
      try { phone = toInternationalPhone(c); } catch (err) { setError((err as Error).message); return; }
    }
    setBusy(true);
    try {
      const m = await api().createStaff({ role: newRole, displayName: name.trim(), email: isEmail ? c : undefined, phone, temporaryPassword: password });
      onAdded({ name: m.displayName, login: m.email ?? m.phone ?? c, password, role: m.role });
      setName(''); setContact(''); setPassword(suggestPassword());
    } catch (err) {
      setError(err instanceof NetworkError ? 'You are offline. People can be added when you are connected.' : err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally { setBusy(false); }
  };

  return (
    <Card>
      <h2 className="font-bold">Add a person</h2>
      <form onSubmit={(e) => void submit(e)} className="mt-3 space-y-4">
        <div className="flex gap-2" role="radiogroup" aria-label="Role">
          <Chip active={newRole === 'attendant'} onClick={() => setNewRole('attendant')} data-testid="add-role-staff">Staff</Chip>
          {canAddAdmin && <Chip active={newRole === 'manager'} onClick={() => setNewRole('manager')} data-testid="add-role-admin">Admin</Chip>}
        </div>
        <p className="text-xs text-ink-soft">
          {newRole === 'manager' ? 'An admin can do everything you can except manage other admins: products, deliveries, reports and staff.' : 'Staff can sell, record spoilage and count stock. They never see cost prices or reports.'}
        </p>
        <Field label="Their name">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required data-testid="add-name" />
        </Field>
        <Field label="Phone or email" hint="They sign in with this. Phone in international format, e.g. +2348012345678.">
          <input className={inputCls} value={contact} onChange={(e) => setContact(e.target.value)} required autoComplete="off" data-testid="add-contact" />
        </Field>
        <Field label="Temporary password" hint="They use it once to sign in, then choose their own.">
          <div className="flex gap-2">
            <input className={`${inputCls} font-mono`} value={password} minLength={10} onChange={(e) => setPassword(e.target.value)} required autoComplete="off" data-testid="add-password" />
            <Button type="button" variant="secondary" onClick={() => setPassword(suggestPassword())}>Suggest</Button>
          </div>
        </Field>
        {error && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert" data-testid="add-error">{error}</p>}
        <Button type="submit" block disabled={busy} data-testid="add-person">{busy ? 'Adding…' : `Add ${newRole === 'manager' ? 'admin' : 'staff'}`}</Button>
      </form>
    </Card>
  );
}

/** What to give the new person. Shown until "Done"; the password is not kept anywhere else. */
function AddedCard({ added, onDone }: { added: Added; onDone: () => void }) {
  const toast = useToast();
  const text = `Your Stock sign-in\nApp: ${typeof location === 'undefined' ? '' : location.origin}\nSign in with: ${added.login}\nTemporary password: ${added.password}\nYou'll choose your own password when you sign in.`;
  return (
    <div data-testid="added-card"><Card className="space-y-3 border-ok-600/40">
      <h2 className="font-bold">{added.name} has been added as {roleLabel(added.role).toLowerCase()}</h2>
      <p className="text-sm text-ink-soft">Give them these details privately (for example on WhatsApp). They choose their own password the first time they sign in.</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-xl bg-surface-sunk px-3 py-2 text-sm">
        <dt className="text-ink-soft">Sign in with</dt><dd className="break-all font-semibold" data-testid="added-login">{added.login}</dd>
        <dt className="text-ink-soft">Password</dt><dd className="break-all font-mono font-semibold" data-testid="added-password">{added.password}</dd>
      </dl>
      <div className="flex gap-2">
        <Button className="flex-1" onClick={() => void navigator.clipboard?.writeText(text).then(() => toast({ text: 'Copied' }))}>Copy details</Button>
        <Button className="flex-1" variant="secondary" onClick={onDone} data-testid="added-done">Done</Button>
      </div>
    </Card></div>
  );
}

function StaffRowsSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="space-y-2">
          <div className="flex items-center gap-2"><Skeleton className="h-4 flex-1" /><Skeleton className="h-5 w-14" /></div>
          <Skeleton className="h-3 w-40" />
        </div>
      ))}
    </div>
  );
}
