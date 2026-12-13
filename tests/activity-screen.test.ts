import 'fake-indexeddb/auto'; // must load before Dexie
import { describe, expect, it } from 'vitest';
import { ApiError, NetworkError, SessionExpiredError, type ActivityEntry, type ActivityPage, type ActivityQuery } from '@/lib/api/contract';
import { activityPage } from '@/lib/activity/entries';
import {
  ACTIVITY_KIND_LABEL, ACTIVITY_KINDS, ActivityFeed, activityValue, appendUnique, feedError, formatActivityTime,
} from '@/lib/activity/feed';
import { can, getSession, setSession } from '@/lib/auth/session';
import { acct, registerAccountSetup, signInAs } from './audit/account-helpers';

/**
 * FE-18.1 (Batch 4, DEF-007): the activity screen's rules. The screen shows GET /activity entries exactly as
 * returned, newest first, with "Load more" and filters for product, person and type; money only with the reader's
 * effective cost.view. The browser checks of the rendered screen are in e2e/activity.demo.spec.ts.
 */

// ---------- a fake shop: 60 entries by three people over two products, served with the real paging rules ----------

const PEOPLE = [['u-owner', 'Ngozi'], ['u-mgr', 'Tunde'], ['u-att', 'Amaka']] as const;
const KINDS = ['sale', 'stock_in', 'spoilage', 'product.update'] as const;
const ALL: ActivityEntry[] = Array.from({ length: 60 }, (_, i) => {
  const [userId, userName] = PEOPLE[i % 3];
  const kind = KINDS[i % 4];
  const productId = i % 2 ? 'p-garri' : 'p-yam';
  return {
    id: `e${String(i).padStart(2, '0')}`, at: new Date(Date.UTC(2026, 11, 1, 8) + i * 60_000).toISOString(), kind, userId, userName,
    productId, productName: productId === 'p-garri' ? 'Garri' : 'Yam', summary: `Entry ${i}`,
    ...(kind === 'product.update' ? {} : { qty: 1 + (i % 5), unitName: 'kg', valueMinor: 1000 * (i + 1) }),
  };
});

/** A server double: the FE-18.2 rules (filters, newest first, opaque page links, cost.view decides money). */
function server(opts: { canViewCost?: boolean } = {}) {
  const calls: ActivityQuery[] = [];
  const fetch = async (q: ActivityQuery): Promise<ActivityPage> => { calls.push(q); return activityPage(ALL, q, opts.canViewCost ?? true); };
  return { calls, fetch };
}

/** A fetch whose answers the test releases by hand, to put them in any order. */
function deferred() {
  const pending: Array<{ q: ActivityQuery; resolve: (p: ActivityPage) => void; reject: (e: unknown) => void }> = [];
  const fetch = (q: ActivityQuery) => new Promise<ActivityPage>((resolve, reject) => { pending.push({ q, resolve, reject }); });
  return { pending, fetch };
}

/** "Load more" until the last page. The demo seed's size depends on the date, so there is no small fixed page count;
 *  the limit only stops a broken feed from looping forever, and fails the test instead of stopping short. */
async function loadAll(feed: ActivityFeed) {
  for (let i = 0; feed.get().next; i++) {
    if (i >= 10_000) throw new Error('loadAll: still more pages after 10,000 "Load more"');
    await feed.loadMore();
  }
}
const newestFirst = (list: ActivityEntry[]) => list.every((e, i) => i === 0 || list[i - 1].at > e.at || (list[i - 1].at === e.at && list[i - 1].id > e.id));

