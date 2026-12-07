import { describe, expect, it } from 'vitest';
import { normalisePhone, toInternationalPhone } from '@/lib/domain/auth';

describe('FE-05 phone rules', () => {
  it.each([
    ['+234 801 234 5678', '+2348012345678'], ['+44 7700-900123', '+447700900123'], ['00233241234567', '+233241234567'],
  ])('normalises %s', (input, out) => expect(normalisePhone(input)).toBe(out));
  it.each(['08012345678', '+0123456789', '+12', 'abc', ''])('rejects %s (country code needed)', (input) => expect(normalisePhone(input)).toBeNull());

  it.each([
    ['+234 801 234 5678', '+2348012345678'], ['2348012345678', '+2348012345678'], ['00447700900123', '+447700900123'],
  ])('sign-in screens: %s → %s', (input, out) => expect(toInternationalPhone(input)).toBe(out));
  it('sign-in screens: a local number starting with 0 is refused with how to fix it', () => {
    expect(() => toInternationalPhone('08012345678')).toThrow(/country code/);
    expect(() => toInternationalPhone('abc')).toThrow(/international format/);
  });
});
