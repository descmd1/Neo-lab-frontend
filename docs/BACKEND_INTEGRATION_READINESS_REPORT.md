# Backend integration readiness report (initial assessment)

| | |
|---|---|
| Date | 6 Dec 2026 · first written at `6f0b901`; updated after frontend Batches 0, 1, the DEF-024 change, 2 and **Batch 3** |
| Purpose | What has to be agreed, built and tested before the PWA can run against the Nest.js API. Kept separate from frontend completion on purpose: **mock results are not evidence of integration.** |
| Audience | Timi and Hammed (backend), Chris and Pascal (frontend) |
| Status | **Not ready for integration.** The frontend contract is a proposal that the backend hasn't confirmed (BE-03 not yet published), and no endpoint has been called against a real server. |
| Updates | This report will be revised after the frontend remediation batches ([plan](FRONTEND_REMEDIATION_PLAN.md)). Items marked *(Batch n)* will be added to `contract.ts` as **PENDING CONFIRMATION** in that batch. |

## 1. Readiness summary

| Area | Frontend side | Backend side | Integration verified? |
|---|---|---|---|
| Typed contract | `src/lib/api/contract.ts`: frontend proposal | OpenAPI spec + generated client (BE-03) not published | ❌ |
| Central API layer | `ApiClient` interface (`client.ts`); endpoint paths only in `http-client.ts`; mock in `api/mock/` | — | — |
| Mock isolation | ✅ **Fixed in Batch 0.** The production build (`npm run build`, http mode) contains no mock code or demo data (bundle guard plus negative tests); no app module imports the mock (ESLint + `tests/architecture.test.ts`) | — | — |
| Auth | Batch 0: memory-only access token, refresh adapter, bounded renewal, expiry keeps data. **Batch 2: sign-up, sign-in, join, staff and invites, sign-out screens; shared-phone rules; data wipe on change of person, shop or role.** All tested against the **mock only** | BE-04/05/06 | ❌ |
| Sync (events + pull) | Engine built; tested against the mock (restart, retry, duplicates, three devices) | BE-10/11/12/13 | ❌ |
| Catalogue mutations | Queued with `Idempotency-Key` | BE-07/08/09 | ❌ |
| Alerts / push | Batch 3: alerts centre (current / saved), notification settings, subscribe/unsubscribe (pending endpoints), identity-checked service-worker push handler. **Push delivery not verified: needs BE-18 + a push service** | BE-18 | ❌ |
| Reports / CSV | Screen built; maths matches a hand-calculated shop (mock) | BE-19/20 | ❌ |
| Activity | Batch 4 | Endpoint not defined | ❌ |
| Authorization | UI hides; mock enforces most rules | BE-05 must enforce everything in §6 | ❌ |

**Swap mechanism (unchanged):** set `NEXT_PUBLIC_API_MODE=http` and `NEXT_PUBLIC_API_URL`. When BE-03 is published:
1. Replace the types in `contract.ts` with re-exports from the generated client.
2. Fix any compile errors in `http-client.ts` only.

No screen should need changes. That's the test of the architecture.

## 2. Endpoint inventory

Status key:
- **Proposed (FE)**: in `contract.ts` / `http-client.ts`, awaiting backend confirmation.
- **Proposed (FE, flagged)**: added during FE-06/07 and marked PROPOSED in the code.
- **Missing**: needed by a P0 frontend task, not yet in the contract.
- **Built against the backend**: added by the merge with `origin/main` (7 Dec 2026). Chris's commit `e310c82` connected the frontend to the real Nest.js API (Neo-lab-backend) and used these endpoints with these shapes. They exist in the backend, but this repository has not yet verified them against a staging server (§7; `tests/http-backend.test.ts` is opt-in and was not run here).

Nothing is **Confirmed** yet.

