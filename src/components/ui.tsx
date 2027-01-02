'use client';
import Link from 'next/link';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { IconBack, IconX } from './icons';

/**
 * Shared primitives. Styling uses only semantic tokens from tailwind.config.ts so Waarith's
 * UI kit (FE-02) can restyle everything from one place.
 */

export function cx(...c: Array<string | false | null | undefined>): string {
  return c.filter(Boolean).join(' ');
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent';
export function Button({ variant = 'primary', size = 'md', className, block, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; block?: boolean }) {
  return (
    <button
      {...rest}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition duration-150 ease-smooth active:scale-[.98] disabled:opacity-40 disabled:active:scale-100',
        size === 'sm' && 'min-h-[40px] px-3 text-sm',
        size === 'md' && 'min-h-tap px-4 text-base',
        size === 'lg' && 'min-h-[56px] px-5 text-lg',
        variant === 'primary' && 'bg-brand-600 text-white hover:bg-brand-700',
        variant === 'accent' && 'bg-accent-400 text-ink hover:bg-accent-500',
        variant === 'secondary' && 'border border-line bg-white text-ink hover:bg-surface-sunk',
        variant === 'ghost' && 'text-brand-700 hover:bg-brand-50',
        variant === 'danger' && 'bg-danger-600 text-white',
        block && 'w-full',
        className,
      )}
    />
  );
}

export function Card({ children, className, as: As = 'div' }: { children: ReactNode; className?: string; as?: 'div' | 'section' | 'li' }) {
  // edge-to-edge cards (className "p-0", e.g. lists) keep no padding at every size
  const flush = /(^|\s)p-0(\s|$)/.test(className ?? '');
  return <As className={cx('rounded-xl2 border border-line bg-white shadow-card', !flush && 'p-4 lg:p-5', className)}>{children}</As>;
}

export function Badge({ tone = 'neutral', children, className }: { tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'brand'; children: ReactNode; className?: string }) {
  return (
    <span className={cx(
      'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
      tone === 'neutral' && 'bg-surface-sunk text-ink-soft',
      tone === 'ok' && 'bg-ok-100 text-ok-600',
      tone === 'warn' && 'bg-warn-100 text-warn-600',
      tone === 'danger' && 'bg-danger-100 text-danger-600',
      tone === 'brand' && 'bg-brand-100 text-brand-700',
      className,
    )}>{children}</span>
  );
}

export function Chip({ active, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      {...rest}
      className={cx(
        'min-h-[40px] shrink-0 rounded-full border px-3.5 text-sm font-semibold transition duration-150 ease-smooth',
        active ? 'border-brand-600 bg-brand-600 text-white' : 'border-line bg-white text-ink hover:border-brand-500',
        className,
      )}
    >{children}</button>
  );
}

export function PageHeader({ title, back, action, sub }: { title: string; back?: string; action?: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-4 flex items-start gap-2 lg:mb-7">
      {back && (
        <Link href={back} className="-ml-2 grid min-h-tap min-w-tap place-items-center rounded-full text-ink-soft hover:bg-surface-sunk" aria-label="Back">
          <IconBack />
        </Link>
      )}
      <div className="min-w-0 flex-1 pt-1.5">
        <h1 className="text-heading text-ink">{title}</h1>
        {sub && <p className="mt-0.5 text-sm text-ink-soft lg:mt-1 lg:text-body">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="rounded-xl2 border border-dashed border-line bg-white/60 px-5 py-8 text-center">
      <p className="font-semibold text-ink">{title}</p>
      {body && <p className="mx-auto mt-1 max-w-xs text-sm text-ink-soft">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'ok' | 'warn' | 'danger' }) {
  return (
    <div className="rounded-xl2 border border-line bg-white p-3.5 shadow-card lg:p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{label}</p>
      <p className={cx('mt-1 text-2xl font-bold tabular-nums lg:mt-2 lg:text-3xl', tone === 'danger' ? 'text-danger-600' : tone === 'warn' ? 'text-warn-600' : 'text-ink')}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-ink-soft">{sub}</p>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-xl bg-surface-sunk', className)} />;
}

/** Bottom sheet: thumb-reachable on phones, centred dialog on wider screens. */
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    ref.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal aria-label={title}>
      <button className="absolute inset-0 bg-ink/40" aria-label="Close" onClick={onClose} tabIndex={-1} />
      <div ref={ref} tabIndex={-1} className="relative flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-surface outline-none sm:rounded-3xl">
        <div className="flex items-center gap-2 border-b border-line px-5 py-3">
          <h2 className="flex-1 text-lg font-bold">{title}</h2>
          <button onClick={onClose} className="grid min-h-tap min-w-tap place-items-center rounded-full text-ink-soft hover:bg-surface-sunk" aria-label="Close"><IconX /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="border-t border-line px-5 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>
  );
}

/**
 * FE-06.2 / FE-13.2 (DEF-020): the app's own confirm dialog for destructive actions, instead of the browser's
 * window.confirm (inconsistent styling; some installed-PWA WebViews suppress it).
 */
export function ConfirmSheet({ open, title, body, confirmLabel, cancelLabel = 'Keep it', onConfirm, onCancel, busy, testid = 'confirm' }: {
  open: boolean; title: string; body: ReactNode; confirmLabel: string; cancelLabel?: string;
  onConfirm: () => void; onCancel: () => void; busy?: boolean; testid?: string;
}) {
  return (
    <Sheet open={open} onClose={onCancel} title={title} footer={
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={onCancel} disabled={busy} data-testid={`${testid}-cancel`}>{cancelLabel}</Button>
        <Button variant="danger" className="flex-1" onClick={onConfirm} disabled={busy} data-testid={`${testid}-ok`}>{confirmLabel}</Button>
      </div>
    }>
      <div className="text-sm text-ink-soft" data-testid={testid}>{body}</div>
    </Sheet>
  );
}

// ---------- toasts ----------

interface Toast { id: number; text: string; action?: { label: string; onClick: () => void }; tone?: 'ok' | 'danger' }
const ToastCtx = createContext<(t: Omit<Toast, 'id'>, ms?: number) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>, ms = 5000) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), ms);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-[84px] z-[60] lg:bottom-8 lg:left-64 flex flex-col items-center gap-2 px-4" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={cx('pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg', t.tone === 'danger' ? 'bg-danger-600' : 'bg-ink')}>
            <span className="flex-1">{t.text}</span>
            {t.action && (
              <button className="min-h-[36px] rounded-lg px-2 font-bold text-accent-400" onClick={() => { t.action!.onClick(); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/**
 * Sticky action bar for a form's main buttons: above the bottom tabs on phones, along the bottom
 * edge beside the sidebar on desktop (buttons right-aligned).
 */
export function ActionBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="fixed inset-x-0 bottom-[60px] z-20 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:bottom-0 lg:left-64 lg:px-8">
      <div className={cx('mx-auto max-w-2xl lg:mr-0 lg:max-w-md', className)}>{children}</div>
    </div>
  );
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold text-ink">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs font-medium text-danger-600">{error}</span> : hint ? <span className="mt-1 block text-xs text-ink-soft">{hint}</span> : null}
    </label>
  );
}

export const inputCls = 'block w-full min-h-tap rounded-xl border border-line bg-white px-3 text-base text-ink placeholder:text-ink-faint focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100';
