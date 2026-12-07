import Dexie, { type Table } from 'dexie';
import {
  ApiError,
  type AcceptInviteRequest, type AlertKind, type Business, type CreateInviteRequest, type CurrencyCode, type Invite, type PushSubscriptionRequest, type Role,
  type Session, type SignupRequest, type StaffMember, type User,
} from '../contract';
import { uuid } from '../../domain/ids';
import { normalisePhone } from '../../domain/auth';
import { DEMO_BUSINESS, DEMO_USERS } from './seed';

/**
 * MOCK AUTH REGISTRY (Batch 2). DEMO / TEST ONLY: never in a production build.
 * Plays the part of BE-04/05/06 for the in-browser mock: users, businesses, invites and roles.
 * The mock decides who a request comes from and what role they have FROM HERE (like a server would
 * from the token), never from what the phone claims. Passwords are kept in plain text: this is a mock.
 */
export interface MockUser {
  id: string;
  name: string;
  phone: string;
  role: Role;
  businessId: string;
  password: string;
  status: 'active' | 'removed';
}
export interface MockInvite {
  id: string;
  businessId: string;
  name: string;
  phone: string;
  role: Exclude<Role, 'owner'>;
  code: string;
  expiresAt: string;
  status: 'pending' | 'accepted' | 'revoked';
}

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

class MockAuthDb extends Dexie {
  users!: Table<MockUser, string>;
  businesses!: Table<Business, string>;
  invites!: Table<MockInvite, string>;
  pushSubs!: Table<MockPushSub, string>;
  constructor(name: string) {
    super(name);
    this.version(1).stores({ users: 'id, phone, businessId', businesses: 'id', invites: 'id, code, businessId' });
    this.version(2).stores({ pushSubs: 'endpoint, userId' }); // Batch 3
  }
}

export class MockAuth {
  private db: MockAuthDb;
  private seeded: Promise<void> | null = null;
  constructor(name = 'afroinv-mock-auth') { this.db = new MockAuthDb(name); }