| # | Method and path | Purpose | Frontend caller | Request | Response | Status |
|---|---|---|---|---|---|---|
| 1 | `POST /auth/login` | Log in with email or phone | FE-05 | `{ identifier: string /* email or E.164 phone */, password, deviceId?, deviceLabel? }` | Tokens `{ accessToken, accessTokenExpiresAt, refreshToken, refreshTokenExpiresAt, deviceId }`; then `GET /me` (row 28) | Built against the backend (e310c82); not yet verified by this repo's integration tests |
| 2 | `POST /auth/refresh` | New token pair. **Refresh tokens are single use**: the client renews single-flight | `HttpApiClient` | `{ refreshToken: string }` | Tokens (as row 1) | Built against the backend (e310c82); not yet verified by this repo's integration tests |
| 3 | `POST /auth/register` | Owner creates account and business. **Invite-only**: needs an operator registration code | FE-05 | `RegisterInput { registrationCode, businessName, currency, timezone, ownerName, email, password /* ≥ 10 */ }` + device | Tokens; then `GET /me` | Built against the backend (e310c82); not yet verified by this repo's integration tests |
| 4 | `POST /auth/logout` | Revoke the refresh token | FE-05 | `{ refreshToken }` | `204` | Built against the backend (e310c82); not yet verified by this repo's integration tests |
| 5 | `GET /staff` | List people of the shop | FE-05.3 | — | `StaffMember[] { id, displayName, email, phone, role, status: 'active' \| 'deactivated', createdAt, deactivatedAt }` | Built against the backend (e310c82); not yet verified by this repo's integration tests |
| 6 | `POST /staff/invites`, `GET /staff/invites`, `DELETE /staff/invites/:id` | Invite staff (owner: managers or attendants; manager: attendants), list and revoke invites | FE-05.3 | `{ role, inviteeName? }` | `StaffInvite { id, role, inviteeName, expiresAt, status }` (+ `code` once, on create) | Built against the backend (e310c82); not yet verified by this repo's integration tests |
| 7 | `PATCH /staff/:id`, `POST /staff/:id/reset-code` | Deactivate / reactivate, change role (owner), rename; issue a one-time password reset code | FE-05.3 | `{ status?, role?, displayName? }` | `StaffMember`; `{ code, expiresAt }` | Built against the backend (e310c82); not yet verified by this repo's integration tests. Replaces the proposed `DELETE /staff/:id` |
| 8 | `POST /auth/accept-invite` | Invited person joins | FE-05 | `AcceptInviteInput { code, displayName, email?, phone?, password }` + device | Tokens; then `GET /me` | Built against the backend (e310c82); not yet verified by this repo's integration tests |
| 9 | `POST /sync/events` | Push stock events | FE-04 | `PushEventsRequest { deviceId, events: StockEvent[] /* ≤ 100 */ }` | `PushEventsResponse { accepted[], duplicates[], rejected[{id, code, message}] }` | Proposed (FE) |
| 10 | `GET /sync/pull?cursor=` | Changes since the cursor (full if none) | FE-04 | — | `PullResponse { cursor, serverTime, full, products, stock, batches, conflicts, suppliers, purchaseOrders, users }` | Proposed (FE) |
| 11 | `POST /sync/conflicts/:id/resolve` | Resolve a flagged conflict | FE-17 | `ConflictResolution: { action:'accept' } \| { action:'adjust', qtyBase } \| { action:'void' }` | `Conflict` | Proposed (FE); **role rule missing** (§6) |
| 12 | `POST /products` | Create a product (client-generated id) | FE-06 | `ProductWithUnits` + `Idempotency-Key` | `204` / `201` | Proposed (FE, flagged) |
| 13 | `POST /products/bulk` | Create many from the catalogue in one request (BE-08 done-when) | FE-07 *(Batch 5)* | `{ products: ProductWithUnits[] /* ≤ 100 */ }` + `Idempotency-Key` | `{ created: UUID[], rejected: [{ id, code, message }] }` | **Missing** |
| 14 | `PATCH /products/:id` | Edit product fields | FE-06 | `ProductPatch` (name, category, sku, photoUrl, reorderLevelBase, isFavourite) + `Idempotency-Key` | `204` | Proposed (FE) |
| 15 | `DELETE /products/:id` | Soft delete | FE-06 | — + `Idempotency-Key` | `204` | Proposed (FE, flagged) |
| 16 | `PUT /products/:id/units` | Replace units | FE-08 | `Unit[]` + `Idempotency-Key` | `204` | Proposed (FE) |
| 17 | `POST /uploads/photo` | Upload a compressed product photo | FE-06 | `multipart/form-data` `file` (JPEG ≤ 100 KB) or `{ dataUrl }` | `{ url }` | **Missing**. Until agreed, `photoUrl` carries a data URL (≈ 20–60 KB) |
| 18 | `GET /catalogue/templates` | Preloaded catalogue | FE-07 | — | `CatalogueTemplate[]` (≥ 30 items) | Proposed (FE) |
| 19 | `GET /alerts` | Current low-stock / near-expiry alerts | FE-14, FE-15 | — | `Alert[] { id, kind, productId, batchId?, message, createdAt }` | Proposed (FE) |
| 20 | `POST /push/subscriptions` | Register a web-push subscription | FE-15 *(Batch 3)* | `{ endpoint, keys: { p256dh, auth }, deviceId, userAgent? }` | `204` | **Missing** — frontend and mock built in Batch 3; still unconfirmed (listed in FRONTEND_PLAN only) |
| 21 | `DELETE /push/subscriptions` | Unsubscribe | FE-15 *(Batch 3)* | `{ endpoint }` | `204` | **Missing** — frontend and mock built in Batch 3; still unconfirmed |
| 22 | — (config) | VAPID public key | FE-15 | Build-time env `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, or `GET /push/config` → `{ vapidPublicKey }` | — | **Missing** — frontend and mock built in Batch 3; still unconfirmed |
| 23 | `GET /activity?before&limit&productId&userId&type` | Activity log | FE-18 *(Batch 4)* | Query parameters | `{ entries: ActivityEntry[], next?: string }`, where `ActivityEntry = { id, at, userId, userName, deviceId?, kind: StockEventType \| 'product.create' \| 'product.update' \| 'product.delete' \| 'units.replace' \| 'conflict.resolve', productId?, productName?, summary: string, qty?, unitName?, valueMinor? /* stripped for attendants */ }` | **Missing** (outline in FRONTEND_PLAN only) |
| 24 | `GET /reports/summary?from&to` | Weekly summary | FE-16 | — | `ReportSummary` | Proposed (FE) |
| 25 | `GET /reports/export.csv?kind&from&to` | CSV export (summary / sales / stock) | FE-16 | — | `text/csv` (UTF-8 with BOM so Excel reads it correctly) | Proposed (FE); BOM to be confirmed |
| 26 | `PUT /suppliers/:id`, `PUT /purchase-orders/:id`, `GET /suppliers/cost-history` | Supplier / PO data | P1 (FE-23); supplier *list* used by FE-11 | `Supplier`, `PurchaseOrder` | — | Proposed (FE). P1: only the supplier list in pulls is needed for MVP |
| 27 | `POST /audit/device-records` | Server copy of on-phone audit events, such as unsent changes thrown away on a shared phone | FE-04.5 *(Batch 2)* | `DeviceAuditRecord { id, at, deviceId, action: 'outbox.discard', byUserId, ofUserId, counts: Record<string, number>, items: [{ kind, id, productName?, qty?, unitName?, occurredAt }] /* no cost fields */ }` + `Idempotency-Key` | `204` | **Missing** (added in plan revision 2) |
| 28 | `GET /me` | Who is signed in, their shop, and their permissions | FE-05, FE-10 | — | `{ user { id, displayName, email, phone, role }, business { id, name, currency, timezone }, permissions: string[] /* D-012, e.g. 'cost.view' */ }` | Built against the backend (e310c82); not yet verified by this repo's integration tests |
| 29 | `POST /auth/reset-password` | Set a new password with a reset code | FE-05 | `{ code, newPassword }` | `204` | Built against the backend (e310c82); not yet verified by this repo's integration tests |
| 30 | `POST /counts` | Send a finished stock count for review (DEF-028) | FE-13 | `CountReviewRequest { id, businessId, countedByUserId, deviceId, scope, label?, startedAt, submittedAt, lines: [{ productId, unitId, countedQty, countedBase, expectedBase, countedAt }] }` + `Idempotency-Key`. Refuse unless `countedByUserId` = token user (403 `user_mismatch`) and `businessId` = token shop (403 `wrong_business`) | `CountReview` (`awaiting_confirmation`) | **Missing**: DEF-028 contract defined by the frontend (7 Dec 2026), not built on either side |
| 31 | `GET /counts` | List counts (`?status=`); also `GET /counts/:id` | FE-13 | — | `CountReview[]`. Owner/manager: the shop's; **attendant: own only**; another shop's or (attendant) someone else's id → 404 | **Missing**: DEF-028 contract defined by the frontend (7 Dec 2026), not built on either side |
| 32 | `POST /counts/:id/confirm` | Confirm a count | FE-13 | `{ deviceId, confirmedAt }` + `Idempotency-Key` | `CountReview` (`confirmed`, `confirmedBy`, `eventIds`). Owner/manager of the same shop only (attendant 403, other shop 404). Writes one count event per line: author = confirmer, `countedByUserId` = counter, `occurredAt` = line's `countedAt`. Already confirmed → returned unchanged; returned → 409 | **Missing**: DEF-028 contract defined by the frontend (7 Dec 2026), not built on either side |
| 33 | `POST /counts/:id/return` | Send a count back with a reason | FE-13 | `{ reason }` | `CountReview` (`returned`, `returnedBy`, `returnReason`); stock unchanged. Owner/manager only | **Missing**: DEF-028 contract defined by the frontend (7 Dec 2026), not built on either side |

Totals: **33 rows. 0 confirmed. 10 built against the backend** (rows 1–8, 28, 29; merge with `origin/main`, 7 Dec 2026). **12 proposed** (rows 12 and 15 flagged for FE-06/07). **11 missing** (rows 13, 17, 20, 21, 22, 23, 27, 30–33; row 22 is configuration).

## 3. Contracts that are missing or need decisions

1. **Auth and staff** (rows 1–8, 28, 29): the shapes now come from the real backend (merge, 7 Dec 2026). Still to confirm: invite code expiry and attempt limits; reset-code expiry; whether `/auth/refresh` should also return an updated role and permissions (today the phone keeps the ones from sign-in until the next sign-in, so a role change by the owner applies at the person's next sign-in); and the HttpOnly refresh cookie (A8).
2. **Bulk product create** (row 13): batch size limit; partial success semantics.
3. **Photo upload** (row 17): format, size limit, storage, and whether the phone queues the upload offline (proposed: queue the data URL, upload on sync, then patch `photoUrl`).
4. **Push** (rows 20–22): VAPID key distribution; one subscription per device and user; alert deduplication ("one push per item per day", BE-18).
5. **Activity** (row 23): which changes appear (proposed: all stock events, product and unit mutations, conflict resolutions); attendants see all entries without value fields (proposed) or only their own (to be decided).
6. **Conflict resolution authorization** (row 11): see §6.
7. **Future timestamps (DEF-012):** proposed rule: if `occurredAt` is more than 5 minutes ahead of server time, accept the event, flag an `out_of_order` conflict, and order it by received time. The frontend will show clock skew using `PullResponse.serverTime`.
8. **Error envelope:** proposed for all 4xx: `{ code: string, message: string /* plain words, user-safe */ }`. The frontend already reads `code` and `message`.
9. **CSV wording:** "Cost of goods sold" → "Cost of what you sold" (plain-words rule, DEF-018).
10. **NDPA/GDPR:** owner data export and delete (BE-21) will need a frontend entry point. It's not an FE P0 task, so it's flagged for planning.

## 4. Authentication integration requirements

| # | Requirement | Why the frontend depends on it |
|---|---|---|
| A1 | JWT access token (short-lived, e.g. 15 min) plus refresh token; `Session` includes `user` (with `role`) and `business` (with `currency`) | The UI derives permissions from `session.user.role` and formats money from `business.currency` |
| A2 | `401` only means "token invalid or expired". `403` means "not allowed for this role" | The engine refreshes on 401 and parks the item as rejected on 403 |
| A3 | Refresh tokens rotate, and a refresh failure returns 401 (400/403 are also treated as "refused") | **Implemented in Batch 0:** one single-flight renewal and one retry per request; network errors during renewal get 3 attempts (1 s, 3 s) and keep the session; a refusal marks the session expired, keeps the outbox and all data on the phone, and makes no further server calls until the same person signs in again. Verified only against a fake transport. |
| A4 | Login from several devices at once (BE-04 done-when) | Each phone has its own `deviceId` and outbox |
| A5 | `POST /auth/logout` revokes the refresh token | Sign-out wipes local data (DEF-005) and revokes the token on the server |
| A6 | A role change takes effect on the next refresh (new token carries the new role) | The frontend wipes cached data and does a full re-pull on role change (Batch 2) |
| A7 | TLS only; CORS allows the PWA origin; `Authorization` and `Idempotency-Key` headers allowed | Static PWA on a CDN calling the API cross-origin |
| A8 | **Preferred:** the refresh token is an HttpOnly, Secure, SameSite cookie, set and rotated by `POST /auth/refresh` (called with `credentials: 'include'`), so the PWA never stores it. Requires CORS with credentials for the PWA origin. | Frontend FE-05.1 provides a `HttpOnlyCookieStore` adapter. Until the backend supports cookies, the frontend uses a **temporary** `localStorage` refresh store (limitations in `docs/SESSION_SECURITY.md`). The access token is held in memory only. |
| A9 | The server **must** check that each event's `userId` equals the token's user and its `businessId` equals the token's shop, and reject mismatches (per-event `rejected` codes `user_mismatch`, `wrong_business`) | **Since Batch 2** the frontend never sends another person's queued changes (FE-04.5), and the mock enforces both checks (AUD-ISO-01/02). The server check is still required |

### 4.1 Auth and staff behaviour the frontend now relies on (Batch 2; to be confirmed)

| # | Behaviour | Frontend use |
|---|---|---|
| B1 | `POST /auth/signup` errors: 409 `phone_in_use`; 400 `invalid_phone`, `weak_password`, `missing_fields`, `invalid_currency`. Phone numbers in E.164 | Messages on the sign-up steps (409 jumps back to step 1) |
| B2 | `POST /auth/login`: 401 `invalid_credentials` for a wrong phone or password; 403 `removed` for a removed person | "Wrong phone number or password" / "removed from the shop" |
| B3 | `POST /auth/accept-invite`: 400 `invalid_code` (wrong code, wrong phone, or already used), 410 `code_expired`. The code is single-use and tied to the invited phone; 7-day expiry assumed | Join screen messages |
| B4 | `POST /staff/invites`: owner may invite `manager` or `attendant`; manager may invite `attendant` only; attendant 403. 409 `phone_in_use` if the number is already an active member | Invite form only offers allowed roles |
| B5 | `DELETE /staff/:id`: revokes an invite or removes a person. Nobody removes the owner or themselves; managers remove attendants only | Remove / Cancel invite buttons |
| B6 | After removal, that person's **next API call fails with 401**, and their refresh is refused, so the phone shows "sign-in expired" and holds their unsent changes. Login then gives 403 `removed` | AUD-ROLE-03 (mock) |
| B7 | `GET /staff` returns active and removed people plus pending invites (with `expiresAt`) for the caller's shop only | Staff screen |
| B8 | Every request is scoped to the token's shop; the role comes from the token, never from the request | Mock behaviour since Batch 2 (AUD-ROLE-02, AUD-ISO-01) |

### 4.2 Push notifications the frontend now relies on (Batch 3; to be confirmed)

| # | Behaviour | Frontend use |
|---|---|---|
| P1 | `POST /push/subscriptions` `{ endpoint, keys, deviceId, kinds }` is an **upsert by endpoint** for the token's person. Re-registering the same endpoint never creates a duplicate; an endpoint last registered to someone else moves to the caller | Repeated taps and re-registration on preference changes |
| P2 | `DELETE /push/subscriptions` `{ endpoint }` removes the caller's subscription; an unknown endpoint, or someone else's, is a silent 204 | Turning off; sign-out; switching person; retried later if offline |
| P3 | The server sends a person **only their own shop's alerts**, filtered by `kinds`, at most once per alert id per day (BE-18 "one push per item per day") | — |
| P4 | Payload `PushPayload { alertId, kind, businessId, userId, title, body, url? }` (pending). The service worker shows details only when `userId` and `businessId` match the person signed in on the phone; otherwise a generic notice. The tag is the alert id, so repeats replace rather than stack | `public/sw.js` `notificationFor` |
| P5 | When the push service answers 404/410 for an endpoint, delete that subscription (the phone may have removed it while offline) | The phone removes its browser subscription immediately, even offline |
| P6 | Removing a person deletes their subscriptions | Mock does this (AUD-PUSH-11) |
| P7 | VAPID public key: build-time `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (or `GET /push/config`, row 22). Without it the app shows "not set up for this shop yet" | Production build has no key today |
| P8 | Alert messages never contain cost (attendants receive them too) | AUD-ALRT-06 |

