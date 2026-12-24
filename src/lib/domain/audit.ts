import type { AuditCategory, AuditEntry, Role } from '@/lib/api/contract';
import { ROLE_LABEL } from '@/lib/auth/roles';

/** Filter chips on the Audit log page, in order. `undefined` is "All". */
export const AUDIT_FILTERS: Array<{ category: AuditCategory | undefined; label: string }> = [
  { category: undefined, label: 'All' },
  { category: 'access', label: 'Sign-ins' },
  { category: 'staff', label: 'Staff' },
  { category: 'catalogue', label: 'Products' },
  { category: 'stock', label: 'Stock & counts' },
  { category: 'other', label: 'Other' },
];

export interface AuditLine {
  /** One plain sentence: who did what. */
  title: string;
  /** Extra facts, if any (fields changed, counts, reasons). */
  detail?: string;
}

type Details = AuditEntry['details'];

const FIELD_LABEL: Record<string, string> = {
  name: 'name', category: 'category', sku: 'SKU', barcode: 'barcode', reorderLevelBase: 'low-stock level',
  isFavourite: 'favourite', photoUrl: 'photo',
};

const FAIL_REASON: Record<string, string> = {
  bad_password: 'wrong password',
  deactivated: 'account is deactivated',
};

function str(d: Details, k: string): string | undefined {
  const v = d[k];
  return typeof v === 'string' && v !== '' ? v : undefined;
}
function num(d: Details, k: string): number | undefined {
  const v = d[k];
  return typeof v === 'number' ? v : undefined;
}
function role(v: string | undefined): string | undefined {
  return v && v in ROLE_LABEL ? ROLE_LABEL[v as Role] : v;
}
function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
/** "bad_password" → "bad password" for codes we have no wording for. */
function words(code: string): string {
  return code.replace(/[_.]/g, ' ');
}

/**
 * Turns an audit entry into a sentence a shop owner can read. Names come from the server (actor/target);
 * products are named from the phone's catalogue when it has them. Unknown actions still read sensibly.
 */
