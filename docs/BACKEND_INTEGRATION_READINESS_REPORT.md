# Backend integration readiness report (initial assessment)

| | |
|---|---|
| Date | 6 Dec 2026 · first written at `6f0b901`; updated after frontend Batches 0, 1, the DEF-024 change, 2 and **Batch 3**; DEF-028 rows 30–34 updated 12 Dec 2026; **compared route by route with backend `main` on 25 Dec 2026 (§2.0)** |
| Purpose | What has to be agreed, built and tested before the PWA can run against the Nest.js API. Kept separate from frontend completion on purpose: **mock results are not evidence of integration.** |
| Audience | Timi and Hammed (backend), Chris and Pascal (frontend) |
| Status | **Not ready for integration.** As of 25 Dec 2026, the backend implements most of the routes the frontend calls (§2.0), but **two confirmed mismatches break core flows** (sync pull, push subscriptions), five frontend calls have no backend route, and only the DEF-028 count endpoints have been exercised against a real server (A17, local and controlled). Earlier status (12 Dec): the frontend contract was a proposal the backend hadn't confirmed. |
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

### 2.0 Comparison with backend `main` (25 Dec 2026)

**Method:**
- Every request the frontend's real-backend client makes (`src/lib/api/http-client.ts`, `src/lib/operator/client.ts`,
  frontend `main` at `97e7900`) was compared with backend `descmd1/Neo-lab-backend` `main` at `c49963b`.
- Sources: the backend's generated OpenAPI (`openapi/openapi.json`, kept in step with the code by `openapi:check` and
  `test/unit/openapi.test.ts`), plus its request-validation schemas and contract types where the OpenAPI schema is
  empty.
- This is a **static** comparison. "Matches" means the method, path and field names agree; it is **not** runtime
  verification. Nothing in this table is verified at runtime except the DEF-028 count endpoints (A17, 12 Dec 2026,
  local controlled environment).

Status key:
- **Matches (unverified)**: route exists, and the request and response agree statically;
- **Mismatch**: route exists, but the frontend's request or response handling disagrees with it;
- **Missing**: no backend route;
- **Verified (local)**: exercised against a real backend in a controlled environment.