### 4.3 Requested from the backend team (owner's decisions, 7 Dec 2026)

To be sent to Chris / the backend team. The frontend contract for both is in `contract.ts` (`@pending`); the frontend side is documented in FRONTEND_REMEDIATION_PLAN.md §10 and not built yet.

| # | Request | Why |
|---|---|---|
| R1 | **`POST /auth/refresh` returns the person's current `user` (`id`, `displayName`, `role`) and `permissions`** (as `GET /me` does) | When the owner changes someone's role, the phone must apply it at the next renewal and remove newly restricted functions at once. Today the phone keeps the role from sign-in until the next sign-in. The server stays the final authority and must keep enforcing the current role on every call |
| R2 | **Stock count review**, rows 30–33: owners and managers view and confirm counts made by others in the same shop; attendants create and view their own only and confirm none (D-012 `count.submit`) | DEF-028 (High): attendants' counts can't be confirmed today |
| R3 | **`countedByUserId` on count events** written by a confirmation (author = confirmer) | Both identities are kept, in the activity log (FE-18) and in reports |
| R4 | A review is stored **only** if sent by the counter for the counter's shop; an attendant never sees another person's review | Shared phones: unsent changes are never submitted under someone else's identity |

## 5. Sync integration requirements

These are the existing contract rules from `FRONTEND_PLAN.md`, plus the items integration needs.