  private seed(): Promise<void> {
    if (!this.seeded) {
      this.seeded = this.db.transaction('rw', this.db.users, this.db.businesses, async () => {
        if (!(await this.db.businesses.get(DEMO_BUSINESS.id))) await this.db.businesses.put(DEMO_BUSINESS);
        for (const u of DEMO_USERS) {
          if (!(await this.db.users.get(u.id))) await this.db.users.put({ id: u.id, name: u.name, phone: u.phone!, role: u.role, businessId: DEMO_BUSINESS.id, password: DEMO_PASSWORD, status: 'active' });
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
    const user: User = { id: u.id, name: u.name, phone: u.phone, role: u.role };
    return { accessToken: `mock.${u.id}.${Date.now()}`, refreshToken: `mock-refresh.${u.id}`, expiresAt: Date.now() + 3600_000, user, business };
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

  async business(id: string): Promise<Business | undefined> {
    await this.seed();
    return this.db.businesses.get(id);
  }

  async login(login: string, password: string): Promise<Session> {
    await this.seed();
    const phone = normalisePhone(login);
    const all = await this.db.users.toArray();
    const u = all.find((x) => (phone && x.phone === phone) || x.name.toLowerCase() === login.trim().toLowerCase());
    if (!u || u.password !== password) throw new ApiError(401, 'invalid_credentials', 'Wrong phone number or password.');
    if (u.status !== 'active') throw new ApiError(403, 'removed', 'This account was removed from the shop. Ask the owner.');
    return this.session(u);
  }

  async signup(req: SignupRequest): Promise<Session> {
    await this.seed();
    const phone = normalisePhone(req.phone);
    if (!phone) throw new ApiError(400, 'invalid_phone', 'Enter a full phone number with country code.');
    if (req.password.length < 8) throw new ApiError(400, 'weak_password', 'Use at least 8 characters for the password.');
    if (!req.businessName.trim() || !req.ownerName.trim()) throw new ApiError(400, 'missing_fields', 'Name and shop name are needed.');
    if (!(['NGN', 'GHS', 'GBP', 'USD', 'EUR'] as CurrencyCode[]).includes(req.currency)) throw new ApiError(400, 'invalid_currency', 'Pick a currency.');
    if (await this.db.users.where('phone').equals(phone).count()) throw new ApiError(409, 'phone_in_use', 'This phone number already has an account. Sign in instead.');
    const business: Business = { id: uuid(), name: req.businessName.trim(), currency: req.currency, createdAt: new Date().toISOString() };
    const owner: MockUser = { id: uuid(), name: req.ownerName.trim(), phone, role: 'owner', businessId: business.id, password: req.password, status: 'active' };
    await this.db.transaction('rw', this.db.users, this.db.businesses, async () => {
      await this.db.businesses.put(business);
      await this.db.users.put(owner);
    });
    return this.session(owner);
  }

  /** Owners and managers see staff and pending invites. */
  async listStaff(by: MockUser): Promise<StaffMember[]> {
    if (by.role === 'attendant') throw new ApiError(403, 'forbidden', 'Only the owner or a manager can see staff.');
    const users = await this.db.users.where('businessId').equals(by.businessId).toArray();
    const invites = (await this.db.invites.where('businessId').equals(by.businessId).toArray()).filter((i) => i.status === 'pending' && Date.parse(i.expiresAt) > Date.now());
    return [
      ...users.map((u) => ({ id: u.id, name: u.name, phone: u.phone, role: u.role, status: u.status === 'active' ? ('active' as const) : ('removed' as const) })),
      ...invites.map((i) => ({ id: i.id, name: i.name, phone: i.phone, role: i.role, status: 'invited' as const, expiresAt: i.expiresAt })),
    ];
  }

  /** Owner: invite managers or attendants. Manager: attendants only (proposed rule). Attendant: never. */
  async createInvite(by: MockUser, req: CreateInviteRequest): Promise<Invite> {
    if (by.role === 'attendant') throw new ApiError(403, 'forbidden', 'Only the owner or a manager can invite staff.');
    if (by.role === 'manager' && req.role !== 'attendant') throw new ApiError(403, 'forbidden', 'Managers can invite attendants only.');
    if (!['manager', 'attendant'].includes(req.role)) throw new ApiError(400, 'invalid_role', 'Pick manager or attendant.');
    const phone = normalisePhone(req.phone);
    if (!phone) throw new ApiError(400, 'invalid_phone', 'Enter a full phone number with country code.');
    if (!req.name.trim()) throw new ApiError(400, 'missing_name', 'Enter their name.');
    const existing = await this.db.users.where('phone').equals(phone).first();
    if (existing && existing.status === 'active') throw new ApiError(409, 'phone_in_use', 'This phone number already has an account.');
    const invite: MockInvite = {
      id: uuid(), businessId: by.businessId, name: req.name.trim(), phone, role: req.role,
      code: String(Math.floor(100000 + Math.random() * 900000)),
      expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString(), status: 'pending',
    };
    await this.db.invites.put(invite);
    return { id: invite.id, name: invite.name, phone: invite.phone, role: invite.role, code: invite.code, expiresAt: invite.expiresAt };
  }

  /** Revoke a pending invite, or remove a person. Nobody can remove the owner or themselves. */
  async revoke(by: MockUser, id: string): Promise<void> {
    if (by.role === 'attendant') throw new ApiError(403, 'forbidden', 'Only the owner or a manager can change staff.');
    const invite = await this.db.invites.get(id);
    if (invite && invite.businessId === by.businessId) { await this.db.invites.update(id, { status: 'revoked' }); return; }
    const u = await this.db.users.get(id);
    if (!u || u.businessId !== by.businessId) throw new ApiError(404, 'not_found', 'Not found.');
    if (u.role === 'owner' || u.id === by.id) throw new ApiError(403, 'forbidden', "The owner can't be removed, and you can't remove yourself.");
    if (by.role === 'manager' && u.role !== 'attendant') throw new ApiError(403, 'forbidden', 'Managers can remove attendants only.');
    await this.db.users.update(id, { status: 'removed' });
    await this.db.pushSubs.where('userId').equals(id).delete(); // a removed person gets no more alerts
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

  async acceptInvite(req: AcceptInviteRequest): Promise<Session> {
    await this.seed();
    const phone = normalisePhone(req.phone);
    const invite = (await this.db.invites.where('code').equals(req.code.trim()).toArray()).find((i) => i.status === 'pending' && i.phone === phone);
    if (!invite) throw new ApiError(400, 'invalid_code', 'That code and phone number do not match an invite. Check both.');
    if (Date.parse(invite.expiresAt) <= Date.now()) throw new ApiError(410, 'code_expired', 'This invite has expired. Ask for a new one.');
    if (req.password.length < 8) throw new ApiError(400, 'weak_password', 'Use at least 8 characters for the password.');
    const u: MockUser = { id: uuid(), name: req.name?.trim() || invite.name, phone: invite.phone, role: invite.role, businessId: invite.businessId, password: req.password, status: 'active' };
    await this.db.transaction('rw', this.db.users, this.db.invites, async () => {
      await this.db.users.put(u);
      await this.db.invites.update(invite.id, { status: 'accepted' });
    });
    return this.session(u);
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
