'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { ApiError, NetworkError, type Invite, type StaffMember } from '@/lib/api/contract';
import { checkInvite, invitableRoles, normalisePhone } from '@/lib/domain/auth';
import { Badge, Button, Card, Chip, cx, EmptyState, Field, inputCls, PageHeader, Sheet, Skeleton, useToast } from '@/components/ui';
import { useCan, useOnline, useSession } from '@/lib/hooks';

/**
 * FE-05.3 Staff: owners and managers see the shop's people, invite someone (a 6-digit code to share), and
 * remove people or cancel invites. Needs internet. Uses GET /staff, POST /staff/invites and
 * DELETE /staff/:id, all PENDING backend confirmation (readiness report §2 rows 5–7).
 */
export default function StaffPage() {
  const canManage = useCan('manageStaff');
  const session = useSession();
  const online = useOnline();
  const toast = useToast();
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [created, setCreated] = useState<Invite | null>(null);
  const [removing, setRemoving] = useState<StaffMember | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try { setStaff(await api().listStaff()); }
    catch (e) { setError(e instanceof NetworkError ? 'You need internet to see and change staff.' : e instanceof ApiError ? e.message : 'Could not load staff.'); }
  }, []);
  useEffect(() => { if (canManage) void load(); }, [canManage, load, online]);

  if (!canManage) {
    return <div><PageHeader title="Staff" back="/more/" /><EmptyState title="Only the owner or a manager can manage staff" /></div>;
  }

  const active = (staff ?? []).filter((s) => s.status === 'active');
  const invited = (staff ?? []).filter((s) => s.status === 'invited');

  return (
    <div className="space-y-4">
      <PageHeader title="Staff" back="/more/" sub={session?.business.name} action={<Button size="sm" onClick={() => setInviting(true)} disabled={!online} data-testid="invite-open">Invite</Button>} />
      {error ? (
        <EmptyState title="Can't show staff right now" body={error} action={<Button variant="secondary" onClick={load}>Try again</Button>} />
      ) : !staff ? (
        <div className="space-y-2"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
      ) : (
        <>
          <Card className="p-0">
            <ul className="divide-y divide-line" data-testid="staff-list">
              {active.map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{s.name}{s.id === session?.user.id ? ' (you)' : ''}</p>
                    <p className="truncate text-xs text-ink-faint">{s.phone}</p>
                  </div>
                  <Badge tone={s.role === 'owner' ? 'brand' : 'neutral'}>{s.role}</Badge>
                  {s.role !== 'owner' && s.id !== session?.user.id && invitableRoles(session!.user.role).includes(s.role as 'manager' | 'attendant') && (
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(s)} disabled={!online}>Remove</Button>
                  )}
                </li>
              ))}
            </ul>
          </Card>
          {invited.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-bold text-ink-soft">Invited, not joined yet</h2>
              <Card className="p-0">
                <ul className="divide-y divide-line" data-testid="invite-list">
                  {invited.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{s.name}</p>
                        <p className="truncate text-xs text-ink-faint">{s.phone} · {s.role}</p>
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => setRemoving(s)} disabled={!online}>Cancel invite</Button>
                    </li>
                  ))}
                </ul>
              </Card>
            </section>
          )}
          {!online && <p className="text-center text-xs text-ink-faint">You&apos;re offline. Changes to staff need internet.</p>}
        </>
      )}

      <Sheet open={inviting} onClose={() => { setInviting(false); setCreated(null); }} title={created ? 'Share this code' : 'Invite someone'}>
        {created ? <InviteCode invite={created} shop={session?.business.name ?? ''} onDone={() => { setInviting(false); setCreated(null); }} />
          : <InviteForm onCreated={(i) => { setCreated(i); void load(); }} />}
      </Sheet>

      <Sheet open={!!removing} onClose={() => setRemoving(null)} title={removing?.status === 'invited' ? 'Cancel this invite?' : `Remove ${removing?.name}?`}>
        {removing && (
          <div className="space-y-3">
            <p className="text-sm text-ink-soft">{removing.status === 'invited' ? 'The code will stop working.' : `${removing.name} won't be able to sign in or send changes any more. What they already recorded stays.`}</p>
            <Button block variant="danger" data-testid="remove-confirm" onClick={async () => {
              try { await api().revokeStaff(removing.id); toast({ text: removing.status === 'invited' ? 'Invite cancelled.' : `${removing.name} removed.` }); setRemoving(null); void load(); }
              catch (e) { toast({ text: e instanceof ApiError ? e.message : 'Needs internet.', tone: 'danger' }); }
            }}>{removing.status === 'invited' ? 'Cancel invite' : 'Remove'}</Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function InviteForm({ onCreated }: { onCreated: (i: Invite) => void }) {
  const role = useSession()!.user.role;
  const roles = invitableRoles(role);
  const [form, setForm] = useState({ name: '', phone: '', role: roles[roles.length - 1] ?? 'attendant' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = checkInvite(form, role);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try { onCreated(await api().createInvite({ name: form.name.trim(), phone: normalisePhone(form.phone)!, role: form.role })); }
    catch (err) { setErrors({ form: err instanceof NetworkError ? 'You need internet to invite someone.' : err instanceof ApiError ? err.message : 'Could not create the invite.' }); }
    finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {errors.form && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert">{errors.form}</p>}
      <Field label="Their name" error={errors.name}>
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={cx(inputCls, errors.name && 'border-danger-600')} data-testid="invite-name" />
      </Field>
      <Field label="Their phone number" hint="With the country code. They'll use it to join." error={errors.phone}>
        <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" className={cx(inputCls, errors.phone && 'border-danger-600')} data-testid="invite-phone" />
      </Field>
      <div>
        <p className="mb-1.5 text-sm font-semibold">What they can do</p>
        <div className="flex gap-2">
          {roles.map((r) => <Chip key={r} active={form.role === r} onClick={() => setForm({ ...form, role: r })} data-testid={`invite-role-${r}`}>{r === 'manager' ? 'Manager' : 'Attendant'}</Chip>)}
        </div>
        <p className="mt-1.5 text-xs text-ink-soft">{form.role === 'manager' ? 'Managers can do everything except remove the owner.' : 'Attendants sell, count and record deliveries. They never see cost prices or profit.'}</p>
      </div>
      <Button type="submit" block disabled={busy} data-testid="invite-submit">{busy ? 'Creating…' : 'Create invite code'}</Button>
    </form>
  );
}

function InviteCode({ invite, shop, onDone }: { invite: Invite; shop: string; onDone: () => void }) {
  const text = `Join ${shop} on Stock: open the app, tap "I have an invite code" and enter ${invite.code} with your phone number ${invite.phone}.`;
  return (
    <div className="space-y-4 text-center">
      <p className="text-sm text-ink-soft">Give this code to {invite.name}. It works once, with their phone number, until {new Date(invite.expiresAt).toLocaleDateString()}.</p>
      <p className="text-4xl font-bold tabular-nums tracking-[.3em]" data-testid="invite-code">{invite.code}</p>
      {typeof navigator !== 'undefined' && 'share' in navigator && (
        <Button block variant="secondary" onClick={() => void navigator.share({ text }).catch(() => undefined)}>Share</Button>
      )}
      <Button block onClick={onDone}>Done</Button>
    </div>
  );
}