| # | Requirement |
|---|---|
| S1 | Money is an integer in minor units (`*Minor`). Quantities are decimals in base units (`*Base`), `numeric(14,4)`. |
| S2 | Event IDs are generated on the device. A repeated ID returns in `duplicates`, never as an error, including when the same event arrives from **another device**. |
| S3 | Projection order is `(occurredAt, id)`. A `count` sets stock as of its time. |
| S4 | Overselling is kept and flagged (`negative_stock`); a later stock-in covers it. Never overwritten. |
| S5 | Responses for attendants omit every cost field (see §6). |
| S6 | Attendants may `sale_void` only their own sale within 10 minutes; no `adjustment`; no mutations. |
| S7 | Mutations carry an `Idempotency-Key`; a repeated key is a no-op success. |
| S8 | `POST /sync/events` accepts up to **100** events per request. Partial acceptance is reported per event. A whole-request 4xx parks the batch on the phone. |
| S9 | 5xx, 408 and 429 are retryable (the phone backs off from 2 s to 5 min). Other 4xx are permanent. |
| S10 | `GET /sync/pull`: an opaque cursor; `full: true` means replace the local copy; deltas include deleted products (with `deletedAt`) and updated stock and batch rows for every product touched; includes `serverTime`. |
| S11 | The phone sends queued mutations and events in creation order. A `product.create` always arrives before events for that product. The server must not reject those events as `unknown_product` if they arrive in the same sync cycle. |
| S12 | Performance targets from the task plan: a fresh device syncs 1,500 SKUs in < 10 s on 3G (BE-12); p95 sync < 2 s under pilot load (BE-22). |
| S13 | Future-timestamp rule (§3 item 7). |

