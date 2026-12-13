import type { ActivityEntry, ActivityKind, DeviceAuditRecord, ProductWithUnits } from '../api/contract';
import type { OutboxEntry } from '../db/local-db';
import type { ProjectionState } from '../domain/projection';
import { eventEntry, logEntry, mutationLogItem, withoutFinancials, type ActivityContext } from './entries';
import type { ActivityFilters } from './feed';

/**
 * FE-18.3 (Batch 4): the activity that exists only on THIS phone, shown on the Activity screen above the shop's list.
 *  - "On this phone, not sent yet": outbox changes the shop doesn't have yet (waiting, being sent, or refused), of
 *    the signed-in shop only. Each keeps the person who made it (the outbox entry's own `userId`), never the reader.
 *  - "Thrown away on this phone": the device's discard records (`deviceAudit`, shared phones, FE-04.5): who threw
 *    away whose unsent changes, and when. They never contain cost.
 * The same rules as the shop's list: entries are built by the FE-18.2 functions, and money is removed unless the
 * reader's effective permissions include cost.view. Shared-phone rule (FE-04.5, plan §2.2 rule 4): someone else's
 * held changes show their kind only (no product, quantity or value) unless the reader may act on held changes
 * (`deleteRecords`, owners and managers); the same applies to the items of someone else's discard record.
 */

/** Outbox statuses the shop doesn't have yet (same as sign-out's "not sent yet"). `acked` is already on the shop. */
const UNSENT: OutboxEntry['status'][] = ['pending', 'sending', 'rejected'];

export type LocalStatus = 'waiting' | 'sending' | 'refused';
const STATUS: Record<string, LocalStatus> = { pending: 'waiting', sending: 'sending', rejected: 'refused' };

export interface LocalActivityEntry extends ActivityEntry {
  status: LocalStatus;
  /** someone else's change, held on this phone until they sign in again */
  held: boolean;
}

export interface DiscardActivityEntry extends ActivityEntry {
  kind: 'audit.record';
  /** whose changes were thrown away */
  ofUserId: string;
  ofUserName: string;
  counts: Record<string, number>;
  /** what was thrown away; absent when the reader may not see someone else's details */
  items?: DeviceAuditRecord['items'];
  /** its copy for the shop is still waiting in the outbox */
  notSentYet: boolean;
}

export interface LocalActivityInput {
  me: { userId: string; userName: string; businessId: string };
  outbox: OutboxEntry[];
  deviceAudit: DeviceAuditRecord[];
  products: ProductWithUnits[];
  state?: ProjectionState;
  /** the shop's people (pulled), for the names of other people's held changes */
  names: Map<string, string>;
  canViewCost: boolean;
  /** may see the details of someone else's held changes (`deleteRecords`) */
  canSeeOthersDetails: boolean;
  filters?: ActivityFilters;
  /** ids already in the shop's list on screen: a change that has just reached the shop is not shown twice */
  serverIds?: ReadonlySet<string>;
}

const shopOf = (o: OutboxEntry) => o.businessId ?? o.event?.businessId;
const newestFirst = (a: { at: string; id: string }, b: { at: string; id: string }) =>
  a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1;

function matches(e: { userId: string; kind: ActivityKind; productId?: string }, f: ActivityFilters | undefined): boolean {
  return (!f?.userId || e.userId === f.userId) && (!f?.type || e.kind === f.type) && (!f?.productId || e.productId === f.productId);
}