| Area | Frontend call | Backend `main` | Status | Notes |
|---|---|---|---|---|
| Auth | `POST /auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/reset-password`, `/auth/accept-invite` | same routes | Matches (unverified) | Login returns tokens and `user`; the frontend then calls `GET /me` for the business and permissions |
| Auth | `POST /auth/register` | same | Matches (unverified) | `registrationCode` is optional on the backend (open sign-up, D-073); the frontend no longer sends it. Row 3 below is out of date on this |
| Auth | `POST /auth/change-password` (first password, D-073) | same | Matches (unverified) | **Not listed in the 12 Dec inventory** (added by frontend PR #9) |
| Auth | `GET /me` | same | Matches (unverified) | `user { id, displayName, email, phone, role, mustChangePassword }`, `business`, `permissions` |
| Staff | `GET /staff`, `PATCH /staff/:id`, `POST /staff/:id/reset-code`, `GET`/`POST`/`DELETE /staff/invites` | same | Matches (unverified) | — |
| Staff | `POST /staff` (add a person directly, D-073) | same | Matches (unverified) | **Not listed in the 12 Dec inventory** (frontend PR #9). Body `{ displayName, role, temporaryPassword, email?, phone? }` |
| Audit | `GET /audit?page&pageSize&category` (audit log page, D-074) | same | Matches (unverified) | **Not listed in the 12 Dec inventory** (frontend PR #13) |
| Operator | 12 `/platform/operator/*` calls (sign-in, MFA, password, sessions, `me`, registration invites) | same | Matches (unverified) | **Not listed in the 12 Dec inventory** (frontend PR #8); a separate operator application |
| Sync | `POST /sync/events` | same | Matches (unverified) | The backend accepts up to 500 events per request (the frontend sends ≤ 100); the event `type`s agree (`stock_in`, `sale`, `sale_void`, `spoilage`, `adjustment`, `count`) |
| Sync | `GET /sync/pull?cursor=…` | `GET /sync/pull?since=…` | **Mismatch: breaks incremental sync** | The backend's query schema is strict and accepts only `since`, and expects the response's **`changeCursor`** (D-058) to be sent back. The frontend sends `cursor=` with the response's `cursor` (the event sequence). The first pull (no parameter) works; **every later pull would be refused with a validation error.** To be confirmed at runtime, then fixed on the frontend |
| Sync | `POST /sync/conflicts/:id/resolve` | same | Matches (unverified) | Body discriminated by `action`; whether attendants are refused (§6) to be verified at runtime |
| Products | `POST /products`, `DELETE /products/:id` | same | Matches (unverified) | **Implemented on the backend**, although the frontend still marks them `@pending` in `PENDING_ENDPOINTS` |
| Products | `PATCH /products/:id`, `PUT /products/:id/units` | same | Matches (unverified) | Product fields agree: `name`, `category`, `sku`, `barcode`, `reorderLevelBase`, `isFavourite`, `photoUrl`, `id`, `units` |
| Products | `POST /products/bulk` (FE-07.2) | — | **Missing** | The backend has `POST /products/from-catalogue`, a different contract (creates from catalogue templates). Decide which one the frontend uses |
| Products | photos as a data URL in `photoUrl` | `PUT`/`GET`/`DELETE /products/:id/photo` | To decide | `POST /uploads/photo` (row 17) does not exist; the backend has a per-product photo route instead. Whether `photoUrl` accepts a data URL needs checking |
| Catalogue | `GET /catalogue/templates` | same | Matches (unverified) | — |
| Alerts | `GET /alerts` | same | Matches (unverified) | The backend adds `status` (`open`/`read`/`dismissed`) and `PATCH /alerts/:id`, which the frontend does not use |
| Push | `POST /push/subscriptions` `{ endpoint, keys, deviceId, kinds }` | same route | **Mismatch: registration refused** | The backend schema is strict and accepts only `endpoint`, `keys`, `expirationTime?`, `userAgent?`. The frontend's `deviceId` and `kinds` would be refused |
| Push | `DELETE /push/subscriptions` with `{ endpoint }` | `DELETE /push/subscriptions/:id` | **Mismatch** | Removal is by subscription id |
| Push | VAPID public key | no route in the OpenAPI | To decide | The frontend reads `NEXT_PUBLIC_VAPID_PUBLIC_KEY` at build time |
| Activity | `GET /activity` | — | **Missing** | FE-18 is built against the demo backend only. The backend's `GET /audit` is a different, owner/admin-only record |
| Audit | `POST /audit/device-records` | — | **Missing** | Shared-phone discard records (FE-04.5) |
| Reports | `GET /reports/summary?from&to`, `GET /reports/export.csv?kind&from&to` | same | Matches (unverified) | The CSV `kind` values to be checked against the backend's list |
| Suppliers / POs | `PUT /suppliers/:id`, `PUT /purchase-orders/:id`, `GET /suppliers/cost-history` | same | Matches (unverified) | P1 |
| Stock counts (DEF-028) | `POST`/`GET /stock/counts`, `GET /stock/counts/:id`, `POST …/confirm`, `POST …/return` | same | **Verified (local)** | A17, 12 Dec 2026, local controlled environment; not staging or production |

**Backend routes the frontend does not call** (for reference; not required by the MVP screens as built):
- `GET /products`, `GET /products/:id`, `POST /products/:id/restore`, `GET /products/:id/convert`;
- `/categories`;
- `/stock`, `/stock/:productId/batches|movements` and the expired-batch approval;
- `GET /sync/conflicts`;
- the other `/reports/*`;
- `PATCH /alerts/:id`;
- `GET /catalogue`;
- `/health`, `/ready`.

**What follows from this:**
1. **Sync pull** blocks every frontend task that depends on sync (FE-04, 06, 09, 11, 12, 13, 14, 16, 17). It is the first
   thing the core-workflow integration must confirm and fix.
2. **Push** registration and removal need a frontend change, or a backend change, before FE-15 can work.
3. **Missing:**
   - `GET /activity`;
   - `POST /audit/device-records`;
   - `POST /products/bulk`, or adopting `/products/from-catalogue`;
   - the photo route decision;
   - the VAPID key source.
4. The frontend's `PENDING_ENDPOINTS` list is out of date: `POST /products`, `DELETE /products/:id` and
   `POST /push/subscriptions` now exist on the backend.

### 2.1 Endpoint inventory as of 12 Dec 2026 (superseded by §2.0 for route status)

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
| 13 | `POST /products/bulk` | Create many from the catalogue in one request (BE-08 done-when) | FE-07 *(Batch 5)* | `{ products: ProductWithUnits[] /* ≤ 100 */ }` + `Idempotency-Key` | `{ created: UUID[], rejected: [{ id, code, message }] }` | **Missing** — frontend and mock built in Batch 5 (FE-07.2: one `products.createMany` change per ≤ 100 products, `Idempotency-Key` = change id). Partial success not agreed: the frontend treats any refused item as refusing the whole change (its products are removed from the phone; any the shop did create return with the next pull) |
| 14 | `PATCH /products/:id` | Edit product fields | FE-06 | `ProductPatch` (name, category, sku, photoUrl, reorderLevelBase, isFavourite) + `Idempotency-Key` | `204` | Proposed (FE) |
| 15 | `DELETE /products/:id` | Soft delete | FE-06 | — + `Idempotency-Key` | `204` | Proposed (FE, flagged) |
| 16 | `PUT /products/:id/units` | Replace units | FE-08 | `Unit[]` + `Idempotency-Key` | `204` | Proposed (FE) |
| 17 | `POST /uploads/photo` | Upload a compressed product photo | FE-06 | `multipart/form-data` `file` (JPEG ≤ 100 KB) or `{ dataUrl }` | `{ url }` | **Missing**. Until agreed, `photoUrl` carries a data URL (≈ 20–60 KB) |
| 18 | `GET /catalogue/templates` | Preloaded catalogue | FE-07 | — | `CatalogueTemplate[]` (≥ 30 items) | Proposed (FE) |
| 19 | `GET /alerts` | Current low-stock / near-expiry alerts | FE-14, FE-15 | — | `Alert[] { id, kind, productId, batchId?, message, createdAt }` | Proposed (FE) |
| 20 | `POST /push/subscriptions` | Register a web-push subscription | FE-15 *(Batch 3)* | `{ endpoint, keys: { p256dh, auth }, deviceId, userAgent? }` | `204` | **Missing** — frontend and mock built in Batch 3; still unconfirmed (listed in FRONTEND_PLAN only) |
| 21 | `DELETE /push/subscriptions` | Unsubscribe | FE-15 *(Batch 3)* | `{ endpoint }` | `204` | **Missing** — frontend and mock built in Batch 3; still unconfirmed |
| 22 | — (config) | VAPID public key | FE-15 | Build-time env `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, or `GET /push/config` → `{ vapidPublicKey }` | — | **Missing** — frontend and mock built in Batch 3; still unconfirmed |
| 23 | `GET /activity` (`?before&limit&productId&userId&type`) | Activity log | FE-18 *(Batch 4)* | Query parameters (`limit` 1–200, default 50; `before` = `next` of an earlier page) | `ActivityPage { entries: ActivityEntry[], next? }`, newest first, where `ActivityEntry = { id, at, kind: StockEventType \| Mutation kind \| 'conflict.resolve' \| 'count.return', userId, userName, deviceId?, productId?, productName?, summary, qty?, unitName?, countedBy?, valueMinor? }` (`contract.ts`). **Shop-wide** for everyone in the shop; the actor is the person who made the change; `summary` never contains money; **`valueMinor` only for callers with `cost.view`** (owner's decision, Batch 4) | **Missing** (not on backend `main`; the frontend builds against the demo backend, `PENDING_ENDPOINTS`). Frontend consumers built in Batch 4: the `/activity` screen (FE-18.1: newest first, `next` paging, filters, money only with `viewCost`) and the phone's own unsent changes and discard records beside it (FE-18.3, no server call); all verified only against the demo backend |
| 24 | `GET /reports/summary?from&to` | Weekly summary | FE-16 | — | `ReportSummary` | Proposed (FE) |
| 25 | `GET /reports/export.csv?kind&from&to` | CSV export (summary / sales / stock) | FE-16 | — | `text/csv` (UTF-8 with BOM so Excel reads it correctly) | Proposed (FE); BOM to be confirmed |
| 26 | `PUT /suppliers/:id`, `PUT /purchase-orders/:id`, `GET /suppliers/cost-history` | Supplier / PO data | P1 (FE-23); supplier *list* used by FE-11 | `Supplier`, `PurchaseOrder` | — | Proposed (FE). P1: only the supplier list in pulls is needed for MVP |
| 27 | `POST /audit/device-records` | Server copy of on-phone audit events, such as unsent changes thrown away on a shared phone | FE-04.5 *(Batch 2)* | `DeviceAuditRecord { id, at, deviceId, action: 'outbox.discard', byUserId, ofUserId, counts: Record<string, number>, items: [{ kind, id, productName?, qty?, unitName?, occurredAt }] /* no cost fields */ }` + `Idempotency-Key` | `204` | **Missing** (added in plan revision 2) |
| 28 | `GET /me` | Who is signed in, their shop, and their permissions | FE-05, FE-10 | — | `{ user { id, displayName, email, phone, role }, business { id, name, currency, timezone }, permissions: string[] /* D-012, e.g. 'cost.view' */ }` | Built against the backend (e310c82); not yet verified by this repo's integration tests |
| 29 | `POST /auth/reset-password` | Set a new password with a reset code | FE-05 | `{ code, newPassword }` | `204` | Built against the backend (e310c82); not yet verified by this repo's integration tests |
| 30 | `POST /stock/counts` | Send a finished stock count for review (DEF-028) | FE-13 | `CountReviewRequest { id, businessId, countedByUserId, deviceId, scope, label?, startedAt, submittedAt, lines: [{ productId, unitId, countedQty, countedBase, expectedBase, countedAt }] }` + `Idempotency-Key`; quantities are decimal strings (D-055). Needs **`count.request_review`** (all roles). The counter is the token's user; a different `countedByUserId` → 403 `user_mismatch`; another shop's `businessId` → 403 `wrong_business` | `CountReview` (`awaiting_confirmation`) | **Implemented on backend `main` at `404a45b`** (PR #5); passed local, controlled real-backend integration verification with the PWA (A17, 12 Dec 2026, [evidence](remediation-evidence/def-028/staging-suite.txt)). **Not verified on a deployed staging or production backend**, and not deployed anywhere yet. Removed from `PENDING_ENDPOINTS` (12 Dec 2026) |
| 31 | `GET /stock/counts` | List counts (`?status=`); also `GET /stock/counts/:id` | FE-13 | — | `CountReview[]` (quantities are decimal strings (D-055)). Callers with `count.submit` (owner/manager): the shop's; others (attendant): **own only**, pending ones included; another shop's or (attendant) someone else's id → 404. Each line has server-computed `changesSinceCount` (decimal strings); the review has `stale`, `staleReasons` (`age_threshold_exceeded`, `stock_movement_detected`) and `staleThresholdHours` (the backend's single central setting, 24 h) | **Implemented on backend `main` at `404a45b`** (PR #5); passed local, controlled real-backend integration verification with the PWA (A17, 12 Dec 2026, [evidence](remediation-evidence/def-028/staging-suite.txt)). **Not verified on a deployed staging or production backend**, and not deployed anywhere yet. Removed from `PENDING_ENDPOINTS` (12 Dec 2026) |
| 32 | `POST /stock/counts/:id/confirm` | Confirm a count | FE-13 | `{ acknowledgeChangesSinceCount?, deviceId?, confirmedAt? }` (device and time informational: server uses the token's device and its clock) + `Idempotency-Key` | `CountReview` (`confirmed`, `confirmedBy`, `eventIds`). Needs **`count.submit`** (attendant 403, other shop 404). Writes one count event per line with a **deterministic id** (UUIDv5 of review id + product id; unique in the database): author = confirmer, `countedByUserId` = counter, `countSessionId` = `countReviewId` = review id, `occurredAt` = line's `countedAt`; `confirmedAt` = server clock. Already confirmed → returned unchanged; returned → 409; **stale and not acknowledged → 409 `stale_count_unacknowledged`** | **Implemented on backend `main` at `404a45b`** (PR #5); passed local, controlled real-backend integration verification with the PWA (A17, 12 Dec 2026, [evidence](remediation-evidence/def-028/staging-suite.txt)). **Not verified on a deployed staging or production backend**, and not deployed anywhere yet. Removed from `PENDING_ENDPOINTS` (12 Dec 2026) |
| 33 | `POST /stock/counts/:id/return` | Send a count back with a reason | FE-13 | `{ reason }` | `CountReview` (`returned`, `returnedBy`, `returnReason`); stock unchanged. Needs **`count.submit`** | **Implemented on backend `main` at `404a45b`** (PR #5); passed local, controlled real-backend integration verification with the PWA (A17, 12 Dec 2026, [evidence](remediation-evidence/def-028/staging-suite.txt)). **Not verified on a deployed staging or production backend**, and not deployed anywhere yet. Removed from `PENDING_ENDPOINTS` (12 Dec 2026) |
| 34 | `GET /stock/counts/:sessionId/variance` | Expected stock and variance of a count session | FE-13 | — | `CountVarianceLine[]` (decimal strings) | **Exists in backend `staging`** (`885353b`, D-062), any signed-in user today. **To change (agreed 7 Dec 2026):** attendants only their own counts; owners/managers their business's; other shops 404. **Built in backend `main` (`404a45b`), stricter by the owner's decision:** owners and managers only (`count.submit`); attendants 403. The frontend does not call it |

Totals: **34 rows. 0 confirmed. 10 built against the backend** (rows 1–8, 28, 29; merge with `origin/main`, 7 Dec 2026). **1 exists in backend `staging` and is to be restricted** (row 34). **12 proposed** (rows 12 and 15 flagged for FE-06/07). **11 missing** (rows 13, 17, 20, 21, 22, 23, 27, 30–33; row 22 is configuration).

## 3. Contracts that are missing or need decisions

1. **Auth and staff** (rows 1–8, 28, 29): the shapes now come from the real backend (merge, 7 Dec 2026). `/auth/refresh` returning the current role and permissions is agreed (§4.3 R1). Still to confirm: invite code expiry and attempt limits; reset-code expiry; and the HttpOnly refresh cookie (A8).
2. **Bulk product create** (row 13): batch size limit; partial success semantics.
3. **Photo upload** (row 17): format, size limit, storage, and whether the phone queues the upload offline (proposed: queue the data URL, upload on sync, then patch `photoUrl`).
4. **Push** (rows 20–22): VAPID key distribution; one subscription per device and user; alert deduplication ("one push per item per day", BE-18).
5. **Activity** (row 23): **decided (owner, Batch 4):** activity is shop-wide for everyone in the shop, attendants included; financial fields only for callers with `cost.view` (checked by permission, not role); never another shop. Proposed sources: all stock events, every queued change (product, units, supplier, purchase order, discard record, count sent for review), conflict resolutions and returned counts. Still to be built and confirmed by the backend.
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

### 4.3 Requested from the backend team: agreed 7 Dec 2026

The owner approved the backend audit's approach with the decisions below. The backend work is planned in five batches in [`DEF028_BACKEND_IMPLEMENTATION_PLAN.md`](DEF028_BACKEND_IMPLEMENTATION_PLAN.md) (starting point: backend `origin/staging` at `885353b`). The frontend contract is in `contract.ts` (`@pending`); the frontend side is in FRONTEND_REMEDIATION_PLAN.md §10.

| # | Request | Decision |
|---|---|---|
| R1 | `POST /auth/refresh` returns the current `user` (`id`, `displayName`, `role`) and `permissions` | Agreed (backend batch B1). Login, registration and invitation responses are **not** changed for now; the phone keeps calling `GET /me` after them |
| R2 | Stock count review, rows 30–33 under `/stock/counts`, quantities as decimal strings (D-055) | Agreed (B3, B4) |
| R3 | `countedByUserId` on count events written by a confirmation (author = confirmer) | Agreed (B4) |
| R4 | Counter derived from the token; a different `countedByUserId` → 403 `user_mismatch` | Agreed (B4) |
| R5 | New permission **`count.request_review`** (owner, manager, attendant); **`count.submit` unchanged** (owner, manager) and required to confirm, return and post count events | Agreed (B2), as an explicit D-012 amendment |
| R6 | `GET /stock/counts/:sessionId/variance` restricted: attendants their own counts only; owners/managers their business; cross-business still 404 | Agreed (B4); the backend test that let an attendant read another person's count is to be updated |
| R7 | Own-count visibility enforced in the application, on top of the existing business-level forced RLS; **no `app.user_id` database setting** | Agreed (B4), with integration tests |
| R8 | OpenAPI spec and TypeScript client regenerated in B1 and B4 (CI checks them); B5 documentation and final checks | Agreed |
| R9 | Confirmation event ids deterministic (review id + product id); a second set refused by the database | Agreed (B3, B4) |
| R10 | Old reviews confirmable with: counting date, changes since the count (per line), stale warning, explicit acknowledgement enforced by the server, counting and confirmation times kept apart | Agreed (B3, B4) |
| R10a | **Stale policy:** stale when more than 24 h since counting OR relevant stock movement since counting; separate reasons `age_threshold_exceeded` and `stock_movement_detected`; the 24 h defined **once** in the backend (`COUNT_REVIEW_STALE_AFTER_HOURS`) and returned as `staleThresholdHours`; the frontend has no copy | Agreed 7 Dec 2026 (B4) |
| R11 | A pending review is visible only to its counter and to owners/managers of the same business | Agreed (B4) |
| R12 | **Two staging test shops** for the frontend's opt-in DEF-028 suite: businesses named `DEF028 TEST …` with owner accounts, and a `DEF028 TEST …` product in shop A; credentials passed out of band, never committed | Agreed 7 Dec 2026 (B5). The frontend's normal integration target is unchanged ([DEF028_STAGING_TEST_SUITE.md](DEF028_STAGING_TEST_SUITE.md)) |

**Separate task, not DEF-028:** the frontend has not been checked against behaviour that backend `staging` adds over `main` (six-decimal limit, unit-factor freeze, 3-character note, new conflict kinds, void ordering, 6-place rounding). See [COMPATIBILITY_BACKEND_MAIN_VS_STAGING.md](COMPATIBILITY_BACKEND_MAIN_VS_STAGING.md). The frontend's integration target is **not** switched to `staging` as part of DEF-028.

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
| IT-24 | DEF-028: attendant sends a count for review; a manager of the same shop sees and confirms it; stock set; the event's author is the manager and `countedByUserId` the attendant; an attendant can't list, view or confirm others' counts; another shop gets 404; stale reasons and acknowledgement; no duplicate posting | AUD-COUNT-01…10b (expected failures until built); **opt-in staging suite** `tests/staging/def028.staging.test.ts` (skipped unless configured) | Rows 30–33, R12 |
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
