import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import { CountPermissionError, listCounts, returnCount } from '@/lib/counts/review';
import { db } from '@/lib/db/local-db';
import { fromDecimalString, toDecimalString } from '@/lib/domain/decimal';
import { submitCount } from '@/lib/sync/actions';
import { setNetworkSim } from '@/lib/api/mock/network';
import { registerAccountSetup, signInAs, uid } from './account-helpers';

/** DEF-028 guards added with the implementation (beyond the 19 acceptance tests). */
registerAccountSetup();

describe('DEF-028 decimal strings at the API boundary (D-055)', () => {
  it('converts exactly, at most 6 places, never exponent notation', () => {
    expect(['0.125', '12.5', '1000000', '0', '0.000001'].map((s) => toDecimalString(fromDecimalString(s)))).toEqual(['0.125', '12.5', '1000000', '0', '0.000001']);
    expect(toDecimalString(0.1 + 0.2)).toBe('0.3');
    expect(toDecimalString(-0)).toBe('0');
    expect(() => fromDecimalString('1e3')).toThrow();
    expect(() => fromDecimalString('0.1234567')).toThrow();
    expect(() => toDecimalString(Number.NaN)).toThrow();
  });
});

describe('DEF-028 service-layer guards', () => {
  it('an owner cannot confirm someone else\'s count through the direct path (submitCount): it must be sent for review', async () => {
    const amaka = await signInAs('attendant');
    const id = uid('count');
    const now = new Date().toISOString();
    await db().counts.put({ id, scope: 'partial', status: 'counting', startedAt: now, userId: amaka.user.id, productIds: [], label: 'x', lines: {} });
    await signInAs('owner');
    await expect(submitCount((await db().counts.get(id))!)).rejects.toBeInstanceOf(CountPermissionError);
    expect(await db().outbox.count()).toBe(0); // nothing queued
  });

  it('attendants cannot return counts; another attendant\'s draft is never listed', async () => {
    const amaka = await signInAs('attendant');
    const id = uid('count');
    const now = new Date().toISOString();
    await db().counts.put({ id, scope: 'partial', status: 'counting', startedAt: now, userId: 'someone-else', productIds: [], label: 'x', lines: {} });
    setNetworkSim({ offline: true });
    expect((await listCounts()).some((c) => c.id === id)).toBe(false);
    await expect(returnCount(id, 'no')).rejects.toBeInstanceOf(CountPermissionError);
    expect(amaka.user.role).toBe('attendant');
  });
});
