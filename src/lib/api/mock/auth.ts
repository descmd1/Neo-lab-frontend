import Dexie, { type Table } from 'dexie';
import {
  ApiError,
  type AcceptInviteInput, type AuditCategory, type AuditEntry, type AuditPage, type AuditQuery, type CreateStaffInput, type AlertKind, type Business, type CurrencyCode, type PushSubscriptionRequest, type RegisterInput, type Role,
  type Session, type StaffInvite, type StaffMember, type StaffUpdate, type User,
} from '../contract';
import { uuid } from '../../domain/ids';
import { normalisePhone } from '../../domain/auth';
import { DEMO_BUSINESS, DEMO_USERS } from './seed';

/**
 * MOCK AUTH REGISTRY. DEMO / TEST ONLY: never in a production build.
 * Plays the part of the backend's accounts and staff (BE-04/05/06) for the in-browser mock, with the SAME
 * request and response shapes as the real Nest.js API (see contract.ts "ACCOUNTS AND STAFF").
 * The mock decides who a request comes from and what role they have FROM HERE (like a server would
 * from the token), never from what the phone claims. Passwords are kept in plain text: this is a mock.
 */
export interface MockUser {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  role: Role;
  businessId: string;
  password: string;
  status: 'active' | 'deactivated';
  createdAt: string;
  deactivatedAt?: string;
  timezone?: string;
  /** D-073: created by an owner/admin with a temporary password, not changed yet */
  mustChangePassword?: boolean;
}
export interface MockInvite {
  id: string;
  businessId: string;
  inviteeName: string | null;
  role: 'manager' | 'attendant';
  code: string;
  expiresAt: string;
  status: 'pending' | 'accepted' | 'revoked';
  acceptedAt?: string;
  revokedAt?: string;
}
interface MockResetCode { code: string; userId: string; expiresAt: string; used: boolean }

/** A registered push subscription (FE-15). The mock stores it; it NEVER sends or simulates a push. */
export interface MockPushSub {
  endpoint: string;
  userId: string;
  businessId: string;
  deviceId: string;
  kinds: AlertKind[];
  updatedAt: string;
}

export const DEMO_PASSWORD = 'demo1234';
const INVITE_DAYS = 7;
const RESET_CODE_HOURS = 24;
/** The real backend asks for at least 10 characters (AuthScreen says so); demo accounts predate that. */
const MIN_PASSWORD = 10;

/**
 * What GET /me returns as `permissions` (backend names, D-012 matrix, with the DEF-028 amendment
 * `count.request_review` for every role). Attendants match the real backend exactly.
 */
const SERVER_PERMISSIONS: Record<Role, string[]> = {
  owner: ['cost.view', 'report.view', 'stock.adjust', 'catalogue.write', 'record.archive', 'stock.in', 'count.submit', 'count.request_review', 'staff.manage_attendants', 'staff.manage_managers'],
  manager: ['cost.view', 'report.view', 'stock.adjust', 'catalogue.write', 'record.archive', 'stock.in', 'count.submit', 'count.request_review', 'staff.manage_attendants'],
  attendant: ['sale.record', 'stock.spoilage', 'count.enter', 'count.request_review'],
};

/** The effective permissions of a role, as GET /me reports them (the demo has no per-person overrides). */
export function permissionsOf(role: Role): string[] {
  return [...SERVER_PERMISSIONS[role]];
}

class MockAuthDb extends Dexie {
  users!: Table<MockUser, string>;
  businesses!: Table<Business, string>;
  invites!: Table<MockInvite, string>;
  pushSubs!: Table<MockPushSub, string>;
  resetCodes!: Table<MockResetCode, string>;
  audit!: Table<MockAuditRow, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ users: 'id, phone, businessId', businesses: 'id', invites: 'id, code, businessId' });
    this.version(2).stores({ pushSubs: 'endpoint, userId' }); // Batch 3
    // Merge with the real-API shapes: email sign-in, reset codes; "removed" people are now "deactivated".
    this.version(3).stores({ users: 'id, phone, email, businessId', resetCodes: 'code, userId' }).upgrade((tx) =>
      tx.table('users').toCollection().modify((u: Omit<MockUser, 'status'> & { status: string }) => {
        if (u.status === 'removed') u.status = 'deactivated';
        if (!u.createdAt) u.createdAt = new Date(0).toISOString();
      }));
    this.version(4).stores({ audit: 'id, businessId, at' }); // D-074 audit log
  }
}