## 6. Authorization requirements (the backend must enforce these)

The frontend only **hides** controls. Under the clarified scope, these rules are the backend's responsibility and must be proven by API tests with real tokens.

| Endpoint / action | Owner | Manager | Attendant |
|---|---|---|---|
| Pull: cost fields (`costPerBaseMinor`, `valueMinor`, `lastCostPerBaseMinor`, `expectedCostPerUnitMinor`) | ✓ | ✓ | **stripped** |
| `sale`, `stock_in`, `spoilage`, `count` events | ✓ | ✓ | ✓ (cost fields on `stock_in` ignored or stripped) |
| `adjustment` events | ✓ | ✓ | **403 (rejected)** |
| `sale_void` | ✓ any | ✓ any | own sale, within 10 min only |
| Product, unit and catalogue mutations (create, bulk, update, delete, units) | ✓ | ✓ | **403** |
| `POST /sync/conflicts/:id/resolve` | ✓ | ✓ | **403** for every action (accept / adjust / void). **Not in the contract yet.** The mock enforces it since Batch 1 (AUD-RBAC-05/05b/05c); the real backend must too |
| Reports summary and every CSV kind | ✓ | ✓ | **403** |
| Cost history | ✓ | ✓ | **403** or empty |
| `GET /activity` | ✓ | ✓ | ✓ with **value fields stripped** (proposed) |
| Staff list / invites / remove | ✓ | ✓ invite attendants (proposed) | **403** |
| `GET /alerts`, push subscription | ✓ | ✓ | ✓ (alert messages must not contain cost) |
| `POST /audit/device-records` | ✓ | ✓ | ✓ for their own discards only. Discarding *another* user's held changes is owner/manager only |

