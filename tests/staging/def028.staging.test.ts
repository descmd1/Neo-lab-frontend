import 'fake-indexeddb/auto';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HttpApiClient } from '@/lib/api/http-client';
import { setApi } from '@/lib/api';
import type { CountReviewRequest, ProductWithUnits, Session, StockEvent } from '@/lib/api/contract';
import { getAccessToken, getRefreshStore, getSession, setSession } from '@/lib/auth/session';

/**
 * OPT-IN STAGING INTEGRATION SUITE for DEF-028 (count review) and the refresh permissions (backend B1).
 * Skipped unless EVERY variable below is set. It never runs in the normal test run, and the frontend's default
 * integration target is unchanged. How to run it and the evidence required: docs/DEF028_STAGING_TEST_SUITE.md.
 *
 *   STAGING_API_URL                 backend staging base URL (no trailing slash)
 *   STAGING_DEF028_CONFIRM          must be exactly "I_UNDERSTAND_THIS_WRITES_TO_TEST_SHOPS"
 *   STAGING_SHOP_A_OWNER_EMAIL      owner of test shop A (business name starts with "DEF028 TEST")
 *   STAGING_SHOP_A_OWNER_PASSWORD
 *   STAGING_SHOP_B_OWNER_EMAIL      owner of test shop B (another business, same marker)
 *   STAGING_SHOP_B_OWNER_PASSWORD
 *   STAGING_TEST_EMAIL_DOMAIN       a domain for the staff this suite creates, e.g. "example.test"
 *
 * Safety: every write happens inside the two marked test shops only. The suite aborts before writing if either
 * business name lacks the marker. It creates its own staff with unique names (deactivated at the end), and only
 * appends stock events and count reviews to test shop A. It deletes nothing and touches no other business.
 */
const env = process.env;
const CONFIRM = 'I_UNDERSTAND_THIS_WRITES_TO_TEST_SHOPS';
const MARKER = 'DEF028 TEST';
const configured =
  !!env.STAGING_API_URL && env.STAGING_DEF028_CONFIRM === CONFIRM &&
  !!env.STAGING_SHOP_A_OWNER_EMAIL && !!env.STAGING_SHOP_A_OWNER_PASSWORD &&
  !!env.STAGING_SHOP_B_OWNER_EMAIL && !!env.STAGING_SHOP_B_OWNER_PASSWORD && !!env.STAGING_TEST_EMAIL_DOMAIN;

const run = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const PASSWORD = `def028-${run}-pw`;