/** One audit record in the demo backend (same fields as the real audit_log). */
export interface MockAuditRow {
  id: string;
  businessId: string;
  at: string;
  action: string;
  outcome: 'success' | 'denied';
  actorId: string | null;
  targetId: string | null;
  details: Record<string, string | number | boolean | null>;
}

/** Same category rules as the real GET /audit (action-name prefixes). */
const AUDIT_CATEGORIES: Record<AuditCategory, RegExp> = {
  access: /^(auth|password|session)\./,
  staff: /^(staff|invite|business)\.|^privilege_escalation_denied$/,
  catalogue: /^(product|catalogue|supplier|purchase_order)\./,
  stock: /^(stock|count|sync)\./,
  other: /^(alert|push|report)\./,
};

const sixDigits = () => String(Math.floor(100000 + Math.random() * 900000));

export class MockAuth {
  private db: MockAuthDb;
  private seeded: Promise<void> | null = null;
  constructor(name = 'afroinv-mock-auth') { this.db = new MockAuthDb(name); }

  private seed(): Promise<void> {
    if (!this.seeded) {
      this.seeded = this.db.transaction('rw', this.db.users, this.db.businesses, async () => {
        if (!(await this.db.businesses.get(DEMO_BUSINESS.id))) await this.db.businesses.put(DEMO_BUSINESS);
        for (const u of DEMO_USERS) {
          if (!(await this.db.users.get(u.id))) {
            await this.db.users.put({ id: u.id, name: u.name, phone: u.phone, role: u.role, businessId: DEMO_BUSINESS.id, password: DEMO_PASSWORD, status: 'active', createdAt: DEMO_BUSINESS.createdAt, timezone: 'Africa/Lagos' });
          }
        }
      });
    }
    return this.seeded;
  }

  async reset(): Promise<void> {
    await this.db.delete();
    await this.db.open();
    this.seeded = null;
  }

  private async session(u: MockUser): Promise<Session> {
    const business = (await this.db.businesses.get(u.businessId))!;
    const user: User = { id: u.id, name: u.name, phone: u.phone, email: u.email, role: u.role, mustChangePassword: u.mustChangePassword === true };
    return {
      accessToken: `mock.${u.id}.${Date.now()}`, refreshToken: `mock-refresh.${u.id}`, expiresAt: Date.now() + 3600_000,
      user, business, timezone: u.timezone ?? 'Africa/Lagos', permissions: SERVER_PERMISSIONS[u.role],
    };
  }

  /** The registry's view of a user (role, business, status). Undefined if unknown. */
  async user(id: string): Promise<MockUser | undefined> {
    await this.seed();
    return this.db.users.get(id);
  }

  /** Active users of a business, for sync pulls (names only). */
  async members(businessId: string): Promise<Array<Pick<User, 'id' | 'name' | 'role'>>> {
    await this.seed();
    return (await this.db.users.where('businessId').equals(businessId).toArray()).filter((u) => u.status === 'active').map(({ id, name, role }) => ({ id, name, role }));
  }

  /** Everyone who has ever belonged to the shop, former staff included (activity keeps naming them). */
  async everyone(businessId: string): Promise<Array<Pick<User, 'id' | 'name'>>> {
    await this.seed();
    return (await this.db.users.where('businessId').equals(businessId).toArray()).map(({ id, name }) => ({ id, name }));
  }

  async business(id: string): Promise<Business | undefined> {
    await this.seed();
    return this.db.businesses.get(id);
  }

  private async inUse(email?: string, phone?: string): Promise<void> {
    if (email && (await this.db.users.where('email').equals(email).count())) throw new ApiError(409, 'email_in_use', 'This email already has an account. Sign in instead.');
    if (phone && (await this.db.users.where('phone').equals(phone).count())) throw new ApiError(409, 'phone_in_use', 'This phone number already has an account. Sign in instead.');
  }

  private static checkPassword(password: string) {
    if (password.length < MIN_PASSWORD) throw new ApiError(400, 'weak_password', `Use at least ${MIN_PASSWORD} characters for the password.`);
  }

