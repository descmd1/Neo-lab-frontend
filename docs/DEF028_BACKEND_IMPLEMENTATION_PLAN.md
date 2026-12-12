# DEF-028 and refresh permissions: backend implementation plan (revised)

| | |
|---|---|
| Status | **12 Dec 2026: B1 and B2–B4 merged on `main` (B2–B4 through PR #5, merge commit `404a45b`); B5 not started.** Verified with the frontend against a local controlled backend (A17); no deployed backend tested. Changes from this plan (branch and target `main`, migration numbering, variance owner/manager only, review fixes, 1,000-line limit): [FRONTEND_REMEDIATION_PLAN.md §10.5](FRONTEND_REMEDIATION_PLAN.md#105-current-status-12-dec-2026). (Originally: approved approach, not started.) |
| Date | 7 Dec 2026 |
| Basis | The backend readiness audit (7 Dec 2026) and the owner's decisions on it (below) |
| Backend repository | `descmd1/Neo-lab-backend` |
| Starting point | **`origin/staging` at `885353b`** ("feat(stock): stock-control rules, movements and count variance reads"). Re-checked on 7 Dec 2026 after the audit: still the head of `origin/staging`, 0 newer commits, GitHub Actions `success`. `staging` contains all of `main` (`a388ba4`) plus 11 commits. **Check again before branching**: if `origin/staging` has moved, start from its new head and re-check the files named below |
| Branch and PR target | **Superseded (owner, 11 Dec 2026):** B1 and B2–B4 were branched from and target **`main`**; reconciling `staging` is deferred and does not block DEF-028. (Originally: a feature branch from `origin/staging`, PRs to `staging`.) |
| Frontend counterpart | `src/lib/api/contract.ts` (`@pending` count-review types), FRONTEND_REMEDIATION_PLAN.md §10, readiness report §2 rows 30–34 and §4.3 |

## Owner's decisions (7 Dec 2026)

| # | Decision |
|---|---|
| 1 | **Permissions:** add `count.request_review` for owner, manager and attendant. **`count.submit` is unchanged** (owner and manager only) and stays required to confirm counts and post stock adjustments. D-012 is amended explicitly, never silently weakened |
| 2 | **Quantities:** decimal strings in every new count-review request and response field (D-055). The frontend converts them |
| 3 | **Paths:** `POST /stock/counts`, `GET /stock/counts`, `GET /stock/counts/:id`, `POST /stock/counts/:id/confirm`, `POST /stock/counts/:id/return` |
| 4 | **Counter identity:** the backend derives `countedByUserId` from the authenticated user; a supplied `countedByUserId` that differs → **403 `user_mismatch`**. A client-supplied identity is never the source of authorship |
| 5 | **Variance read:** `GET /stock/counts/:sessionId/variance` restricted: attendants only their own counts; owners/managers their business's; cross-business still blocked. The test that lets an attendant read another person's count is updated |
| 6 | **Own-count visibility:** application-level user filtering on top of the existing business-level forced RLS. **No `app.user_id` database setting.** Integration tests prove the service enforces it |
| 7 | **Tables:** new `count_review` and `count_review_line` in migration **`0009_count_review`**. The unused `count_session` / `count_line` tables are **not** extended or changed |
| 8 | **Login:** login, registration and invitation response shapes are **not** changed. Only `POST /auth/refresh` gains the current user and permissions |
| 9 | **OpenAPI and client:** regenerated in **B1 and B4** whenever the API changes (CI checks them); **B5** is documentation and final consistency checks |
| 10 | **Event ids:** **deterministic**, derived from the count review id and the product id; uniqueness **enforced in the database**; repeating a confirmation never creates a second stock adjustment |
| 11 | **Old reviews can be confirmed**, but: the original counting date is shown; sales and stock movements since the count are shown; a stale-count warning appears where appropriate; posting needs **explicit confirmation**; counting time and confirmation time are kept separately |
| 12 | **Pending review visibility:** only the original counter and the owners and managers of the same business can view a pending review; other attendants and other businesses cannot |
| 13 | **Stale-count policy:** a count is stale when **more than 24 hours** have passed since counting **OR** relevant stock movement happened since counting. The two reasons are reported separately (`age_threshold_exceeded`, `stock_movement_detected`). The 24 hours is defined **once, centrally, in the backend** and returned in every review (`staleThresholdHours`); the frontend never defines its own value or computes staleness. An owner/manager must acknowledge explicitly before a stale count is confirmed; counting and confirmation times stay separate |
| 14 | **Real-backend testing:** the frontend's normal integration target and normal tests are unchanged (demo backend). An **opt-in staging suite** (`tests/staging/def028.staging.test.ts`, [DEF028_STAGING_TEST_SUITE.md](DEF028_STAGING_TEST_SUITE.md)) tests the actual endpoints, success and authorization failures, only in two marked test shops, with explicit configuration and credentials, and nothing destructive. It must pass before DEF-028 is complete |

## Batches

Each batch is one PR into `staging`, with the full CI green (format, lint, typecheck, unit, integration against PostgreSQL, build, `openapi:check`, `client:check`, Docker image), and a stop for review.

### B1: Refresh response (decisions 8, 9)

| Change | Where |
|---|---|
| In the refresh transaction, also read `role` and `display_name` (it already reads `status`), and return them with the issued session. Same transaction and row lock: the single-use rules (lock, `used_at`, reuse ⇒ session revoked and audited, concurrent refresh ⇒ one winner) are unchanged, and no new failure point appears after the token is spent | `SessionService.refresh` in `src/modules/auth/session.service.ts` |
| `RefreshResponseDto extends TokensDto` with `user: SessionUserDto` and `permissions: string[]` (`permissionsFor(role)`); used by `AuthService.refresh` and the controller's `@ApiOkResponse` | `src/modules/auth/dto/session.dto.ts`, `auth.service.ts`, `auth.controller.ts` |
| Login, register, accept-invite: unchanged | — |

OpenAPI and client: **regenerate** `openapi/openapi.json` and `clients/typescript/schema.d.ts` in this batch (decision 9).

Tests (`test/integration/sessions.test.ts`):
- the refresh response carries the current user and permissions;
- owner demotes a manager → their next refresh returns `attendant` with the attendant list;
- a promotion is reflected the same way;
- every existing refresh test is unchanged and still passes: reuse, concurrent refresh, expiry, session cap.

### B2: Permission model and D-012 amendment (decision 1)

| Change | Where |
|---|---|
| Add `count.request_review` to `PERMISSIONS` and to the attendant set; owner and manager get it automatically | `src/modules/auth/rbac/permissions.ts` |
| One new matrix row ("Send a finished count for an owner or manager to confirm"); the four "pilot restriction" rows unchanged; `count.submit` described as now: "Submit a count and post its adjustments" (= confirm) | `docs/engineering/PERMISSIONS_MATRIX.md` (its doc test parses the table) |
| Decision-log entry amending D-012 explicitly (what is added, what is unchanged, why) | `docs/engineering/DECISION_LOG.md` |

Tests:
- `permissions.test.ts`: the matrix, including `permissionsFor('attendant')`, which becomes `['sale.record', 'stock.spoilage', 'count.enter', 'count.request_review']` in `PERMISSIONS` order;
- `permissions-doc.test.ts`: the doc and the code agree.

### B3: Migration `0009_count_review` (decisions 7, 10, 11)

| Table | Columns (outline) | Protections |
|---|---|---|
| `count_review` | `id` (the phone's count id), `business_id`, `counted_by_user_id`, `device_id`, `scope`, `label`, `started_at`, `submitted_at`, `status` (`awaiting_confirmation` / `confirmed` / `returned`), `confirmed_by_user_id`, `confirmed_at`, `event_ids uuid[]`, `returned_by_user_id`, `returned_at`, `return_reason`, `created_at` | Forced RLS (`enable_tenant_rls`); composite foreign keys `(business_id, counted_by_user_id / confirmed_by_user_id / returned_by_user_id) → app_user`, `(business_id, device_id) → device`; `UNIQUE (business_id, id)`; CHECKs: status ↔ decision fields (confirmed ⇒ confirmer and time and events; returned ⇒ returner, time and reason; awaiting ⇒ none), times in order; `forbid_business_id_change` trigger; **immutability trigger**: only `awaiting_confirmation` → `confirmed` or `returned`, nothing changes after a decision, no DELETE (error `AF001`, as for `stock_event`) |
| `count_review_line` | `business_id`, `count_review_id`, `product_id`, `unit_id`, `counted_qty numeric(20,6)`, `counted_base numeric(20,6)`, `expected_base numeric(20,6)`, `counted_at` | Forced RLS; `(business_id, count_review_id) → count_review`, `(business_id, product_id) → product`, `(business_id, unit_id) → unit`; `UNIQUE (count_review_id, product_id)`; non-negative quantities; **no UPDATE or DELETE** (trigger) |

Indexes: `(business_id, status, submitted_at)` and `(business_id, counted_by_user_id)`.

**Duplicate stock adjustments are impossible at the database level (decision 10):**
- Confirmation events get **deterministic ids**: a UUIDv5 of `"<review id>:<product id>"` in a fixed namespace constant. The existing `UNIQUE (business_id, client_event_id)` and `UNIQUE (business_id, id)` on `stock_event` refuse a second insert.
- A second guard, a partial unique index on `stock_event (business_id, (payload->>'countReviewId'), product_id) WHERE type = 'count' AND payload ? 'countReviewId'`, allows one count event per review line even if an id were ever computed differently.
- **Clients may not send `countReviewId`** on `POST /sync/events`; only the server writes it.

**Times kept separately (decision 11):**
- `count_review_line.counted_at`: when each product was counted.
- `count_review.submitted_at`: when it was sent for review.
- `count_review.confirmed_at`: the server clock at confirmation.
- The confirmation events use `occurred_at = counted_at`, while `received_at` records the confirmation time.

A matching `.down.sql`. `count_session` / `count_line` untouched.

Tests:
- `test/integration/migrations.test.ts`:
  - up, down, up on an empty database;
  - an upgrade from 0008 with existing data keeps every row;
  - the forced-RLS table count rises by 2;
  - rollback leaves 0001–0008 intact.
- `test/integration/constraints.test.ts`: every CHECK and trigger, including updates after a decision and deletes refused at the database level.
- `schema-drift` types in `src/platform/database/db-types.ts`.

### B4: Endpoints, service, authorization, audit, integration tests (decisions 3–6, 10–12)

| Route | Access | Behaviour |
|---|---|---|
| `POST /stock/counts` | `count.request_review` + `Idempotency-Key` (`mutation_receipt`) | Counter = `auth.userId`; a supplied `countedByUserId ≠ auth.userId` → 403 `user_mismatch` (audited); a `businessId` other than the token's → 403 `wrong_business`; lines validated (decimal strings, 6 places, D-004; products and units of this business); same id and same content → the stored review (retry); same id with different content → 409 `idempotency_conflict` |
| `GET /stock/counts` | Signed in | With `count.submit`: all of the business's reviews; without: `counted_by_user_id = auth.userId` only. `?status=` filter |
| `GET /stock/counts/:id` | Signed in | **Pending (and every other) review visible only to its counter and to callers with `count.submit` in the same business** (decision 12); anyone else → **404** (not 403: no existence leak); another business → 404 (RLS). Each line carries **`changesSinceCount`** (decimal strings: sales and other movements of that product after `counted_at`, their count and the latest time), and the review carries **`stale`** and **`staleReasons`** (decision 11) |
| `POST /stock/counts/:id/confirm` | `count.submit` | Lock the review row (`FOR UPDATE`); already confirmed → returned unchanged; returned → 409. **A stale review needs `acknowledgeChangesSinceCount: true`** in the body, else 409 `stale_count_unacknowledged` (decision 11: explicit confirmation is enforced by the server, not only the screen). Otherwise take the `sync_state` lock and insert one `count` event per line with **deterministic ids** (UUIDv5 of review id + product id; decision 10), `user_id` = confirmer, `device_id` = the token's device, `payload.countSessionId` = `payload.countReviewId` = review id, `payload.countedByUserId` = counter, `occurred_at` = the line's `counted_at`; then status `confirmed` with confirmer, server-time `confirmed_at` and event ids. Two database guards make a second set of events impossible (B3) |
| `POST /stock/counts/:id/return` | `count.submit` | Reason required; status `returned`; no events |
| `GET /stock/counts/:sessionId/variance` (existing) | Signed in, **now restricted** | With `count.submit`: as today. Without: only sessions whose count events have `payload.countedByUserId = auth.userId` (an attendant's counts reach stock only through a confirmed review); otherwise 404 |

**Stale-count policy (decisions 11 and 13):**
- **One central setting:** `COUNT_REVIEW_STALE_AFTER_HOURS = 24`, a single exported constant in a new domain module, e.g. `src/modules/inventory/domain/count-review.ts`.
  - Every staleness check reads it.
  - It is returned in every `CountReview` as `staleThresholdHours` and named in the OpenAPI description.
  - A unit test pins the value and that the service uses the constant, so no second copy can drift.
  - The frontend has **no** copy: it shows the server's `stale`, `staleReasons` and `staleThresholdHours`.
- **Reasons, computed at read and again at confirm time:**
  - `age_threshold_exceeded`: more than `COUNT_REVIEW_STALE_AFTER_HOURS` have passed between the earliest line `counted_at` and now.
  - `stock_movement_detected`: any stored stock event of a counted product (sale, void, delivery, spoilage, adjustment, or another count) replays after that line's `counted_at`.
  - Either one makes the review `stale`; both can apply.
- **Confirming a stale review:** needs `count.submit` **and** `acknowledgeChangesSinceCount: true`, else 409 `stale_count_unacknowledged`. The acknowledgement is recorded in `audit_log` with the reasons at that moment.
- **Times stay separate:** counting time (`counted_at`, the events' `occurred_at`) and confirmation time (`confirmed_at`, server clock).

OpenAPI and client: **regenerate in this batch** (decision 9).

Also:
- **Count events:** `payload.countedByUserId` is added to the count event schema as optional. Today the schema strips unknown fields, so without this the field would be lost. A client that sends it on `POST /sync/events` must give its own id, or the event is rejected (`user_mismatch`).
- **Audit:**
  - `count.review_submitted`, `count.confirmed`, `count.returned`;
  - denied attempts: `user_mismatch`; an attendant trying to confirm or return.
- **Cost:** none in any count-review response. The existing redaction interceptor stays as a safety net.

Integration tests (new `test/integration/count-review.test.ts`, PostgreSQL), mirroring the frontend's AUD-COUNT-01…08 and 06a–06e:
- **Who can do what:** each role's permissions (attendant 403 on confirm and return); the attendant sees only their own reviews, both list and get by id (decision 6); a manager and an owner see all.
- **Identity:** counter and confirmer are recorded; a mismatched `countedByUserId` → 403.
- **Duplicates:**
  - concurrent double confirm → one set of events;
  - confirm after confirm returns the same review;
  - return then confirm → 409.
- **Immutability:** a decided review and its lines are refused at the database level.
- **Isolation:** another business gets 404 on every route, plus a raw count under the runtime role, as `stock-control.test.ts` "keeps counts, movements and batches inside their own business" does.
- **Downstream:** a confirmed count appears in `/sync/pull`, `GET /stock`, movements and variance.
- **Pending visibility (decision 12):** the counter, an owner and a manager can read a pending review; a different attendant and another business get 404 (list and by id).
- **Deterministic ids (decision 10):**
  - the ids are the expected UUIDv5 values;
  - a second confirmation, including two concurrent ones, inserts nothing;
  - a direct insert of a second count event for the same review line is refused by the partial unique index (database level);
  - `POST /sync/events` refuses a client event carrying `countReviewId`.
- **Stale reviews (decision 11):**
  - a sale after the count makes the review stale with `stock_movement_detected`, and `changesSinceCount` shows it;
  - a count older than the threshold with no movement is stale with `age_threshold_exceeded` only;
  - `staleThresholdHours` equals the central constant;
  - confirming without the acknowledgement → 409 `stale_count_unacknowledged`; with it → confirmed;
  - `counted_at` and `confirmed_at` are both kept and differ.
- **Variance:**
  - the attendant reads their own confirmed count;
  - another attendant gets 404;
  - a manager reads it;
  - the existing test in `test/integration/stock-control.test.ts` ("shows no cost to attendants and allows only managers and owners to submit counts"), which asserts an attendant can read a manager's count (200), is **updated** to expect 404 for another person's count (decision 5).
- **Audit:** the audit rows are written.

Also update the full route × role matrix in `test/integration/rbac.test.ts`, which fails on any unlisted route.

### B5: Documentation, staging test shops and final consistency checks

- **Staging test shops** for the frontend's opt-in suite: two businesses named `DEF028 TEST …`, each with an owner account, and a `DEF028 TEST …` product with a base unit in shop A. Credentials go to the person running the suite, out of band (never committed). See [DEF028_STAGING_TEST_SUITE.md](DEF028_STAGING_TEST_SUITE.md).
- Final check that `openapi/openapi.json` and `clients/typescript/schema.d.ts` are current (already regenerated in B1 and B4) and that every new DTO is documented.
- `docs/engineering/HANDOFF.md`.
- `docs/engineering/DECISION_LOG.md`: new entries for decisions 2–7.
- `ARCHITECTURE.md` and `TEST_STRATEGY.md` where affected.
- A note to the frontend owner.

## Remaining inconsistencies between the repositories (to fix, mostly on the frontend side)

| # | Inconsistency | Where to fix | When |
|---|---|---|---|
| 1 | The frontend's demo backend gives attendants **no** permissions; the real backend gives `sale.record`, `stock.spoilage`, `count.enter` (and, after B2, `count.request_review`) | `src/lib/api/mock/auth.ts` `SERVER_PERMISSIONS` | Frontend DEF-028 implementation |
| 2 | The frontend's permission list has no entry for sending a count for review; `can()` maps only some backend names | `src/lib/auth/session.ts` (add e.g. `requestCountReview` → `count.request_review`) | Frontend DEF-028 implementation |
| 3 | The frontend's refresh handling ignores user and permissions in the response (AUD-ROLE-05 expected failure) | `HttpApiClient.refreshOnce` | After backend B1 |
| 4 | The frontend was connected (Chris, `e310c82`) to backend **`main`** (`a388ba4`). `staging` adds behaviour changes for the PWA that the frontend has not been checked against: 409 `unit_in_use` (D-054), six-decimal limit and a required note for adjustment reason "other" (D-062), new conflict kinds `clock_suspect`, `unit_mismatch` (D-057), void ordering, optional `since`/`changeCursor`, 4- vs 6-place projection rounding (D-062 item 5) | Frontend sync engine and screens | Separate task: [COMPATIBILITY_BACKEND_MAIN_VS_STAGING.md](COMPATIBILITY_BACKEND_MAIN_VS_STAGING.md) (C1–C7); **not part of DEF-028**, and DEF-028 does not switch the frontend to `staging` |
| 5 | The frontend's demo backend answers 501 for the count-review calls (by design until built) | `src/lib/api/mock/server.ts` | Frontend DEF-028 implementation |
| 6 | The frontend's `CountReviewLine` quantities are now decimal strings; the phone's local count model (`CountLine` in `src/lib/db/local-db.ts`) uses numbers | Conversion at the service layer (`src/lib/counts/review.ts`) | Frontend DEF-028 implementation |
| 7 | `GET /stock/counts/:id` and the existing `GET /stock/:productId/movements|batches` share the `/stock/` prefix. Fastify prefers the static `counts` segment, and product ids are UUIDs, so they cannot collide; the B4 tests should pin it (`GET /stock/counts/<uuid>` never reaches the product routes) | Backend B4 tests | B4 |

## Decisions resolved (7 Dec 2026)

- **Spec and client:** regenerated in B1 and B4; B5 documents and checks (decision 9).
- **Event ids:** deterministic, with database uniqueness (decision 10).
- **Old reviews:** confirmable, with the counting date, changes since, a stale warning and explicit confirmation; times kept separately (decision 11).
- **Stale policy:** more than 24 h OR stock movement, two separate reasons, one central backend setting (decision 13).
- **Real-backend testing:** an opt-in staging suite; normal tests stay on the demo backend; the default target is unchanged (decision 14).
- **Pending visibility:** counter, owners and managers of the business only (decision 12).

## Remaining decisions

None for the plan. Decisions 1–14 cover every point raised. **Prerequisites before DEF-028 can be completed:**
- backend B1–B4 merged to `staging`;
- the two staging test shops (B5);
- someone authorized to run the opt-in suite with credentials.