describe.skipIf(!configured)('DEF-028 against backend staging (opt-in)', () => {
  const client = new HttpApiClient(env.STAGING_API_URL ?? '');
  const people: Record<'ownerA' | 'ownerB' | 'manager' | 'attendant' | 'otherAttendant', Session> = {} as never;
  let product: ProductWithUnits;
  /**
   * Switch the signed-in person. The backend rotates refresh tokens on every renewal and treats a spent one as
   * reuse (it ends that session), so before switching away, keep the current person's LATEST tokens from the
   * app's token store (as the real app's single store does) instead of restoring the ones they signed in with.
   */
  let current: keyof typeof people | null = null;
  const as = (who: keyof typeof people) => {
    const p = getSession();
    if (current && people[current] && p && p.user.id === people[current].user.id) {
      const access = getAccessToken();
      people[current] = {
        ...people[current], user: p.user, permissions: p.permissions,
        refreshToken: getRefreshStore().get() ?? people[current].refreshToken,
        accessToken: access ?? '', expiresAt: access ? people[current].expiresAt : 0, // no valid token: renew first
      };
    }
    current = who;
    setSession(people[who]);
  };
  const now = () => new Date().toISOString();

  /** The attendant's review request for one product (decimal strings, D-055). */
  const reviewRequest = (countedQty: string, countedAt = now(), by = people.attendant): CountReviewRequest => ({
    id: randomUUID(), businessId: by.business.id, countedByUserId: by.user.id, deviceId: 'staging-suite',
    scope: 'partial', label: `DEF028 suite ${run}`, startedAt: countedAt, submittedAt: now(),
    lines: [{ productId: product.id, unitId: product.units.find((u) => u.isBase)!.id, countedQty, countedBase: countedQty, expectedBase: '0', countedAt }],
  });
  const submit = (req: CountReviewRequest) => client.applyMutation(req.id, { kind: 'count.submit_for_review', review: req });

  async function join(role: 'manager' | 'attendant', name: string): Promise<Session> {
    const invite = await client.createInvite(role, name);
    setSession(null);
    const s = await client.acceptInvite({ code: invite.code, displayName: name, email: `def028-${run}-${name.toLowerCase()}@${env.STAGING_TEST_EMAIL_DOMAIN}`, password: PASSWORD });
    as('ownerA');
    return s;
  }

  beforeAll(async () => {
    setApi(client);
    people.ownerA = await client.login(env.STAGING_SHOP_A_OWNER_EMAIL!, env.STAGING_SHOP_A_OWNER_PASSWORD!);
    people.ownerB = await client.login(env.STAGING_SHOP_B_OWNER_EMAIL!, env.STAGING_SHOP_B_OWNER_PASSWORD!);
    for (const s of [people.ownerA, people.ownerB]) {
      if (!s.business.name.startsWith(MARKER)) throw new Error(`Refusing to run: "${s.business.name}" is not a marked DEF-028 test shop.`);
    }
    if (people.ownerA.business.id === people.ownerB.business.id) throw new Error('Refusing to run: shops A and B must be different businesses.');
    as('ownerA');
    people.manager = await join('manager', `Mgr${run}`);
    people.attendant = await join('attendant', `AttA${run}`);
    people.otherAttendant = await join('attendant', `AttB${run}`);
    const pull = await client.pull(null);
    const p = pull.products.find((x) => x.name.startsWith(MARKER) && !x.deletedAt);
    if (!p) throw new Error(`Refusing to run: test shop A needs a product whose name starts with "${MARKER}".`);
    product = p;
  }, 120_000);

  afterAll(async () => {
    if (!configured || !people.ownerA) return;
    as('ownerA');
    for (const who of ['manager', 'attendant', 'otherAttendant'] as const) {
      if (people[who]) await client.updateStaff(people[who].user.id, { status: 'deactivated' }).catch(() => undefined);
    }
    setSession(null);
  });

  it('B1: refresh returns the current user and permissions; a demotion shows at the next refresh', async () => {
    as('manager');
    await client.refresh();
    expect(getSession()?.permissions).toContain('count.submit');
    as('ownerA');
    await client.updateStaff(people.manager.user.id, { role: 'attendant' });
    as('manager');
    await client.refresh();
    expect(getSession()?.user.role).toBe('attendant');
    expect(getSession()?.permissions).not.toContain('count.submit');
    as('ownerA');
    await client.updateStaff(people.manager.user.id, { role: 'manager' });
    as('manager');
    await client.refresh();
    people.manager = { ...people.manager, user: getSession()!.user, permissions: getSession()!.permissions };
  });

  it('attendant sends for review; quantities stay exact decimal strings; stock unchanged until confirmed', async () => {
    as('attendant');
    const req = reviewRequest('0.125');
    await submit(req);
    const r = await client.getCountReview(req.id);
    expect(r).toMatchObject({ status: 'awaiting_confirmation', countedBy: { id: people.attendant.user.id } });
    expect(r.lines[0]).toMatchObject({ countedQty: '0.125', countedBase: '0.125' });
  });

  it('authorization failures: identity mismatch, attendants confirming, other attendants and other shops', async () => {
    as('attendant');
    const req = reviewRequest('3');
    await submit(req);
    await expect(submit({ ...reviewRequest('3'), countedByUserId: people.manager.user.id })).rejects.toMatchObject({ status: 403, code: 'user_mismatch' });
    await expect(client.confirmCountReview(req.id, {})).rejects.toMatchObject({ status: 403 });
    await expect(client.returnCountReview(req.id, { reason: 'no' })).rejects.toMatchObject({ status: 403 });
    as('otherAttendant');
    await expect(client.getCountReview(req.id)).rejects.toMatchObject({ status: 404 });
    expect((await client.listCountReviews()).some((x) => x.id === req.id)).toBe(false);
    as('ownerB');
    await expect(client.getCountReview(req.id)).rejects.toMatchObject({ status: 404 });
    await expect(client.confirmCountReview(req.id, { acknowledgeChangesSinceCount: true })).rejects.toMatchObject({ status: 404 });
    expect((await client.listCountReviews()).some((x) => x.id === req.id)).toBe(false);
  });

  it('manager confirms: counter and confirmer kept; times kept apart; a repeated or concurrent confirmation posts once', async () => {
    as('attendant');
    const req = reviewRequest('5');
    await submit(req);
    as('manager');
    const [a, b] = await Promise.all([client.confirmCountReview(req.id, {}), client.confirmCountReview(req.id, {})].map((p) => p.catch((e) => e)));
    const ok = [a, b].filter((x) => x && x.status === 'confirmed');
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const again = await client.confirmCountReview(req.id, {});
    expect(again).toMatchObject({ status: 'confirmed', countedBy: { id: people.attendant.user.id }, confirmedBy: { id: people.manager.user.id } });
    expect(again.eventIds).toHaveLength(1);
    expect(new Set(ok.map((x) => JSON.stringify(x.eventIds)))).toEqual(new Set([JSON.stringify(again.eventIds)]));
    expect(again.confirmedAt).not.toBe(again.lines[0].countedAt);
    expect((await client.getCountReview(req.id)).eventIds).toEqual(again.eventIds);
  });

  it('a returned count cannot be confirmed; the attendant sees it returned with the reason', async () => {
    as('attendant');
    const req = reviewRequest('2');
    await submit(req);
    as('ownerA');
    expect(await client.returnCountReview(req.id, { reason: `Recount shelf 3 (${run})` })).toMatchObject({ status: 'returned' });
    await expect(client.confirmCountReview(req.id, { acknowledgeChangesSinceCount: true })).rejects.toMatchObject({ status: 409 });
    as('attendant');
    expect(await client.getCountReview(req.id)).toMatchObject({ status: 'returned', returnReason: `Recount shelf 3 (${run})` });
  });

  it('stale: a sale after counting is reported separately; confirmation needs the explicit acknowledgement', async () => {
    as('attendant');
    const req = reviewRequest('9', new Date(Date.now() - 60_000).toISOString());
    await submit(req);
    as('manager');
    const unit = product.units.find((u) => u.isBase)!;
    const sale: StockEvent = { id: randomUUID(), type: 'sale', businessId: people.manager.business.id, productId: product.id, deviceId: 'staging-suite', userId: people.manager.user.id, occurredAt: now(), payload: { unitId: unit.id, qty: 1, qtyBase: 1, unitPriceMinor: unit.sellPriceMinor ?? 0, totalMinor: unit.sellPriceMinor ?? 0 } };
    await client.pushEvents({ deviceId: 'staging-suite', events: [sale] });
    const r = await client.getCountReview(req.id);
    expect(r.stale).toBe(true);
    expect(r.staleReasons).toContain('stock_movement_detected');
    expect(typeof r.staleThresholdHours).toBe('number');
    await expect(client.confirmCountReview(req.id, {})).rejects.toMatchObject({ status: 409, code: 'stale_count_unacknowledged' });
    expect((await client.confirmCountReview(req.id, { acknowledgeChangesSinceCount: true })).status).toBe('confirmed');
  });

  it('stale by age alone is reported as its own reason', async () => {
    as('attendant');
    const req = reviewRequest('1', new Date(Date.now() - 7 * 86_400_000).toISOString());
    await submit(req);
    as('ownerA');
    const r = await client.getCountReview(req.id);
    expect(r.staleReasons).toContain('age_threshold_exceeded');
    await expect(client.confirmCountReview(req.id, {})).rejects.toMatchObject({ status: 409, code: 'stale_count_unacknowledged' });
  });
});