  /** POST /auth/login: email or phone (E.164) + password. */
  async login(identifier: string, password: string): Promise<Session> {
    await this.seed();
    const id = identifier.trim();
    const email = id.includes('@') ? id.toLowerCase() : undefined;
    const phone = email ? null : normalisePhone(id);
    const u = email ? await this.db.users.where('email').equals(email).first() : phone ? await this.db.users.where('phone').equals(phone).first() : undefined;
    if (!u) throw new ApiError(401, 'invalid_credentials', 'Wrong email, phone number or password.');
    if (u.password !== password) {
      await this.recordAudit(u.businessId, 'auth.sign_in_failed', 'denied', null, u.id, { reason: 'bad_password' });
      throw new ApiError(401, 'invalid_credentials', 'Wrong email, phone number or password.');
    }
    if (u.status !== 'active') {
      await this.recordAudit(u.businessId, 'auth.sign_in_failed', 'denied', null, u.id, { reason: 'deactivated' });
      throw new ApiError(403, 'deactivated', 'This account has been deactivated. Ask the shop owner or manager.');
    }
    await this.recordAudit(u.businessId, 'auth.signed_in', 'success', u.id, u.id, { via: email ? 'email' : 'phone' });
    return this.session(u);
  }

  /** POST /auth/register: a new business and its owner. Open sign-up (D-073): no code needed. */
  async register(req: RegisterInput): Promise<Session> {
    await this.seed();
    if (!req.businessName.trim() || !req.ownerName.trim()) throw new ApiError(400, 'missing_fields', 'Your name and the business name are needed.');
    if (!(['NGN', 'GHS', 'GBP', 'USD', 'EUR'] as CurrencyCode[]).includes(req.currency)) throw new ApiError(400, 'invalid_currency', 'Pick a currency.');
    const email = req.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ApiError(400, 'invalid_email', 'Enter a valid email address.');
    MockAuth.checkPassword(req.password);
    await this.inUse(email);
    const now = new Date().toISOString();
    const business: Business = { id: uuid(), name: req.businessName.trim(), currency: req.currency, createdAt: now };
    const owner: MockUser = { id: uuid(), name: req.ownerName.trim(), email, role: 'owner', businessId: business.id, password: req.password, status: 'active', createdAt: now, timezone: req.timezone };
    await this.db.transaction('rw', this.db.users, this.db.businesses, async () => {
      await this.db.businesses.put(business);
      await this.db.users.put(owner);
    });
    await this.recordAudit(business.id, 'business.registered', 'success', owner.id, owner.id, { currency: business.currency, openSignUp: true });
    return this.session(owner);
  }

  /** POST /auth/accept-invite: invite code + name + email or phone + password. */
  async acceptInvite(req: AcceptInviteInput): Promise<Session> {
    await this.seed();
    const invite = (await this.db.invites.where('code').equals(req.code.trim()).toArray()).find((i) => i.status === 'pending');
    if (!invite) throw new ApiError(400, 'invalid_code', 'That invite code is not valid. Check it, or ask for a new one.');
    if (Date.parse(invite.expiresAt) <= Date.now()) throw new ApiError(410, 'code_expired', 'This invite has expired. Ask for a new one.');
    const email = req.email?.trim().toLowerCase() || undefined;
    const phone = req.phone ? normalisePhone(req.phone) ?? undefined : undefined;
    if (req.phone && !phone) throw new ApiError(400, 'invalid_phone', 'Enter the phone number in international format, e.g. +2348012345678.');
    if (!email && !phone) throw new ApiError(400, 'missing_contact', 'Enter a phone number or an email to sign in with.');
    if (!req.displayName.trim()) throw new ApiError(400, 'missing_name', 'Enter your name.');
    MockAuth.checkPassword(req.password);
    await this.inUse(email, phone);
    const team = await this.db.users.where('businessId').equals(invite.businessId).first();
    const now = new Date().toISOString();
    const u: MockUser = { id: uuid(), name: req.displayName.trim(), email, phone, role: invite.role, businessId: invite.businessId, password: req.password, status: 'active', createdAt: now, timezone: team?.timezone };
    await this.db.transaction('rw', this.db.users, this.db.invites, async () => {
      await this.db.users.put(u);
      await this.db.invites.update(invite.id, { status: 'accepted', acceptedAt: now });
    });
    return this.session(u);
  }

