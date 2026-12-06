'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { ApiError, NetworkError } from '@/lib/api/contract';
import { signIn } from '@/lib/auth/account';
import { checkJoin, normalisePhone } from '@/lib/domain/auth';
import { Button, cx, Field, inputCls, PageHeader } from '@/components/ui';

/**
 * FE-05.3 Join a shop with the 6-digit code the owner or a manager shared.
 * Uses POST /auth/accept-invite, PENDING backend confirmation (readiness report §2 row 8).
 */
export default function JoinPage() {
  const [form, setForm] = useState({ code: '', phone: '', name: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = checkJoin(form);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await signIn(await api().acceptInvite({ code: form.code.trim(), phone: normalisePhone(form.phone)!, name: form.name.trim() || undefined, password: form.password }));
    } catch (err) {
      setErrors({ form: err instanceof NetworkError ? 'No internet. You need internet to join a shop.' : err instanceof ApiError ? err.message : 'Could not join. Try again.' });
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <PageHeader title="Join a shop" back="/welcome/" sub="Use the code the shop owner gave you." />
      {errors.form && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert" data-testid="join-error">{errors.form}</p>}
      <Field label="Invite code" error={errors.code}>
        <input value={form.code} onChange={(e) => set({ code: e.target.value.replace(/\D/g, '').slice(0, 6) })} inputMode="numeric" autoComplete="one-time-code" placeholder="6 numbers" className={cx(inputCls, 'text-center text-2xl tracking-[.4em] tabular-nums', errors.code && 'border-danger-600')} data-testid="join-code" />
      </Field>
      <Field label="Your phone number" hint="The number the owner used for your invite, with the country code" error={errors.phone}>
        <input value={form.phone} onChange={(e) => set({ phone: e.target.value })} inputMode="tel" autoComplete="tel" className={cx(inputCls, errors.phone && 'border-danger-600')} data-testid="join-phone" />
      </Field>
      <Field label="Your name (optional)" hint="Leave empty to use the name on the invite">
        <input value={form.name} onChange={(e) => set({ name: e.target.value })} autoComplete="name" className={inputCls} />
      </Field>
      <Field label="Choose a password" hint="At least 8 characters" error={errors.password}>
        <input type="password" value={form.password} onChange={(e) => set({ password: e.target.value })} autoComplete="new-password" className={cx(inputCls, errors.password && 'border-danger-600')} data-testid="join-password" />
      </Field>
      <Button type="submit" block size="lg" disabled={busy} data-testid="join-submit">{busy ? 'Joining…' : 'Join shop'}</Button>
    </form>
  );
}