describe('FE-18.1 activity screen: newest first and load more', () => {
  it('shows the first page newest first, then loads older pages until the last; every entry once, in order', async () => {
    const s = server();
    const feed = new ActivityFeed(s.fetch, 25);
    await feed.reload();
    expect(feed.get()).toMatchObject({ status: 'ready', more: 'idle' });
    expect(feed.get().entries.map((e) => e.id)).toEqual(ALL.slice(-25).reverse().map((e) => e.id));
    expect(feed.get().next).toBeDefined();
    await loadAll(feed);
    const ids = feed.get().entries.map((e) => e.id);
    expect(ids).toEqual([...ALL].reverse().map((e) => e.id));
    expect(new Set(ids).size).toBe(60);
    expect(feed.get().next).toBeUndefined();
    expect(s.calls.map((q) => [q.limit, !!q.before])).toEqual([[25, false], [25, true], [25, true]]);
  });

  it('shows entries exactly as the shop sent them: the actor is never replaced by the reader, nothing is added', async () => {
    const s = server();
    const feed = new ActivityFeed(s.fetch, 200);
    await feed.reload();
    expect(feed.get().entries).toEqual(activityPage(ALL, { limit: 200 }, true).entries);
  });

  it('a second "Load more" while one is on its way does nothing (no double page, no duplicates)', async () => {
    const d = deferred();
    const feed = new ActivityFeed(d.fetch, 25);
    const first = feed.reload();
    d.pending[0].resolve(activityPage(ALL, d.pending[0].q, true));
    await first;
    const a = feed.loadMore();
    const b = feed.loadMore();
    expect(d.pending).toHaveLength(2);
    expect(feed.get().more).toBe('loading');
    d.pending[1].resolve(activityPage(ALL, d.pending[1].q, true));
    await Promise.all([a, b]);
    expect(feed.get().entries).toHaveLength(50);
    expect(new Set(feed.get().entries.map((e) => e.id)).size).toBe(50);
  });

  it('never shows an entry twice, even if a page repeats entries already shown', async () => {
    const pages: ActivityPage[] = [
      { entries: [ALL[59], ALL[58], ALL[57]], next: 'n1' },
      { entries: [ALL[57], ALL[56], ALL[58], ALL[55]] },
    ];
    const feed = new ActivityFeed(async () => pages.shift()!, 3);
    await feed.reload();
    await feed.loadMore();
    expect(feed.get().entries.map((e) => e.id)).toEqual(['e59', 'e58', 'e57', 'e56', 'e55']);
    expect(appendUnique([ALL[1]], [ALL[1], ALL[2], ALL[2]]).map((e) => e.id)).toEqual(['e01', 'e02']);
  });

  it('an empty shop is "ready" with no entries and no next page', async () => {
    const feed = new ActivityFeed(async () => ({ entries: [] }));
    await feed.reload();
    expect(feed.get()).toMatchObject({ status: 'ready', entries: [], next: undefined });
  });
});

describe('FE-18.1 activity screen: filters with paging', () => {
  it('sends product, person and type with every page, and pages through only matching entries', async () => {
    const s = server();
    const feed = new ActivityFeed(s.fetch, 4);
    await feed.setFilters({ productId: 'p-yam', userId: 'u-att', type: 'sale' });
    await loadAll(feed);
    const want = ALL.filter((e) => e.productId === 'p-yam' && e.userId === 'u-att' && e.kind === 'sale').reverse();
    expect(want.length).toBe(5); // more than one page of 4
    expect(feed.get().entries.map((e) => e.id)).toEqual(want.map((e) => e.id));
    for (const q of s.calls) expect(q).toMatchObject({ productId: 'p-yam', userId: 'u-att', type: 'sale', limit: 4 });
  });

  it('changing a filter starts again from the first page: old entries and the old page link are dropped', async () => {
    const s = server();
    const feed = new ActivityFeed(s.fetch, 10);
    await feed.reload();
    await feed.loadMore();
    expect(feed.get().entries).toHaveLength(20);
    const changing = feed.setFilters({ userId: 'u-mgr' });
    expect(feed.get()).toMatchObject({ status: 'loading', entries: [], next: undefined, filters: { userId: 'u-mgr' } });
    await changing;
    expect(s.calls.at(-1)).toEqual({ userId: 'u-mgr', limit: 10 }); // no `before`: first page
    expect(feed.get().entries.every((e) => e.userId === 'u-mgr')).toBe(true);
    expect(feed.get().entries.map((e) => e.id)).toEqual(ALL.filter((e) => e.userId === 'u-mgr').reverse().slice(0, 10).map((e) => e.id));
  });

  it('clearing a filter (empty value) removes it from the query', async () => {
    const s = server();
    const feed = new ActivityFeed(s.fetch, 10);
    await feed.setFilters({ productId: 'p-yam', type: undefined, userId: '' });
    expect(s.calls.at(-1)).toEqual({ productId: 'p-yam', limit: 10 });
    await feed.setFilters({});
    expect(s.calls.at(-1)).toEqual({ limit: 10 });
  });

  it('drops a first page that arrives after the filter has changed again (answers in the wrong order)', async () => {
    const d = deferred();
    const feed = new ActivityFeed(d.fetch, 10);
    const a = feed.setFilters({ userId: 'u-owner' });
    const b = feed.setFilters({ userId: 'u-att' });
    d.pending[1].resolve(activityPage(ALL, d.pending[1].q, true));
    await b;
    d.pending[0].resolve(activityPage(ALL, d.pending[0].q, true)); // the older answer lands last
    await a;
    expect(feed.get().filters).toEqual({ userId: 'u-att' });
    expect(feed.get().entries.every((e) => e.userId === 'u-att')).toBe(true);
  });

  it('drops an older "Load more" page that arrives after the filter changed', async () => {
    const d = deferred();
    const feed = new ActivityFeed(d.fetch, 10);
    const first = feed.reload();
    d.pending[0].resolve(activityPage(ALL, d.pending[0].q, true));
    await first;
    const more = feed.loadMore(); // unfiltered page 2 on its way
    const change = feed.setFilters({ type: 'stock_in' });
    d.pending[2].resolve(activityPage(ALL, d.pending[2].q, true));
    await change;
    d.pending[1].resolve(activityPage(ALL, d.pending[1].q, true));
    await more;
    expect(feed.get().entries.every((e) => e.kind === 'stock_in')).toBe(true);
    expect(feed.get().more).toBe('idle');
  });

  it('offers a type filter for every kind of entry the contract can return', () => {
    expect(new Set(ACTIVITY_KINDS)).toEqual(new Set(Object.keys(ACTIVITY_KIND_LABEL)));
    for (const k of ['sale', 'sale_void', 'stock_in', 'spoilage', 'adjustment', 'count', 'count.submit_for_review', 'count.return', 'product.create',
      'product.update', 'product.delete', 'units.replace', 'supplier.upsert', 'po.upsert', 'audit.record', 'conflict.resolve']) {
      expect(ACTIVITY_KINDS, k).toContain(k);
    }
  });

  it('offers every person seen on any page in the person filter, the counter of a confirmed count included, by the shop\'s own ids', async () => {
    const counted: ActivityEntry = { ...ALL[0], id: 'c1', kind: 'count', userId: 'u-mgr', userName: 'Tunde', countedBy: { id: 'u-old', name: 'Bisi' } };
    const pages: ActivityPage[] = [{ entries: [counted, ALL[1]], next: 'n1' }, { entries: [ALL[2]] }, { entries: [] }];
    const feed = new ActivityFeed(async () => pages.shift()!);
    await feed.reload();
    await feed.loadMore();
    expect(new Map(feed.get().people)).toEqual(new Map([['u-mgr', 'Tunde'], ['u-old', 'Bisi'], [ALL[1].userId, ALL[1].userName], [ALL[2].userId, ALL[2].userName]]));
    await feed.setFilters({ userId: 'u-old' }); // people seen earlier stay offered after a filter change
    expect(feed.get().people.get('u-mgr')).toBe('Tunde');
  });
});

