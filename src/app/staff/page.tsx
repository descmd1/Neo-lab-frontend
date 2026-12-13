'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { ApiError, NetworkError, type StaffInvite, type StaffMember } from '@/lib/api/contract';
import { Badge, Button, Card, Chip, EmptyState, Field, PageHeader, Sheet, inputCls, useToast } from '@/components/ui';
import { useCan, useRole, useSession } from '@/lib/hooks';

/**
 * Staff and invites (FE-05.3, BE-06). Online only: invites are issued by the server.
 * Owner: managers and attendants. Manager: attendants only (the server enforces this too).
 */
export default function StaffPage() {
  const client = api();
  const role = useRole();
  const me = useSession()?.user.id;
  const canStaff = useCan('manageStaff');
  const toast = useToast();
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [invites, setInvites] = useState<StaffInvite[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [inviteRole, setInviteRole] = useState<'attendant' | 'manager'>('attendant');
  const [inviteeName, setInviteeName] = useState('');
  const [newCode, setNewCode] = useState<{ code: string; role: string; name: string | null; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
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

  if (!canStaff) return <EmptyState title="Owners and managers only" />;

  const createInvite = async () => {
    setBusy(true);
    try {
      const r = await client.createInvite(inviteRole, inviteeName.trim() || undefined);
      setNewCode({ code: r.code, role: r.role, name: r.inviteeName, expiresAt: r.expiresAt });
      setInviteeName('');
      await load();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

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
      <PageHeader title="Staff & invites" back="/more/" />
      {error && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert">{error}</p>}

      <Card>
        <h2 className="font-bold">Invite someone</h2>
        <div className="mt-3 flex gap-2">
          <Chip active={inviteRole === 'attendant'} onClick={() => setInviteRole('attendant')}>Attendant</Chip>
          {role === 'owner' && <Chip active={inviteRole === 'manager'} onClick={() => setInviteRole('manager')}>Manager</Chip>}
        </div>
        <div className="mt-3">
          <Field label="Their name (optional)">
            <input className={inputCls} value={inviteeName} onChange={(e) => setInviteeName(e.target.value)} />
          </Field>
        </div>
        <Button className="mt-3" onClick={createInvite} disabled={busy} data-testid="create-invite">Create invite code</Button>
        {newCode && (
          <div className="mt-4 rounded-xl bg-brand-50 p-3">
            <p className="text-sm">Send this code to {newCode.name ?? 'the new'} {newCode.role}. It is shown only once.</p>
            <p className="mt-2 select-all break-all font-mono text-lg font-bold" data-testid="invite-code">{newCode.code}</p>
            <p className="mt-1 text-xs text-ink-soft">They open the app, tap “Join a shop” and enter it. Expires {new Date(newCode.expiresAt).toLocaleString()}.</p>
            <Button size="sm" variant="secondary" className="mt-2" onClick={() => void navigator.clipboard?.writeText(newCode.code).then(() => toast({ text: 'Copied' }))}>Copy</Button>
          </div>
        )}
      </Card>

      {invites.length > 0 && (
        <Card className="p-0">
          <h2 className="px-4 pt-3 font-bold">Waiting to join</h2>
          <ul className="divide-y divide-line">
            {invites.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-4 py-3" data-testid="staff-invite">
                <div className="flex-1"><p className="font-medium">{i.inviteeName ?? 'Unnamed'}</p><p className="text-xs text-ink-soft">{i.role} · expires {new Date(i.expiresAt).toLocaleDateString()}</p></div>
                <Button size="sm" variant="ghost" onClick={() => act(() => client.revokeInvite(i.id), 'Invite cancelled')}>Cancel</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-0">
        <h2 className="px-4 pt-3 font-bold">People</h2>
        {!staff ? <p className="px-4 py-3 text-sm text-ink-soft">Loading…</p> : (
          <ul className="divide-y divide-line">
            {staff.map((m) => {
              const editable = m.id !== me && m.role !== 'owner' && (role === 'owner' || m.role === 'attendant');
              return (
                <li key={m.id} className="px-4 py-3" data-testid="staff-member" data-name={m.displayName} data-status={m.status}>
                  <div className="flex items-center gap-2">
                    <p className="flex-1 font-medium">{m.displayName}{m.id === me && <span className="text-ink-soft"> (you)</span>}</p>
                    <Badge tone={m.role === 'owner' ? 'brand' : 'neutral'}>{m.role}</Badge>
                    {m.status === 'deactivated' && <Badge tone="danger">deactivated</Badge>}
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
                          Make {m.role === 'manager' ? 'attendant' : 'manager'}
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
      <Sheet open={!!resetFor} onClose={() => setResetFor(null)} title={`Password reset code for ${resetFor?.name ?? ''}`}>
        {resetFor && (
          <div className="space-y-3 text-sm" data-testid="reset-code">
            <p className="text-center text-3xl font-bold tracking-widest tabular-nums" data-testid="reset-code-value">{resetFor.code}</p>
            <p className="text-ink-soft">They enter it with a new password. It works once and expires {new Date(resetFor.expiresAt).toLocaleString()}.</p>
            <Button block variant="secondary" onClick={() => setResetFor(null)}>Done</Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}