export function describeAudit(e: AuditEntry, productName: (id: string) => string | undefined = () => undefined): AuditLine {
  const who = e.actor?.name ?? 'Someone';
  const whom = e.target?.name ?? 'a person';
  const d = e.details;
  const product = (() => {
    const id = str(d, 'productId');
    const name = id ? productName(id) : undefined;
    return name ? `“${name}”` : 'a product';
  })();

  switch (e.action) {
    case 'business.registered':
      return { title: `${who} created the business`, detail: d.currency ? `Currency ${String(d.currency)}` : undefined };
    case 'auth.signed_in':
      return { title: `${who} signed in`, detail: d.via === 'phone' ? 'With phone number' : d.via === 'email' ? 'With email' : undefined };
    case 'auth.sign_in_failed': {
      const reason = str(d, 'reason');
      return { title: `Failed sign-in for ${e.target?.name ?? e.actor?.name ?? 'an account'}`, detail: reason ? (FAIL_REASON[reason] ?? words(reason)) : undefined };
    }
    case 'auth.signed_out':
      return { title: `${who} signed out` };
    case 'password.changed':
      return { title: `${who} changed their password` };
    case 'password.reset_completed':
      return { title: `${e.target?.name ?? who} reset their password` };
    case 'session.refresh_reuse_detected':
      return { title: `A copied sign-in was blocked for ${e.target?.name ?? who}`, detail: 'All their devices were signed out for safety' };

    case 'staff.created':
      return { title: `${who} added ${whom}`, detail: role(str(d, 'role')) ? `As ${role(str(d, 'role'))}` : undefined };
    case 'staff.updated': {
      const parts: string[] = [];
      const from = role(str(d, 'fromRole')), to = role(str(d, 'toRole'));
      if (to && to !== from) parts.push(`Role ${from ?? '?'} → ${to}`);
      const fs = str(d, 'fromStatus'), ts = str(d, 'toStatus');
      if (ts && ts !== fs) parts.push(ts === 'deactivated' ? 'Deactivated' : ts === 'active' ? 'Reactivated' : `Status ${ts}`);
      if (d.renamed === true) parts.push('Name changed');
      return { title: `${who} updated ${whom}`, detail: parts.join(' · ') || undefined };
    }
    case 'staff.reset_code_issued':
      return { title: `${who} gave ${whom} a password reset code` };
    case 'staff.action_denied':
    case 'privilege_escalation_denied':
      return { title: `${who} was stopped from changing ${e.target ? whom : 'staff'}`, detail: str(d, 'reason') ? words(str(d, 'reason')!) : 'Not allowed for their role' };
    case 'invite.created':
      return { title: `${who} created an invite code`, detail: role(str(d, 'role')) ? `For a new ${role(str(d, 'role'))}` : undefined };
    case 'invite.revoked':
      return { title: `${who} cancelled an invite code` };
    case 'invite.accepted':
      return { title: `${who} joined the shop with an invite code`, detail: role(str(d, 'role')) ? `As ${role(str(d, 'role'))}` : undefined };

    case 'product.created':
      return { title: `${who} added ${product}` };
    case 'product.updated': {
      const fields = (str(d, 'fields') ?? '').split(',').filter(Boolean).map((f) => FIELD_LABEL[f] ?? words(f));
      return { title: `${who} edited ${product}`, detail: fields.length ? `Changed ${fields.join(', ')}` : undefined };
    }
    case 'product.deleted':
      return { title: `${who} deleted ${product}` };
    case 'product.units_replaced': {
      const n = num(d, 'unitCount');
      return { title: `${who} changed the units of ${product}`, detail: n !== undefined ? plural(n, 'unit') : undefined };
    }
    case 'catalogue.bulk_added': {
      const c = num(d, 'created') ?? 0, s = num(d, 'skipped') ?? 0;
      return { title: `${who} added ${plural(c, 'product')} from the catalogue`, detail: s ? `${s} already in the shop` : undefined };
    }
    case 'supplier.saved':
      return { title: `${who} saved a supplier` };
    case 'purchase_order.saved':
      return { title: `${who} saved a purchase order`, detail: str(d, 'status') ? `Status ${words(str(d, 'status')!)}` : undefined };

    case 'count.review_submitted': {
      const n = num(d, 'lines');
      return { title: `${who} sent a stock count for review`, detail: n !== undefined ? plural(n, 'product') : undefined };
    }
    case 'count.review_confirmed':
      return { title: `${who} confirmed a stock count`, detail: d.stale === true ? 'Stock had changed since counting; confirmed anyway' : undefined };
    case 'count.review_returned':
      return { title: `${who} sent a stock count back to recount` };
    case 'count.review_confirm_denied':
    case 'count.review_return_denied':
    case 'count.review_identity_denied':
      return { title: `${who} was stopped from deciding a stock count`, detail: 'Not allowed for their role' };
    case 'count.review_idempotency_conflict':
    case 'sync.idempotency_conflict':
      return { title: `A resent change from ${who}’s device did not match the original`, detail: 'It was refused' };
    case 'stock.expired_allocation_approved':
      return { title: `${who} approved selling stock past its expiry date` };
    case 'sync.void_denied':
      return { title: `${who} was stopped from cancelling a sale`, detail: str(d, 'reason') ? words(str(d, 'reason')!) : undefined };
    case 'sync.conflict_resolved':
      return { title: `${who} resolved a stock problem`, detail: str(d, 'resolution') ? words(str(d, 'resolution')!) : undefined };

    case 'alert.read':
      return { title: `${who} read an alert` };
    case 'alert.dismissed':
      return { title: `${who} dismissed an alert` };
    case 'push.subscription_registered':
      return { title: `${who} turned on notifications on a device` };
    case 'push.subscription_revoked':
      return { title: `${who} turned off notifications on a device` };
    case 'report.exported':
      return { title: `${who} downloaded a report`, detail: str(d, 'kind') ? words(str(d, 'kind')!) : undefined };

    default: {
      // Unknown or newer action: say what we can, never hide it.
      const [area, verb] = e.action.split('.');
      return { title: `${who}: ${words(verb ? `${area} ${verb}` : e.action)}` };
    }
  }
}