## 7. Server-dependent tests still outstanding

None of these can be run until a staging API exists. Each one already exists as a mock-based test, or is planned. They need to be re-run against staging with real tokens, calling the API directly as well as through the UI.

| ID | Test | Mock-based counterpart | Server task |
|---|---|---|---|
| IT-01 | Offline events reach the server once; retry after a lost response creates no duplicates | `sync.test.ts`, AUD-OFF-02 | BE-10 |
| IT-02 | The same batch sent twice, from one or two devices, creates no duplicates | `sync.test.ts` | BE-10 |
| IT-03 | App restart with pending events, then sync | AUD-OFF-01 | BE-10/12 |
| IT-04 | Two and three devices oversell; the conflict is flagged and every device converges | week-3 test, AUD-SYNC-01 | BE-11/13 |
| IT-05 | Undo during an in-flight push ends with the sale voided on the server | AUD-OFF-05 (passes against the mock since Batch 1); E2E undo during slow sync | BE-10 |
| IT-06 | FEFO: a sale draws from the earliest expiry; the delivery → sale → count variance chain | `projection.test.ts` | BE-14/16/17 |
| IT-07 | Expiring and low-stock lists equal `GET /alerts` | AUD-ACC-FE14 | BE-18 |
| IT-08 | Report figures equal a hand-calculated test shop; the CSV opens in Excel and Sheets | `reports.test.ts` | BE-19/20 |
| IT-09 | An attendant token gets no cost fields in **any** response | AUD-RBAC-01 | BE-05 |
| IT-10 | An attendant token gets 403 on reports, CSV, adjustments, mutations, conflict resolve and staff | AUD-RBAC-02/03/05, `writeoff.test.ts` | BE-05 |
| IT-11 | Attendant `sale_void` rules (own sale, 10 minutes) | AUD-RBAC-04 | BE-05 |
| IT-12 | Token expiry: single refresh, then retry; a refresh failure shows "sign in again"; the outbox is kept and sent after re-login | Batch 0 unit tests; AUD-SHARE-09 (someone else signs in: changes held) | BE-04 |
| IT-13 | Sign-up → business → currency → invite → accept invite → attendant limits; removed person loses access | AUD-ACCT-01…05, AUD-ROLE-01…03; E2E account suite | BE-04/05/06 |
| IT-14 | Product created offline, then a delivery for it, synced in order | AUD-ACC-FE11 | BE-07/14 |
| IT-15 | Bulk add of 30 catalogue products in one request | Batch 5 | BE-08 |
| IT-16 | Photo upload queued offline, uploaded on sync | Batch 0/5 (to be agreed) | BE-07 |
| IT-17 | Push subscription registered; a low-stock push **actually arrives** on Android Chrome; at most one per item per day; tapping it opens Alerts; a push for another person or shop shows only the generic notice | AUD-PUSH-*, service-worker push tests, E2E with a **stubbed** push API (UI only; no delivery) | BE-18 |
| IT-18 | Activity log shows every change with user and time; no values for attendants | Batch 4 | Activity endpoint |
| IT-19 | 1,500 SKUs: fresh sync < 10 s on 3G; p95 sync < 2 s with 3 devices | — | BE-12/22 |
| IT-20 | Future-dated event flagged, not silently applied | — | BE-10/13 (rule pending) |
| IT-21 | A person's held changes are never accepted under another person's token; `user_mismatch` / `wrong_business` rejections | AUD-SHARE-01/10, AUD-ISO-01/02 | BE-05/10 |
| IT-22 | Attendant tokens cannot list, invite or remove staff; managers can't invite or remove managers; a role claimed by the client is ignored | AUD-ROLE-01/02 | BE-05/06 |
| IT-23 | Alerts from `GET /alerts` match the phone's own rules (ids and wording) for a hand-built shop; another shop's alerts are never returned | AUD-ALRT-01/05 | BE-18 |
| IT-24 | DEF-028: attendant sends a count for review; a manager of the same shop sees and confirms it; stock set; the event's author is the manager and `countedByUserId` the attendant; an attendant can't list, view or confirm others' counts; another shop gets 404 | AUD-COUNT-01…08 (expected failures until built) | Rows 30–33 |
| IT-25 | Owner demotes a manager to attendant; at the person's next renewal the phone shows attendant permissions (no cost, no reports) without signing in again; the server refuses manager-only calls immediately | AUD-ROLE-05 (expected failure until built) | R1 |