  /** POST /auth/reset-password with a one-time code issued by an owner or manager. */
  async resetPassword(code: string, newPassword: string): Promise<void> {
    await this.seed();
    const rc = await this.db.resetCodes.get(code.trim());
    if (!rc || rc.used || Date.parse(rc.expiresAt) <= Date.now()) throw new ApiError(400, 'invalid_code', 'That reset code is not valid or has expired. Ask for a new one.');
    MockAuth.checkPassword(newPassword);
    await this.db.transaction('rw', this.db.users, this.db.resetCodes, async () => {
      await this.db.users.update(rc.userId, { password: newPassword, mustChangePassword: false });
      await this.db.resetCodes.update(rc.code, { used: true });
    });
    const u = await this.db.users.get(rc.userId);
    if (u) await this.recordAudit(u.businessId, 'password.reset_completed', 'success', u.id, u.id, {});
  }

  // ---------- audit log (D-074) ----------

  /** Writes one audit record (the real backend does this inside the same transaction as the change). */
  async recordAudit(
    businessId: string, action: string, outcome: 'success' | 'denied', actorId: string | null, targetId: string | null,
    details: Record<string, string | number | boolean | null>,
  ): Promise<void> {
    await this.db.audit.put({ id: uuid(), businessId, at: new Date().toISOString(), action, outcome, actorId, targetId, details });
  }

