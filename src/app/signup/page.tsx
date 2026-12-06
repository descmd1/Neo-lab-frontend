'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { ApiError, NetworkError, type CurrencyCode } from '@/lib/api/contract';
import { signIn } from '@/lib/auth/account';
import { checkSignup, CURRENCIES, normalisePhone, type SignupForm } from '@/lib/domain/auth';
import { Button, Chip, cx, Field, inputCls, PageHeader } from '@/components/ui';
import { useOnline } from '@/lib/hooks';

/**
 * FE-05.2 Create your shop: you → shop → currency. One currency per business (PRD).
 * Uses POST /auth/signup, which is PENDING backend confirmation (readiness report §2 row 3).
 */
type Step = 'you' | 'shop' | 'currency';
const STEPS: Step[] = ['you', 'shop', 'currency'];

export default function SignupPage() {
  const online = useOnline();
  const [step, setStep] = useState<Step>('you');
  const [form, setForm] = useState<SignupForm>({ ownerName: '', phone: '', password: '', confirm: '', businessName: '', currency: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<SignupForm>) => setForm((f) => ({ ...f, ...patch }));
  const idx = STEPS.indexOf(step);

  const next = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = checkSignup(form, step);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (step !== 'currency') { setStep(STEPS[idx + 1]); return; }
    setBusy(true);
    try {
      const session = await api().signup({ ownerName: form.ownerName.trim(), phone: normalisePhone(form.phone)!, password: form.password, businessName: form.businessName.trim(), currency: form.currency as CurrencyCode });
      await signIn(session);
    } catch (err) {
      const msg = err instanceof NetworkError ? 'No internet. You need internet to create a shop.' : err instanceof ApiError ? err.message : 'Could not create the shop. Try again.';
      setErrors({ form: msg });
      if (err instanceof ApiError && err.code === 'phone_in_use') setStep('you');
      setBusy(false);
    }
  };

  return (
    <form onSubmit={next} className="space-y-4" noValidate>
      <PageHeader title="Create your shop" back={idx === 0 ? '/welcome/' : undefined} sub={`Step ${idx + 1} of 3`} />
      <div className="flex gap-1" aria-hidden>{STEPS.map((s, i) => <span key={s} className={cx('h-1.5 flex-1 rounded-full', i <= idx ? 'bg-brand-600' : 'bg-surface-sunk')} />)}</div>
      {errors.form && <p className="rounded-xl bg-danger-100 px-3 py-2 text-sm font-medium text-danger-600" role="alert" data-testid="signup-error">{errors.form}</p>}
      {!online && <p className="rounded-xl bg-warn-100 px-3 py-2 text-sm text-warn-600">You&apos;re offline. You need internet for the last step.</p>}

      {step === 'you' && (
        <>
          <Field label="Your name" error={errors.ownerName}>
            <input value={form.ownerName} onChange={(e) => set({ ownerName: e.target.value })} autoComplete="name" className={cx(inputCls, errors.ownerName && 'border-danger-600')} data-testid="signup-name" />
          </Field>
          <Field label="Phone number" hint="With the country code, e.g. +234 801 234 5678. You sign in with it." error={errors.phone}>
            <input value={form.phone} onChange={(e) => set({ phone: e.target.value })} inputMode="tel" autoComplete="tel" className={cx(inputCls, errors.phone && 'border-danger-600')} data-testid="signup-phone" />
          </Field>
          <Field label="Password" hint="At least 8 characters" error={errors.password}>
            <input type="password" value={form.password} onChange={(e) => set({ password: e.target.value })} autoComplete="new-password" className={cx(inputCls, errors.password && 'border-danger-600')} data-testid="signup-password" />
          </Field>
          <Field label="Password again" error={errors.confirm}>
            <input type="password" value={form.confirm} onChange={(e) => set({ confirm: e.target.value })} autoComplete="new-password" className={cx(inputCls, errors.confirm && 'border-danger-600')} data-testid="signup-confirm" />
          </Field>
        </>
      )}
      {step === 'shop' && (
        <Field label="Shop name" hint="Your staff will see this name" error={errors.businessName}>
          <input value={form.businessName} onChange={(e) => set({ businessName: e.target.value })} className={cx(inputCls, errors.businessName && 'border-danger-600')} data-testid="signup-shop" autoFocus />
        </Field>
      )}
      {step === 'currency' && (
        <div>
          <p className="mb-2 text-sm font-semibold">Which money does your shop use?</p>
          <p className="mb-3 text-xs text-ink-soft">Prices and reports use this. One currency per shop.</p>
          <div className="grid grid-cols-2 gap-2">
            {CURRENCIES.map((c) => <Chip key={c.code} active={form.currency === c.code} onClick={() => set({ currency: c.code })} className="min-h-tap" data-testid={`currency-${c.code}`}>{c.label}</Chip>)}
          </div>
          {errors.currency && <p className="mt-2 text-xs font-medium text-danger-600">{errors.currency}</p>}
        </div>
      )}

      <div className="flex gap-3 pt-2">
        {idx > 0 && <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={() => { setErrors({}); setStep(STEPS[idx - 1]); }}>Back</Button>}
        <Button type="submit" size="lg" className="flex-[2]" disabled={busy || (step === 'currency' && !online)} data-testid="signup-next">
          {step === 'currency' ? (busy ? 'Creating…' : 'Create shop') : 'Next'}
        </Button>
      </div>
    </form>
  );
}
