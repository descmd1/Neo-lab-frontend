import type { CurrencyCode, Role } from '../api/contract';

/**
 * FE-05 form rules (sign-up, sign-in, join, invite). Pure, shared by screens and the mock backend.
 * Phone numbers must include the country code (E.164): the PRD targets Nigeria, Ghana and the UK/US
 * diaspora, so a local "080…" number is ambiguous.
 */

export const CURRENCIES: Array<{ code: CurrencyCode; label: string }> = [
  { code: 'NGN', label: 'Naira (₦)' },
  { code: 'GHS', label: 'Cedi (GH₵)' },
  { code: 'GBP', label: 'Pound (£)' },
  { code: 'USD', label: 'US dollar ($)' },
  { code: 'EUR', label: 'Euro (€)' },
];

export const MIN_PASSWORD = 8;

/** "+234 801-234 5678" → "+2348012345678"; "00233…" → "+233…". Null if not a full international number. */
export function normalisePhone(input: string): string | null {
  const s = input.trim().replace(/[\s\-().]/g, '');
  const intl = s.startsWith('00') ? `+${s.slice(2)}` : s;
  return /^\+[1-9]\d{7,14}$/.test(intl) ? intl : null;
}

type Errors = Record<string, string>;

export interface SignupForm { ownerName: string; phone: string; password: string; confirm: string; businessName: string; currency: CurrencyCode | '' }

/** Errors for one step of sign-up: 'you' (name, phone, password), 'shop', or 'currency'. */
export function checkSignup(f: SignupForm, step: 'you' | 'shop' | 'currency' | 'all'): Errors {
  const e: Errors = {};
  if (step === 'you' || step === 'all') {
    if (!f.ownerName.trim()) e.ownerName = 'Enter your name.';
    if (!normalisePhone(f.phone)) e.phone = 'Enter your phone number with the country code, e.g. +234 801 234 5678.';
    if (f.password.length < MIN_PASSWORD) e.password = `Use at least ${MIN_PASSWORD} characters.`;
    else if (f.password !== f.confirm) e.confirm = 'The two passwords are different.';
  }
  if ((step === 'shop' || step === 'all') && !f.businessName.trim()) e.businessName = 'Enter the name of your shop.';
  if ((step === 'currency' || step === 'all') && !CURRENCIES.some((c) => c.code === f.currency)) e.currency = 'Pick the money your shop uses.';
  return e;
}

export function checkLogin(f: { login: string; password: string }): Errors {
  const e: Errors = {};
  if (!f.login.trim()) e.login = 'Enter your phone number.';
  if (!f.password) e.password = 'Enter your password.';
  return e;
}

export function checkJoin(f: { code: string; phone: string; name: string; password: string }): Errors {
  const e: Errors = {};
  if (!/^\d{6}$/.test(f.code.trim())) e.code = 'The code has 6 numbers.';
  if (!normalisePhone(f.phone)) e.phone = 'Enter the phone number the owner used for your invite, with the country code.';
  if (f.password.length < MIN_PASSWORD) e.password = `Use at least ${MIN_PASSWORD} characters.`;
  return e;
}

export function checkInvite(f: { name: string; phone: string; role: string }, inviter: Role): Errors {
  const e: Errors = {};
  if (!f.name.trim()) e.name = 'Enter their name.';
  if (!normalisePhone(f.phone)) e.phone = 'Enter their phone number with the country code.';
  if (!invitableRoles(inviter).includes(f.role as Exclude<Role, 'owner'>)) e.role = 'Pick a role you can give.';
  return e;
}

/** Owner: manager or attendant. Manager: attendant only. Attendant: none. */
export function invitableRoles(inviter: Role): Array<Exclude<Role, 'owner'>> {
  return inviter === 'owner' ? ['manager', 'attendant'] : inviter === 'manager' ? ['attendant'] : [];
}