  /** GET /audit: owner and admin only, newest first, optional category, paged. */
  async listAudit(by: MockUser, q: AuditQuery = {}): Promise<AuditPage> {
    if (by.role === 'attendant') throw new ApiError(403, 'forbidden', 'Only the owner or an admin can see the audit log.');
    const page = Math.max(1, q.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, q.pageSize ?? 50));
    const rule = q.category ? AUDIT_CATEGORIES[q.category] : undefined;
    const rows = (await this.db.audit.where('businessId').equals(by.businessId).toArray())
      .filter((r) => !rule || rule.test(r.action))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
    const people = new Map((await this.db.users.where('businessId').equals(by.businessId).toArray()).map((u) => [u.id, u.name]));
    const person = (id: string | null) => (id ? { id, name: people.get(id) ?? 'Unknown' } : null);
    const entries: AuditEntry[] = rows.slice((page - 1) * pageSize, page * pageSize).map((r) => ({
      id: r.id, at: r.at, action: r.action, outcome: r.outcome, actor: person(r.actorId), target: person(r.targetId), details: r.details,
    }));
    return { entries, page, pageSize, total: rows.length };
  }

  // ---------- staff (owner / manager) ----------

  private static staffOnly(by: MockUser) {
    if (by.role === 'attendant') throw new ApiError(403, 'forbidden', 'Only the owner or a manager can manage staff.');
  }

  /** Owner: anyone but the owner and themselves. Manager: attendants only. */
  private async manageable(by: MockUser, id: string): Promise<MockUser> {
    MockAuth.staffOnly(by);
    const u = await this.db.users.get(id);
    if (!u || u.businessId !== by.businessId) throw new ApiError(404, 'not_found', 'Not found.');
    if (u.role === 'owner' || u.id === by.id) throw new ApiError(403, 'forbidden', "The owner can't be changed here, and you can't change yourself.");
    if (by.role === 'manager' && u.role !== 'attendant') throw new ApiError(403, 'forbidden', 'Managers can manage attendants only.');
    return u;
  }

  private static member(u: MockUser): StaffMember {
    return {
      id: u.id, displayName: u.name, email: u.email ?? null, phone: u.phone ?? null, role: u.role, status: u.status, createdAt: u.createdAt,
      deactivatedAt: u.deactivatedAt ?? null, awaitingFirstSignIn: u.mustChangePassword === true,
    };
  }

  private static invite(i: MockInvite): StaffInvite {
    const expired = i.status === 'pending' && Date.parse(i.expiresAt) <= Date.now();
    return { id: i.id, role: i.role, inviteeName: i.inviteeName, expiresAt: i.expiresAt, acceptedAt: i.acceptedAt ?? null, revokedAt: i.revokedAt ?? null, status: expired ? 'expired' : i.status };
  }

  async listStaff(by: MockUser): Promise<StaffMember[]> {
    MockAuth.staffOnly(by);
    return (await this.db.users.where('businessId').equals(by.businessId).toArray()).map(MockAuth.member);
  }

  async listInvites(by: MockUser): Promise<StaffInvite[]> {
    MockAuth.staffOnly(by);
    return (await this.db.invites.where('businessId').equals(by.businessId).toArray()).map(MockAuth.invite);
  }

  /** Owner: managers or attendants. Manager: attendants only. Attendant: never. */
  async createInvite(by: MockUser, role: 'manager' | 'attendant', inviteeName?: string): Promise<StaffInvite & { code: string }> {
    MockAuth.staffOnly(by);
    if (role !== 'manager' && role !== 'attendant') throw new ApiError(400, 'invalid_role', 'Pick manager or attendant.');
    if (by.role === 'manager' && role !== 'attendant') throw new ApiError(403, 'forbidden', 'Managers can invite attendants only.');
    const invite: MockInvite = {
      id: uuid(), businessId: by.businessId, inviteeName: inviteeName?.trim() || null, role, code: sixDigits(),
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString(), status: 'pending',
    };
    await this.db.invites.put(invite);
    await this.recordAudit(by.businessId, 'invite.created', 'success', by.id, null, { inviteId: invite.id, role });
    return { ...MockAuth.invite(invite), code: invite.code };
  }

  /** POST /staff (D-073): owner adds an admin or staff; an admin adds staff. Temporary password, changed at first sign-in. */
  async createStaff(by: MockUser, input: CreateStaffInput): Promise<StaffMember> {
    MockAuth.staffOnly(by);
    if (input.role !== 'manager' && input.role !== 'attendant') throw new ApiError(400, 'invalid_role', 'Pick admin or staff.');
    if (by.role === 'manager' && input.role !== 'attendant') throw new ApiError(403, 'forbidden', 'Admins can add staff only.');
    if (!input.displayName.trim()) throw new ApiError(400, 'missing_name', 'Enter their name.');
    const email = input.email?.trim().toLowerCase() || undefined;
    const phone = input.phone ? normalisePhone(input.phone) ?? undefined : undefined;
    if (input.phone && !phone) throw new ApiError(400, 'invalid_phone', 'Enter the phone number in international format, e.g. +2348012345678.');
    if (!email && !phone) throw new ApiError(400, 'missing_contact', 'Give an email address or a phone number for them to sign in with.');
    MockAuth.checkPassword(input.temporaryPassword);
    await this.inUse(email, phone);
    const u: MockUser = {
      id: uuid(), name: input.displayName.trim(), email, phone, role: input.role, businessId: by.businessId, password: input.temporaryPassword,
      status: 'active', createdAt: new Date().toISOString(), timezone: by.timezone, mustChangePassword: true,
    };
    await this.db.users.put(u);
    await this.recordAudit(by.businessId, 'staff.created', 'success', by.id, u.id, { role: u.role });
    return MockAuth.member(u);
  }

  /** POST /auth/change-password: the signed-in person replaces their password (clears the D-073 flag). */
  async changePassword(by: MockUser, currentPassword: string, newPassword: string): Promise<void> {
    if (by.password !== currentPassword) throw new ApiError(401, 'invalid_credentials', 'Your current password is not correct.');
    MockAuth.checkPassword(newPassword);
    if (newPassword === currentPassword) throw new ApiError(400, 'same_password', 'Choose a password different from the temporary one.');
    await this.db.users.update(by.id, { password: newPassword, mustChangePassword: false });
    await this.recordAudit(by.businessId, 'password.changed', 'success', by.id, by.id, {});
  }

  async revokeInvite(by: MockUser, id: string): Promise<void> {
    MockAuth.staffOnly(by);
    const invite = await this.db.invites.get(id);
    if (!invite || invite.businessId !== by.businessId) throw new ApiError(404, 'not_found', 'Not found.');
    if (by.role === 'manager' && invite.role !== 'attendant') throw new ApiError(403, 'forbidden', 'Managers can manage attendants only.');
    await this.db.invites.update(id, { status: 'revoked', revokedAt: new Date().toISOString() });
    await this.recordAudit(by.businessId, 'invite.revoked', 'success', by.id, null, { inviteId: id, role: invite.role });
  }

  /** Deactivate / reactivate, rename, or change role (owner only). A deactivated person loses access at once. */
  async updateStaff(by: MockUser, id: string, patch: StaffUpdate): Promise<StaffMember> {
    const u = await this.manageable(by, id);
    if (patch.role && by.role !== 'owner') throw new ApiError(403, 'forbidden', 'Only the owner can change roles.');
    if (patch.role && patch.role !== 'manager' && patch.role !== 'attendant') throw new ApiError(400, 'invalid_role', 'Pick manager or attendant.');
    const changes: Partial<MockUser> = {};
    if (patch.displayName !== undefined) changes.name = patch.displayName.trim() || u.name;
    if (patch.role) changes.role = patch.role;
    if (patch.status === 'deactivated' && u.status !== 'deactivated') { changes.status = 'deactivated'; changes.deactivatedAt = new Date().toISOString(); }
    if (patch.status === 'active' && u.status !== 'active') { changes.status = 'active'; changes.deactivatedAt = undefined; }
    await this.db.users.update(id, changes);
    if (changes.status === 'deactivated') await this.db.pushSubs.where('userId').equals(id).delete(); // no more alerts
    const details: Record<string, string | boolean> = {};
    if (changes.role) { details.fromRole = u.role; details.toRole = changes.role; }
    if (changes.status) { details.fromStatus = u.status; details.toStatus = changes.status; }
    if (changes.name && changes.name !== u.name) details.renamed = true;
    await this.recordAudit(by.businessId, 'staff.updated', 'success', by.id, id, details);
    return MockAuth.member((await this.db.users.get(id))!);
  }

  async issueResetCode(by: MockUser, id: string): Promise<{ code: string; expiresAt: string }> {
    const u = await this.manageable(by, id);
    if (u.status !== 'active') throw new ApiError(400, 'deactivated', 'Reactivate this person first.');
    const rc: MockResetCode = { code: sixDigits(), userId: id, expiresAt: new Date(Date.now() + RESET_CODE_HOURS * 3_600_000).toISOString(), used: false };
    await this.db.resetCodes.put(rc);
    await this.recordAudit(by.businessId, 'staff.reset_code_issued', 'success', by.id, id, {});
    return { code: rc.code, expiresAt: rc.expiresAt };
  }

  /**
   * FE-15 (PENDING endpoint): register this phone's subscription for the caller. Upsert by endpoint, so
   * repeated attempts never create duplicates; an endpoint last registered to someone else moves to
   * the caller (the phone changed hands).
   */
  async subscribePush(by: MockUser, req: PushSubscriptionRequest): Promise<void> {
    if (!/^https?:\/\//.test(req.endpoint) || !req.keys?.p256dh || !req.keys?.auth) throw new ApiError(400, 'invalid_subscription', 'That notification subscription is not valid.');
    const kinds = req.kinds.filter((k): k is AlertKind => k === 'low_stock' || k === 'near_expiry');
    await this.db.pushSubs.put({ endpoint: req.endpoint, userId: by.id, businessId: by.businessId, deviceId: req.deviceId, kinds, updatedAt: new Date().toISOString() });
  }

  /** Remove the caller's subscription for this endpoint. Unknown endpoints, or someone else's, are a silent no-op. */
  async unsubscribePush(by: MockUser, endpoint: string): Promise<void> {
    const sub = await this.db.pushSubs.get(endpoint);
    if (sub && sub.userId === by.id) await this.db.pushSubs.delete(endpoint);
  }

  /** Tests: what the mock would target. (Delivery itself is never simulated.) */
  async pushSubscriptions(): Promise<MockPushSub[]> {
    return this.db.pushSubs.toArray();
  }

  /** Tests only: make an invite expire. */
  async __expireInvite(id: string): Promise<void> {
    await this.db.invites.update(id, { expiresAt: new Date(Date.now() - 1000).toISOString() });
  }
}

let shared: MockAuth | null = null;
export function mockAuth(): MockAuth {
  if (!shared) shared = new MockAuth();
  return shared;
}