/** The phone's unsent changes and discard records for the signed-in shop, newest first, filtered like the shop's list. */
export function localActivity(input: LocalActivityInput): { unsent: LocalActivityEntry[]; discards: DiscardActivityEntry[] } {
  const { me } = input;
  const names = new Map(input.names);
  names.set(me.userId, me.userName);
  for (const r of input.deviceAudit) {
    if (!names.has(r.byUserId)) names.set(r.byUserId, r.byUserName);
    if (r.ofUserName && !names.has(r.ofUserId)) names.set(r.ofUserId, r.ofUserName);
  }
  const ctx: ActivityContext = { products: new Map(input.products.map((p) => [p.id, p])), names, state: input.state };
  const nameOf = (id: string) => names.get(id) ?? 'Someone';

  const mine = input.outbox.filter((o) => shopOf(o) === me.businessId && UNSENT.includes(o.status));
  const auditPending = new Set(mine.flatMap((o) => (o.mutation?.kind === 'audit.record' ? [o.mutation.record.id] : [])));

  const unsent: LocalActivityEntry[] = [];
  for (const o of mine) {
    if (o.mutation?.kind === 'audit.record') continue; // shown once, as its discard record
    if (input.serverIds?.has(o.id)) continue;
    const held = o.userId !== me.userId;
    let e: ActivityEntry = o.kind === 'event'
      ? eventEntry(o.event!, ctx)
      : logEntry(mutationLogItem(o.id, o.mutation!, { userId: o.userId, businessId: me.businessId }, o.createdAt), ctx);
    // The actor is the person the change belongs to (FE-04.5: never rewritten), named from the shop's people.
    e = { ...e, userId: o.userId, userName: nameOf(o.userId) };
    if (o.mutation?.kind === 'product.create' && !e.productName) e = { ...e, productName: o.mutation.product.name };
    if (!input.canViewCost) e = withoutFinancials(e);
    if (held && !input.canSeeOthersDetails) e = kindOnly(e);
    if (!matches(e, input.filters)) continue;
    unsent.push({ ...e, status: STATUS[o.status], held });
  }

  const discards: DiscardActivityEntry[] = [];
  for (const r of input.deviceAudit) {
    if (r.businessId !== me.businessId) continue;
    const total = Object.values(r.counts).reduce((a, b) => a + b, 0);
    const own = r.ofUserId === r.byUserId;
    const e: DiscardActivityEntry = {
      id: r.id, at: r.at, kind: 'audit.record', userId: r.byUserId, userName: r.byUserName, deviceId: r.deviceId,
      summary: `Threw away ${total} unsent ${total === 1 ? 'change' : 'changes'} (${own ? 'their own' : `${r.ofUserName ?? nameOf(r.ofUserId)}'s`})`,
      ofUserId: r.ofUserId, ofUserName: r.ofUserName ?? nameOf(r.ofUserId), counts: { ...r.counts },
      // No cost is ever recorded in a discard record; only the item details can be withheld.
      ...(r.ofUserId === me.userId || input.canSeeOthersDetails ? { items: r.items.map((i) => ({ ...i })) } : {}),
      notSentYet: auditPending.has(r.id),
    };
    if (input.filters?.productId) continue; // a discard record has no product id to match
    if (!matches(e, input.filters)) continue;
    discards.push(e);
  }

  return { unsent: unsent.sort(newestFirst), discards: discards.sort(newestFirst) };
}

/** Someone else's held change for a reader who may not see its details: who, when and what kind only. */
function kindOnly(e: ActivityEntry): ActivityEntry {
  const { productId: _p, productName: _n, qty: _q, unitName: _u, valueMinor: _v, countedBy: _c, ...rest } = e;
  return { ...rest, summary: KIND_ONLY[e.kind] ?? 'A change' };
}

const KIND_ONLY: Partial<Record<ActivityKind, string>> = {
  sale: 'A sale', sale_void: 'An undone sale', stock_in: 'A delivery', spoilage: 'Something thrown away', adjustment: 'A stock fix',
  count: 'A stock count', 'product.create': 'A new product', 'product.update': 'A product change', 'product.delete': 'A deleted product', 'products.createMany': 'New products',
  'units.replace': 'A units change', 'supplier.upsert': 'A supplier change', 'po.upsert': 'An order change', 'count.submit_for_review': 'A count sent for review',
};
