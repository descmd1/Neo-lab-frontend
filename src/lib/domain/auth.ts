import { ApiError, NetworkError } from '../api/contract';
/**
 * FE-05 phone rules. Pure, shared by the sign-in screens and the mock backend.
 * Phone numbers must include the country code (E.164): the PRD targets Nigeria, Ghana and the UK/US
 * diaspora, so a local "080…" number is ambiguous.
 */

/** "+234 801-234 5678" → "+2348012345678"; "00233…" → "+233…". Null if not a full international number. */
export function normalisePhone(input: string): string | null {
  const s = input.trim().replace(/[\s\-().]/g, '');
  const intl = s.startsWith('00') ? `+${s.slice(2)}` : s;
  return /^\+[1-9]\d{7,14}$/.test(intl) ? intl : null;
}

/**
 * For the sign-in screens: phone numbers must be international (E.164), e.g. +2348012345678. Accepts spaces,
 * dashes, "00" or a missing "+"; refuses a local number starting with 0, because the country is unknown.
 * Throws an Error with a message for the person.
 */
export function toInternationalPhone(raw: string): string {
  let p = raw.trim().replace(/[\s\-.()]/g, '');
  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  else if (/^[1-9]\d{6,14}$/.test(p)) p = `+${p}`;
  if (/^0\d+$/.test(p)) {
    throw new Error('Add your country code and drop the first 0, e.g. 08012345678 becomes +2348012345678.');
  }
  if (!/^\+[1-9]\d{6,14}$/.test(p)) {
    throw new Error('Enter the phone number in international format, e.g. +2348012345678.');
  }
  return p;
}

/** A registration code as issued by the platform operator: "reg." followed by 43 characters. */
export const REGISTRATION_CODE = /^reg\.[A-Za-z0-9_-]{43}$/;

/**
 * Plain-language messages for POST /auth/register failures, as agreed in the backend's
 * PLATFORM_OPERATOR_FRONTEND_API_HANDOVER.md §4. Returns null for anything else (the caller
 * falls back to its general message). A failed registration never spends the code.
 */
export function registrationErrorMessage(e: unknown): string | null {
  if (e instanceof NetworkError && e.message.startsWith('Server ')) {
    return 'The server had a problem. Your code has not been used, so it is safe to try again.';
  }
  if (!(e instanceof ApiError)) return null;
  if (e.code === 'invalid_code') return 'This code is not valid for this email address. Check both, or ask for a new code.';
  if (e.code === 'code_used') return 'This code has already been used.';
  if (e.code === 'code_expired') return 'This code has expired. Ask for a new one.';
  if (e.status === 409) return 'That email address already has an account. Sign in instead, or use a different email. Your code has not been used.';
  if (e.status === 429) return 'Too many attempts. Wait a little and try again.';
  return null; // validation_failed and password rules: the server's field messages are shown as they are
}

/**
 * A readable temporary password for a person added by an owner or admin (backend D-073): three groups
 * of four from an alphabet without look-alike characters (no 0/o, 1/l/i), e.g. "kx7p-m2qd-9wrt".
 * 14 characters, so it meets the 10-character minimum. Uses the browser's cryptographic randomness.
 */
export function suggestPassword(random: (n: number) => number = randomBelow): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => alphabet[random(alphabet.length)]).join('')).join('-');
}

function randomBelow(n: number): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]! % n;
}
