import { describe, expect, it } from 'vitest';
import { checkInvite, checkJoin, checkLogin, checkSignup, invitableRoles, normalisePhone, type SignupForm } from '@/lib/domain/auth';

describe('FE-05 form rules', () => {
  it.each([
    ['+234 801 234 5678', '+2348012345678'], ['+44 (0)7700-900123'.replace('(0)', ''), '+447700900123'], ['00233241234567', '+233241234567'],
  ])('normalises %s', (input, out) => expect(normalisePhone(input)).toBe(out));
  it.each(['08012345678', '+0123456789', '+12', 'abc', ''])('rejects %s (country code needed)', (input) => expect(normalisePhone(input)).toBeNull());

  const ok: SignupForm = { ownerName: 'Ada', phone: '+2348012345678', password: 'secret123', confirm: 'secret123', businessName: 'Ada Foods', currency: 'NGN' };
  it('sign-up checks each step', () => {
    expect(checkSignup(ok, 'all')).toEqual({});
    expect(Object.keys(checkSignup({ ...ok, ownerName: '', phone: '0801', password: 'short' }, 'you')).sort()).toEqual(['ownerName', 'password', 'phone']);
    expect(checkSignup({ ...ok, confirm: 'different' }, 'you')).toEqual({ confirm: 'The two passwords are different.' });
    expect(checkSignup({ ...ok, businessName: ' ' }, 'shop')).toHaveProperty('businessName');
    expect(checkSignup({ ...ok, currency: '' }, 'currency')).toHaveProperty('currency');
    expect(checkSignup({ ...ok, businessName: '' }, 'you')).toEqual({}); // only the current step
  });
  it('sign-in, join and invite checks', () => {
    expect(Object.keys(checkLogin({ login: '', password: '' }))).toEqual(['login', 'password']);
    expect(Object.keys(checkJoin({ code: '12345', phone: '0801', name: '', password: 'x' })).sort()).toEqual(['code', 'password', 'phone']);
    expect(checkJoin({ code: '123456', phone: '+447700900123', name: '', password: 'longenough' })).toEqual({});
    expect(checkInvite({ name: 'Kemi', phone: '+447700900123', role: 'manager' }, 'manager')).toHaveProperty('role');
    expect(checkInvite({ name: 'Kemi', phone: '+447700900123', role: 'attendant' }, 'manager')).toEqual({});
  });
  it('who can invite whom', () => {
    expect(invitableRoles('owner')).toEqual(['manager', 'attendant']);
    expect(invitableRoles('manager')).toEqual(['attendant']);
    expect(invitableRoles('attendant')).toEqual([]);
  });
});