## 8. Frontend changes affecting integration (change log)

| Batch | Change | Backend impact |
|---|---|---|
| 0 | `POST /auth/refresh` request body: `{ refreshToken }` in storage mode; **empty body `{}` with `credentials: 'include'`** in cookie mode | Backend must accept the cookie-based form if A8 is adopted |
| 0 | `POST /auth/login` is sent with `credentials: 'include'` in cookie mode | Login must set the HttpOnly refresh cookie in cookie mode |
| 0 | Access token is never stored; after a restart the first API call is preceded by `POST /auth/refresh` | Refresh endpoint must be cheap and rate-limited sensibly (one call per app start per device) |
| 0 | A 401 after a successful renewal is treated as session expiry, never retried in a loop | Return 401 only for token problems (A2); return 403 for role refusals |
| 0 | Production builds are always http mode and contain no mock | Staging/production URLs come only from `NEXT_PUBLIC_API_URL` |
| 1 | The phone compares `PullResponse.serverTime` with its own clock on every pull and warns if they differ by more than 5 minutes | `serverTime` must be the server's real current time (UTC ISO-8601) on **every** pull response. The server-side rule for future-dated events (§3 item 7) is still needed |
| 1 | An event batch is marked "sending" before the request. If the page dies mid-request, the same event ids are sent again on the next sync | `POST /sync/events` must keep returning repeated ids in `duplicates` (S2). The frontend relies on this for crash recovery |
| 1 | A queued catalogue change that gets 401 is retried (after renewal), never parked | 401 must only mean token problems (A2); use 403/4xx for real refusals |
| 1 | Undo of a sale that may already be on the server sends `sale_void`, never a silent delete | Owner/manager voids must be accepted for any sale; attendant voids only for their own sale within 10 minutes (S6) |
| DEF-024 change | The service worker never caches or answers API calls: any same-origin request outside the app shell, any request with `Authorization`, and all writes go straight to the network | If the API is served from the same origin as the PWA (for example under `/api/`), its responses are never stored by the worker. Use normal HTTP caching headers (`Cache-Control: no-store` on authenticated responses is recommended) |
| 2 | The phone sends a person's queued changes only while that person is signed in. Changes made by someone else stay on the phone, sometimes for days, then arrive with their original `occurredAt` and `userId` | Accept late events from a person whose session is valid again; order by `occurredAt` (S3) |
| 2 | Thrown-away unsent changes produce `audit.record` → `POST /audit/device-records` (pending), sent by the person who threw them away; `ofUserId` may be someone else (owner/manager only) | Store as an audit entry; refuse an attendant's record about someone else (403) |
| 2 | Sign-out calls `POST /auth/logout` (best effort, 3 s cap), then the phone wipes cached shop data | Revoke the refresh credential (and clear the HttpOnly cookie in cookie mode) |
| 2 | The phone wipes cached shop data and re-pulls (`cursor` = none → full pull) whenever person, shop or **role** changes | A role change must be reflected in the next token and in pull filtering (cost fields) |
| 3 | The phone registers and removes push subscriptions as the signed-in person, and removes them before sign-out or a switch; removals that fail offline are retried later as the same person | P1, P2, P5 above |

## 9. Path to integration readiness

1. The backend confirms or amends rows 1–26 and §3, then publishes BE-03 (OpenAPI + generated client).
2. ✅ Frontend Batch 0 landed: mock excluded from production builds, refresh handling fixed, `initApi()` selects the client once at start-up.
3. Swap the types for the generated client and fix `http-client.ts`. CI must show **no** changes outside `src/lib/api/`.
4. Deploy a staging build with `NEXT_PUBLIC_API_MODE=http` and run IT-01…IT-20.
5. Only after that, mark integration items VERIFIED in this report.