describe('FE-18.1 activity screen: loading, error and retry', () => {
  it('a first page that fails shows an error (network, sign-in, or the shop\'s own message); retry loads it', async () => {
    let fail: unknown = new NetworkError('Offline');
    const s = server();
    const feed = new ActivityFeed(async (q) => { if (fail) throw fail; return s.fetch(q); }, 25);
    await feed.reload();
    expect(feed.get()).toMatchObject({ status: 'error', error: { kind: 'network' }, entries: [] });
    fail = new ApiError(400, 'bad_request', 'This page link is not valid.');
    await feed.retry();
    expect(feed.get()).toMatchObject({ status: 'error', error: { kind: 'server', message: 'This page link is not valid.' } });
    fail = null;
    await feed.retry();
    expect(feed.get()).toMatchObject({ status: 'ready' });
    expect(feed.get().entries).toHaveLength(25);
    expect(feedError(new SessionExpiredError())).toMatchObject({ kind: 'session' });
    expect(feedError(new Error('boom')).kind).toBe('server');
  });

  it('a failed "Load more" keeps every loaded entry; retry asks for the same page again and continues', async () => {
    let failNext = false;
    const s = server();
    const feed = new ActivityFeed(async (q) => { if (failNext) { failNext = false; throw new NetworkError('Offline'); } return s.fetch(q); }, 25);
    await feed.reload();
    const link = feed.get().next;
    failNext = true;
    await feed.loadMore();
    expect(feed.get()).toMatchObject({ status: 'ready', more: 'error', moreError: { kind: 'network' }, next: link });
    expect(feed.get().entries).toHaveLength(25);
    await feed.retry();
    expect(s.calls.at(-1)?.before).toBe(link);
    expect(feed.get()).toMatchObject({ more: 'idle' });
    expect(feed.get().entries).toHaveLength(50);
  });

  it('is "loading" (not empty) while the first page is on its way', async () => {
    const d = deferred();
    const feed = new ActivityFeed(d.fetch);
    void feed.reload();
    expect(feed.get()).toMatchObject({ status: 'loading', entries: [] });
  });
});

