'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { ApiError, NetworkError } from '@/lib/api/contract';
import { signIn } from '@/lib/auth/account';
import { checkLogin } from '@/lib/domain/auth';
import { Button, cx, Field, inputCls, PageHeader } from '@/components/ui';

/** FE-05.2 Sign in. Signing in as someone else on a shared phone keeps their unsent changes held (FE-04.5). */
export default function LoginPage() {
  const [form, setForm] = useState({ login: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = checkLogin(form);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      await signIn(await api().login(form.login.trim(), form.password));
    } catch (err) {
      setErrors({ form: err instanceof NetworkError ? 'No internet. You need internet to sign in.' : err instanceof ApiError ? err.message : 'Could not sign in. Try again.' });
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <PageHeader title="Sign in" back="/welcome/" />
      {errors.form && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert" data-testid="login-error">{errors.form}</p>}
      <Field label="Phone number" hint="With the country code, e.g. +234 801 234 5678" error={errors.login}>
        <input value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} autoComplete="username" inputMode="tel" className={cx(inputCls, errors.login && 'border-danger-600')} data-testid="login-phone" />
      </Field>
      <Field label="Password" error={errors.password}>
        <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" className={cx(inputCls, errors.password && 'border-danger-600')} data-testid="login-password" />
      </Field>
      <Button type="submit" block size="lg" disabled={busy} data-testid="login-submit">{busy ? 'Signing in…' : 'Sign in'}</Button>
      <p className="text-center text-sm text-ink-soft">New here? <Link href="/signup/" className="font-semibold text-brand-700">Create your shop</Link></p>
    </form>
  );
}
