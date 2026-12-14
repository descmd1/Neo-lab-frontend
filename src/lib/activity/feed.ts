import {
  ApiError, NetworkError, SessionExpiredError,
  type ActivityEntry, type ActivityKind, type ActivityPage, type ActivityQuery,
} from '../api/contract';

/**
 * ACTIVITY SCREEN STATE (FE-18.1, DEF-007). Framework-free so the rules can be tested without a browser:
 *  - entries are shown exactly as the API returns them, newest first; nothing is invented, relabelled or
 *    re-attributed (the actor is the entry's own `userName`, never the person reading);
 *  - a filter change starts again from the first page; a page that arrives for an older filter, or for a page
 *    link that is no longer the current one, is dropped;
 *  - "Load more" uses the `next` link of the last page and never adds an entry twice;
 *  - a failed first page and a failed "Load more" are separate states, so loaded entries are never thrown away.
 * Financial values: see `activityValue` (only with the caller's effective `viewCost`).
 */

export const ACTIVITY_SCREEN_PAGE_SIZE = 25;

export interface ActivityFilters { productId?: string; userId?: string; type?: ActivityKind }

/** Why a load failed. `network`: the shop could not be reached (offline, or no answer). */
export interface FeedError { kind: 'network' | 'session' | 'server'; message: string }

export interface FeedState {
  filters: ActivityFilters;
  entries: ActivityEntry[];
  /** the link to the next (older) page; absent on the last page */
  next?: string;
  /** the first page of the current filters */
  status: 'loading' | 'ready' | 'error';
  error?: FeedError;
  /** "Load more" */
  more: 'idle' | 'loading' | 'error';
  moreError?: FeedError;
  /** everyone named (actor or counter) on any page seen on this screen, for the person filter; ids exactly as the shop sent them */
  people: ReadonlyMap<string, string>;
}

export function feedError(e: unknown): FeedError {
  if (e instanceof NetworkError) return { kind: 'network', message: "The shop couldn't be reached." };
  if (e instanceof SessionExpiredError) return { kind: 'session', message: 'Your sign-in has expired. Sign in again to see activity.' };
  if (e instanceof ApiError) return { kind: 'server', message: e.message || 'The shop could not load the activity.' };
  return { kind: 'server', message: 'Something went wrong while loading the activity.' };
}

/** `a` followed by every entry of `b` whose id is not already shown. */
export function appendUnique(a: ActivityEntry[], b: ActivityEntry[]): ActivityEntry[] {
  const seen = new Set(a.map((e) => e.id));
  const out = [...a];
  for (const e of b) if (!seen.has(e.id)) { seen.add(e.id); out.push(e); }
  return out;
}

const clean = (f: ActivityFilters): ActivityFilters => ({
  ...(f.productId ? { productId: f.productId } : {}),
  ...(f.userId ? { userId: f.userId } : {}),
  ...(f.type ? { type: f.type } : {}),
});

export class ActivityFeed {
  private state: FeedState;
  private listeners = new Set<() => void>();
  /** bumped on every first-page load; answers for an older generation are dropped */
  private gen = 0;

  constructor(private readonly fetchPage: (q: ActivityQuery) => Promise<ActivityPage>, private readonly limit = ACTIVITY_SCREEN_PAGE_SIZE) {
    this.state = { filters: {}, entries: [], status: 'loading', more: 'idle', people: new Map() };
  }

  get = (): FeedState => this.state;
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };

  private set(patch: Partial<FeedState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  private remember(entries: ActivityEntry[]): ReadonlyMap<string, string> {
    const people = new Map(this.state.people);
    for (const e of entries) {
      people.set(e.userId, e.userName);
      if (e.countedBy) people.set(e.countedBy.id, e.countedBy.name);
    }
    return people;
  }

  /** New filters: back to the first page, previous entries cleared so they can't be mistaken for matches. */
  setFilters(filters: ActivityFilters): Promise<void> {
    return this.loadFirst(clean(filters));
  }

  /** Loads the first page of the current filters again. */
  reload(): Promise<void> {
    return this.loadFirst(this.state.filters);
  }

  /** Retries whatever failed: the first page, or the last "Load more". */
  retry(): Promise<void> {
    if (this.state.status === 'error') return this.reload();
    if (this.state.more === 'error') return this.loadMore();
    return Promise.resolve();
  }

  private async loadFirst(filters: ActivityFilters): Promise<void> {
    const gen = ++this.gen;
    this.set({ filters, entries: [], next: undefined, status: 'loading', error: undefined, more: 'idle', moreError: undefined });
    try {
      const page = await this.fetchPage({ ...filters, limit: this.limit });
      if (gen !== this.gen) return;
      this.set({ entries: appendUnique([], page.entries), next: page.next, status: 'ready', people: this.remember(page.entries) });
    } catch (e) {
      if (gen !== this.gen) return;
      this.set({ status: 'error', error: feedError(e) });
    }
  }

  /** The next (older) page of the same filters. Does nothing while a page is loading or after the last page. */
  async loadMore(): Promise<void> {
    const s = this.state;
    if (s.status !== 'ready' || !s.next || s.more === 'loading') return;
    const gen = this.gen;
    const before = s.next;
    this.set({ more: 'loading', moreError: undefined });
    try {
      const page = await this.fetchPage({ ...s.filters, before, limit: this.limit });
      if (gen !== this.gen || this.state.next !== before) return;
      this.set({ entries: appendUnique(this.state.entries, page.entries), next: page.next, more: 'idle', people: this.remember(page.entries) });
    } catch (e) {
      if (gen !== this.gen) return;
      this.set({ more: 'error', moreError: feedError(e) });
    }
  }
}

// ---------- presentation rules ----------

/** Every kind the contract can return, in plain words, for the type filter. */
export const ACTIVITY_KIND_LABEL: Record<ActivityKind, string> = {
  sale: 'Sales',
  sale_void: 'Undone sales',
  stock_in: 'Deliveries',
  spoilage: 'Thrown away',
  adjustment: 'Stock adjustments',
  count: 'Stock counts',
  'count.submit_for_review': 'Counts sent for review',
  'count.return': 'Counts sent back',
  'product.create': 'Products added',
  'product.update': 'Product edits',
  'product.delete': 'Products deleted',
  'products.createMany': 'Products added from the list',
  'units.replace': 'Unit changes',
  'supplier.upsert': 'Suppliers',
  'po.upsert': 'Purchase orders',
  'audit.record': 'Unsent changes thrown away',
  'conflict.resolve': 'Stock problems sorted out',
};

export const ACTIVITY_KINDS = Object.keys(ACTIVITY_KIND_LABEL) as ActivityKind[];

const VALUE_LABEL: Partial<Record<ActivityKind, string>> = { sale: 'Sale total', stock_in: 'Delivery cost', spoilage: 'Value at cost' };

/**
 * The financial value of an entry, only for a reader whose EFFECTIVE permissions include cost.view (`viewCost`).
 * The server already leaves `valueMinor` out for everyone else; this is the second check, so a value that
 * arrives by mistake is still never shown.
 */
export function activityValue(e: ActivityEntry, canViewCost: boolean): { label: string; minor: number } | null {
  if (!canViewCost || typeof e.valueMinor !== 'number') return null;
  return { label: VALUE_LABEL[e.kind] ?? 'Value', minor: e.valueMinor };
}

/** Date and time of an entry in the shop's time zone (falls back to the phone's when it is unknown or invalid). */
export function formatActivityTime(at: string, timeZone?: string, locale?: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' };
  try { return d.toLocaleString(locale, { ...opts, timeZone }); } catch { return d.toLocaleString(locale, opts); }
}