describe('FE-18.1 activity screen: money only with cost.view', () => {
  const sale = ALL.find((e) => e.kind === 'sale')!;
  const delivery = ALL.find((e) => e.kind === 'stock_in')!;
  const spoilage = ALL.find((e) => e.kind === 'spoilage')!;

  it('labels the value by type (sale total, delivery cost, value at cost) for a reader with cost.view', () => {
    expect(activityValue(sale, true)).toEqual({ label: 'Sale total', minor: sale.valueMinor });
    expect(activityValue(delivery, true)).toEqual({ label: 'Delivery cost', minor: delivery.valueMinor });
    expect(activityValue(spoilage, true)).toEqual({ label: 'Value at cost', minor: spoilage.valueMinor });
    expect(activityValue(ALL.find((e) => e.kind === 'product.update')!, true)).toBeNull();
  });

  it('never shows a value without cost.view, even if one arrives by mistake', () => {
    for (const e of [sale, delivery, spoilage]) expect(activityValue(e, false)).toBeNull();
  });

  it('a page served without cost.view has no value on any entry (and the same entries otherwise)', async () => {
    const withCost = new ActivityFeed(server({ canViewCost: true }).fetch, 200);
    const without = new ActivityFeed(server({ canViewCost: false }).fetch, 200);
    await Promise.all([withCost.reload(), without.reload()]);
    expect(without.get().entries.some((e) => 'valueMinor' in e)).toBe(false);
    expect(without.get().entries.map((e) => e.id)).toEqual(withCost.get().entries.map((e) => e.id));
    expect(without.get().entries.map((e) => activityValue(e, false))).toEqual(without.get().entries.map(() => null));
  });

  it('formats the date and time in the shop\'s time zone, and survives an unknown zone', () => {
    expect(formatActivityTime('2026-12-01T08:05:00.000Z', 'Africa/Lagos', 'en-GB')).toMatch(/1 Dec 2026.*09:05/);
    expect(formatActivityTime('2026-12-01T08:05:00.000Z', 'Not/AZone', 'en-GB')).toMatch(/1 Dec 2026/);
    expect(formatActivityTime('not a date')).toBe('not a date');
  });
});

describe('FE-18.1 against the demo backend (GET /activity pending)', () => {
  registerAccountSetup();

  it('an attendant pages through the whole shop\'s activity: other people\'s entries, no values on any page, newest first, no duplicates', async () => {
    const amaka = await signInAs('attendant');
    const feed = new ActivityFeed((q) => acct.client.getActivity(q), 25);
    await feed.reload();
    await loadAll(feed);
    const list = feed.get().entries;
    expect(list.length).toBeGreaterThan(25);
    expect(new Set(list.map((e) => e.id)).size).toBe(list.length);
    expect(newestFirst(list)).toBe(true);
    expect(list.some((e) => e.userId !== amaka.user.id)).toBe(true);
    expect(JSON.stringify(list)).not.toContain('valueMinor');
    expect(can('attendant', 'viewCost')).toBe(false);
    expect(list.map((e) => activityValue(e, can('attendant', 'viewCost'))).filter(Boolean)).toEqual([]);
  });

  it('filters by product, person and type together, page by page, for an owner with cost.view', async () => {
    await signInAs('owner');
    const all = new ActivityFeed((q) => acct.client.getActivity(q), 200);
    await all.reload();
    await loadAll(all);
    const sale = all.get().entries.find((e) => e.kind === 'sale' && e.productId)!;
    const want = all.get().entries.filter((e) => e.kind === 'sale' && e.productId === sale.productId && e.userId === sale.userId);
    const feed = new ActivityFeed((q) => acct.client.getActivity(q), 2);
    await feed.setFilters({ productId: sale.productId, userId: sale.userId, type: 'sale' });
    await loadAll(feed);
    expect(feed.get().entries.map((e) => e.id)).toEqual(want.map((e) => e.id));
    expect(can('owner', 'viewCost')).toBe(true);
    expect(feed.get().entries.every((e) => activityValue(e, true)?.label === 'Sale total')).toBe(true);
  });

  it('an owner whose effective permissions do NOT include cost.view sees no values: the role alone never decides', async () => {
    const s = await signInAs('owner');
    setSession({ ...s, permissions: s.permissions!.filter((p) => p !== 'cost.view') });
    expect(getSession()?.user.role).toBe('owner');
    expect(can('owner', 'viewCost')).toBe(false);
    const feed = new ActivityFeed((q) => acct.client.getActivity(q), 50);
    await feed.setFilters({ type: 'sale' });
    expect(feed.get().entries.length).toBeGreaterThan(0);
    expect(feed.get().entries.map((e) => activityValue(e, can('owner', 'viewCost'))).filter(Boolean)).toEqual([]);
  });
});
