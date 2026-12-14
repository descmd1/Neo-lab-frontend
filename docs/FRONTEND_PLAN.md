# Frontend plan — Afro Food Inventory PWA

Source of truth: *PRD: Inventory Management Tool for Small Afro Food Businesses* (30 Nov 2026) and *Afro Food Inventory MVP Task Plan*. Owner of all frontend tasks: **Joel Iziren**.

## Approach: build against a mock UI/API, swap in the real backend later

The app is built against the **API contract the backend will expose**, not against the backend itself.

```
screens ──► src/lib/sync/actions.ts (writes) ──► IndexedDB outbox ──► sync engine ──► ApiClient
        ◄── src/lib/hooks (live reads)       ◄── IndexedDB snapshot ◄──────────────── ApiClient
                                                                  ApiClient = MockApiClient | HttpApiClient
```

- `src/lib/api/contract.ts` — every request/response type. This is the frontend's proposal for **BE-03**. When Timi publishes the OpenAPI spec + generated client, replace these types with re-exports from it and fix compile errors in `http-client.ts` only.
- `src/lib/api/http-client.ts` — the **only** file that knows endpoint paths (listed at the top of the file).
- `src/lib/api/mock/`: **demo and test only**, never in a production build (loaded by `initApi()` behind a build-time check; enforced by ESLint, `tests/architecture.test.ts` and the bundle guard). An in-browser fake backend implementing BE-05, 10–13, 16, 18–20 and 25: idempotent ingestion, replay projection, cursor pulls, conflict flags, FEFO, alerts, reports, CSV export and attendant field-stripping. It comes with a seeded demo shop ("Mama Ngozi Foods", NGN, 18 products, 4 weeks of history).
- Builds: `npm run build` = **production** (`http`, real API, `NEXT_PUBLIC_API_URL=…`); `npm run build:demo` / `npm run dev` = mock. Session and token storage: [SESSION_SECURITY.md](SESSION_SECURITY.md).
- `src/lib/domain/projection.ts` — the FEFO and event-replay rules. The same code runs on the phone and in the mock server. The backend can port it 1:1 and use `tests/projection.test.ts` and `tests/reports.test.ts` as acceptance tests.

### Contract rules the backend must honour
1. Money is an integer in minor units (`*Minor`). Quantities are decimals in the product's base unit (`*Base`), stored as numeric(14,4).
2. Stock event IDs are generated on the device. `POST /sync/events` must treat a repeated ID as a **duplicate** (return it in `duplicates`), never as an error.
3. Projection order is `(occurredAt, id)`. A `count` event sets stock **as of its time**, so later sales apply on top.
4. Overselling is kept and flagged (`negative_stock` conflict), never overwritten. A later stock-in covers loose negative stock.
5. Responses for attendants omit every cost field (`costPerBaseMinor`, `valueMinor`, `lastCostPerBaseMinor`, `expectedCostPerUnitMinor`, report cost fields).
6. Attendants may `sale_void` only their own sale within 10 minutes. They cannot send `adjustment` events or mutations.
7. Mutations (catalogue/supplier edits) carry an `Idempotency-Key` header.

## Task status

Statuses follow [FRONTEND_REMEDIATION_PLAN.md](FRONTEND_REMEDIATION_PLAN.md) §3. **VERIFIED (LOCAL)** means the local acceptance checks passed (unit or integration tests and a browser E2E test against the mock), with no open Critical or High defect. Mock results are never counted as server results. Device, real-backend and timed checks are listed separately in the [frontend completion report](FRONTEND_COMPLETION_REPORT.md).

Last updated: **after the DEF-027 fix** (7 Dec 2026).

| ID | Task (MVP Task Plan) | Status | Open defects | Notes |
|---|---|---|---|---|
| FE-01 | Wireframes | BLOCKED (design) | — | Design deliverable |
| FE-02 | UI kit tokens + hi-fi screens | IN PROGRESS | — | Tokens are placeholders until Waarith's UI kit. Batch 5 (FE-02.1): `ink-faint` and `warn-600` darkened to WCAG AA (DEF-013 fixed; `tests/contrast.test.ts`); to be confirmed in the UI kit |
| FE-03 | PWA scaffold, manifest, SW, installable, < 5 MB budget in CI | **VERIFIED (LOCAL)** | — | DEF-024 change: route data (`index.txt`) precached; offline in-app navigation, direct navigation, reload and offline fallback page all covered by E2E; service worker caches only the app shell (DEF-025); an interrupted first install heals itself. Budget and isolation checks pass (1.29 MB). External: Android 9 install; first CI run Back to IMPLEMENTED: the owner rated DEF-027 High (7 Dec 2026); it returns to VERIFIED (LOCAL) only after the fix and 12 consecutive clean full runs DEF-027 fixed (7 Dec 2026): an uncontrolled page asks the active worker to claim it (once, bounded, no reload); **12/12 consecutive full runs clean, retries off** → VERIFIED (LOCAL) again |
| FE-04 | Offline data layer and sync engine | **VERIFIED (LOCAL)** | DEF-012 (backend rule only) | Batch 1: atomic claims, safe undo. **Batch 2 (FE-04.5): the sync engine only sends the signed-in person's own changes; anyone else's are held; ownership is checked before every pull.** External: real server |
| FE-05 | Auth and onboarding | **VERIFIED (LOCAL)** | — | Batch 2: welcome, sign-up (you → shop → currency), sign-in, join with code, staff and invites, sign-out, route guard; demo auto-sign-in removed. E2E for each. Merge with `origin/main`: the sign-in screens are now AuthScreen (sign in, join, new business with an operator registration code, password reset) on the same routes, and auth/staff calls use the real backend shapes (built against the backend, not yet integration-tested here); staff screen with deactivate, role change and reset codes. E2E for each. External: real auth API; timed "< 2 min" with a person |
| FE-06 | Products | IMPLEMENTED | — | Batch 1: a refused new product is removed from the phone; "Try again" restores it (DEF-017). Batch 5 (FE-06.2): delete asks in the app's ConfirmSheet (DEF-020 fixed; `e2e/dialogs.demo.spec.ts`). Products E2E beyond delete: Batch 6 |
| FE-07 | Catalogue picker | IMPLEMENTED (criterion met on the **proposed** catalogue, pending product-owner approval) | — | Batch 5: 34-item proposed catalogue (`docs/PROPOSED_CATALOGUE.md`, measures flagged for confirmation) generated into the demo backend (FE-07.1); bulk add as one `products.createMany` change, **pending** `POST /products/bulk` (FE-07.2); "Start from an empty shop" in the demo tools (FE-07.3). DEF-011 fixed on the frontend; AUD-ACC-FE07 passes; E2E empty shop → 30 products in one change. External: the backend catalogue seed (BE-08), the bulk endpoint, and the timed "30 products in < 20 min" with a person |
| FE-08 | Units editor | IMPLEMENTED | — | — |
| FE-09 | Quick Sale | **VERIFIED (LOCAL)** | — | Offline sale in 2 taps (E2E); undo during sync correct (DEF-003); Sell reachable by in-app link offline (DEF-024 fixed). External: timing on a 2 GB Android Back to IMPLEMENTED with FE-03 (DEF-027, High) VERIFIED (LOCAL) again with FE-03 (DEF-027 fixed; 12/12 clean runs) |
| FE-10 | Role-aware UI | IMPLEMENTED | — | Batch 2: cached data wiped and re-pulled on any change of person, shop or role (DEF-005 fixed; AUD-RBAC-06 passes unchanged); local view drops cost for non-cost roles; the mock decides roles from its own registry (a phone can't claim a role); attendant E2E: no Reports, Staff or cost on delivery. Full attendant audit of every screen: Batch 6 (FE-10.3) Merge: permissions follow the backend D-012 matrix (`GET /me`), so attendants no longer record deliveries or confirm counts; the mock refuses both (AUD-ROLE-04) |
| FE-11 | Stock-in (delivery) | IMPLEMENTED | — | — |
| FE-12 | Spoilage / adjustment | IMPLEMENTED | DEF-018 | — |
| FE-13 | Stock count | IMPLEMENTED | DEF-026 (Low), **DEF-028 (High)** | Batch 2: counts are per person on shared phones. Offline count E2E (1 item); 50 items at the data layer; the 50-item browser test is planned for Batch 6. Batch 5 (FE-13.2): stopping a count asks in the app's ConfirmSheet (DEF-020 fixed) |
| FE-14 | Near-expiry and low-stock lists | IMPLEMENTED | — | Batch 3: the alert rules are now one shared function used by the mock server and the phone (`computeAlerts`), so the lists match by construction (AUD-ALRT-01, AUD-ACC-FE14). Content of the /attention screen not yet checked in a browser (Batch 6) |
| FE-15 | Push subscription + alerts centre | **VERIFIED (LOCAL)** (frontend part) | — | Batch 3: alerts centre (current online / saved on this phone offline, with last-check time; read marks per person), bell with unread count, notification settings (explain first; states unsupported / install-needed / not-set-up / blocked / off / on; dismissed note; kinds; turn off), single-flight subscribe/unsubscribe, release on sign-out and switching, service worker shows details only for the signed-in person and shop and de-duplicates by alert id. Unit + E2E with a **stubbed** browser push API. **External: real push delivery on Android Chrome (BE-18).** Endpoints pending |
| FE-16 | Reports + CSV | IMPLEMENTED | DEF-018 | — |
| FE-17 | Sync status + conflict review | IMPLEMENTED | — | Batch 3: the pill says "Sending N" only when N changes are actually being sent (it used to say so during a pull); AUD-PILL-01. Conflict resolution in the browser is planned for Batch 6 |
| FE-18 | Activity log | IN PROGRESS | DEF-007 (High) | Batch 4: FE-18.2 (contract, `getActivity()` **pending**, demo backend) merged (PR #3, `9f4a0cb`); FE-18.1 `/activity` screen merged (PR #4, `81e7374`); FE-18.3 (this phone's unsent changes and discard records) built, in review. All against the demo backend: `GET /activity` does not exist on the real backend |
| FE-19 | Empty states, plain-word copy, first-run tips | IMPLEMENTED | — | Batch 5: plain words for the three DEF-018 findings and a banned-jargon scan of all user-facing text (FE-19.1, `tests/jargon.test.ts`); dismissible first-run tips on Sell, Count, Delivery and Products, once per person on the phone (FE-19.2, DEF-014; E2E) |
| FE-20 | Performance pass | IN PROGRESS | — | Batch 0 removed mock code from production builds |
| FE-21 | Playwright E2E + device testing | IN PROGRESS | DEF-008 (High, partly addressed) | Batch 0: ESLint (DEF-009 fixed), Playwright harness, 4 smoke tests. Full suite in Batch 6 |
| FE-22/23/24 | Recipes, suppliers & POs, locations (P1) | Not in MVP | — | — |

**Counts:** VERIFIED (LOCAL) 5 · IMPLEMENTED 11 · IN PROGRESS 4 · NOT STARTED 0 · BLOCKED 1. (After the DEF-027 fix: FE-03 and FE-09 → VERIFIED (LOCAL) again, after 12 consecutive clean full runs.)

### Remediation subtasks

| Subtask | Parent | Batch | Defect | Status | Evidence |
|---|---|---|---|---|---|
| FE-21.1 ESLint flat config, import restrictions, CI lint step | FE-21 | 0 | DEF-009 | **Done**: lint passes; restriction negative control fails as intended | `remediation-evidence/batch-0/lint.txt` |
| FE-03.1 Mock isolation (dynamic import, dev-tools module, connectivity abstraction, bundle guard) | FE-03 | 0 | DEF-021 | **Done** | `bundle-inspection.txt`, `bundle-guard-negative.txt`, `tests/architecture.test.ts` |
| FE-05.1 Session and token abstraction (memory access token; refresh store: temporary storage / HttpOnly cookie) | FE-05 | 0 | DEF-015 (frontend part) | **Done** (cookie mode unverified until backend support) | `tests/auth.test.ts` AUD-AUTH-05/06; [SESSION_SECURITY.md](SESSION_SECURITY.md) |
| FE-04.1 Single-flight, bounded renewal; session-expired state and re-sign-in | FE-04 | 0 | DEF-022, DEF-023 | **Done** | AUD-AUTH-01…04, 07, 08, 09; `before-fix.txt`; E2E expiry smoke |
| FE-21.2 Playwright harness + smoke tests | FE-21 | 0 | DEF-008 (start) | **Done** | `e2e-smoke.txt` (4/4) |
| FE-04.2 Atomic claim (`sending`); undo voids an in-flight sale; stale-claim recovery; "Sync now" coalescing | FE-04 | 1 | DEF-003 | **Done** | AUD-OFF-05, AUD-DUP-01…06; E2E undo during slow sync; `remediation-evidence/batch-1/before-fix.txt` |
| FE-04.3 401 / expiry keep queued changes pending | FE-04 | 1 | DEF-010 | **Done** | AUD-ENG-01 |
| FE-04.4 Sync loop removes all its listeners | FE-04 | 1 | DEF-019 | **Done** | AUD-ENG-03 |
| FE-06.1 Refused new product removed; "Try again" restores; correct labels on the Sync screen | FE-06 | 1 | DEF-017 | **Done** | AUD-ENG-02, 02b |
| FE-17.1 Per-item sync states; phone-clock warning | FE-17 | 1 | DEF-012 (frontend part) | **Done** | AUD-SYNC-02, 02b; E2E (states, clock warning) |
| FE-10.1 Mock server refuses conflict resolution for attendants | FE-10 | 1 | DEF-004 (frontend/mock part) | **Done** | AUD-RBAC-05, 05b, 05c |
| FE-13.1 Demo seed never dated in the future | FE-13 | 1 | DEF-016 | **Done** | AUD-SEED-01, 01b, 02 |
| Audit tests moved into `tests/audit/` (assertions unchanged; two open defects kept as `it.fails`) | FE-21 | 1 | — | **Done** | `tests/audit/*.test.ts` |
| FE-03.2 DEF-024: route data (`index.txt`) precached; RSC requests served from the precache; payload URLs loaded as pages map back to their page; offline fallback page; precache top-up after an interrupted install | FE-03 | DEF-024 change (between Batch 1 and 2) | DEF-024 | **Done** | `e2e/offline-navigation.demo.spec.ts`; `tests/service-worker.test.ts`; `remediation-evidence/def-024/` |
| FE-03.3 DEF-025 (found in this change): service worker caches only the app shell; API calls, authenticated requests and other same-origin GETs are never stored | FE-03 | DEF-024 change | DEF-025 | **Done** | `tests/service-worker.test.ts` (DEF-025 block); E2E cache-contents test |
| DEF-026 (found in this change): "Count saved" screen can vanish straight after confirming | FE-13 | Not scheduled (Low) | DEF-026 | Open | Noted in `e2e/offline-navigation.demo.spec.ts` |
| DEF-027 (found in the Batch 3 follow-up): a page loaded while the service worker first activates can stay uncontrolled (`clients.claim()` race); about one E2E failure in two full runs | FE-03, FE-21 | Separate change before Batch 4 (**High**, owner, 7 Dec 2026) | DEF-027 | **Fixed** | AUD-CTRL-01…08; `e2e/sw-control.demo.spec.ts` (before-fix run fails); 12/12 clean full runs (`remediation-evidence/def-027/`) |
| DEF-028 (found in the merge with `origin/main`): an attendant's stock count can never be confirmed. The backend D-012 matrix lets only owners and managers confirm counts, and the count screen tells the attendant to ask one to "sign in here and confirm it"; but since Batch 2 counts are kept per person, so the owner or manager signing in on that phone does not see it | FE-13 | Separate change before Batch 4 (**High**, owner, 7 Dec 2026). **12 Dec 2026: 19/19 tests pass; backend B1–B4 merged on `main` (`404a45b`); real-backend acceptance passed in a local controlled environment; 12 clean browser runs outstanding (plan §10.5)** | DEF-028 | Open | 19 DEF-028 tests written as expected failures: 17 count tests (AUD-COUNT-01…05, 06a–06e, 07–10, 10b, with 04 and 06c for manager and owner) and 2 role tests (AUD-ROLE-05/06); stale-count policy and opt-in staging suite (`tests/staging/`, skipped by default) agreed 7 Dec 2026; DEF-011 tracked separately; shared-phone rule corrected and API decisions agreed 7 Dec 2026 (`/stock/counts`, decimal strings, `count.request_review`); backend plan `DEF028_BACKEND_IMPLEMENTATION_PLAN.md` (`tests/audit/count-review.test.ts`, `tests/auth.test.ts`); contract `@pending` (readiness rows 30–33) |
| Compatibility with backend `staging` (separate task, owner 7 Dec 2026): six-decimal limit, unit-factor freeze (409 `unit_in_use`), 3-character note for adjustment "other", conflict kinds `clock_suspect` / `unit_mismatch`, void ordering, 6-place rounding | FE-04, FE-08, FE-12, FE-17 | Not scheduled; **not part of DEF-028**; the integration target is not switched to `staging` until approved | — | Open | `COMPATIBILITY_BACKEND_MAIN_VS_STAGING.md` (C1–C7) |
| FE-05.2 Welcome, sign-up (you → shop → currency), sign-in; states for loading, validation, wrong password, phone in use, offline | FE-05 | 2 | DEF-001 | **Done** | `e2e/account.demo.spec.ts`; `tests/auth-forms.test.ts`; AUD-ACCT-01…03 |
| FE-05.3 Staff list, invite (6-digit code), revoke/remove, join with code | FE-05 | 2 | DEF-001 | **Done** | AUD-ACCT-04/05, AUD-ROLE-01/03; E2E invite → join |
| FE-05.4 Route guard, sign-out, demo auto-sign-in removed (demo sign-in buttons on /welcome, demo builds only) | FE-05 | 2 | DEF-001 | **Done** | E2E guard; production smoke |
| FE-04.5 Sync boundary: only the signed-in person's changes are sent; held changes; keep/discard choice; device audit trail plus server copy | FE-04 | 2 | — (approval condition) | **Done** | AUD-SHARE-01…10; E2E shared phone + discard; `remediation-evidence/batch-2/before-fix.txt` |
| FE-10.2 Data isolation: cached shop data wiped on change of person/shop/role (checked before every pull); cost dropped from the local view for non-cost roles | FE-10 | 2 | DEF-005 | **Done** | AUD-RBAC-06 (unchanged), AUD-SHARE-07/08 |
| FE-10.4 Mock decides roles from its own registry; per-business mock servers; server refuses wrong shop / wrong author | FE-10 | 2 | — (mock fidelity) | **Done** | AUD-ROLE-02, AUD-ISO-01/02 |
| Pending contracts (auth, staff, invites, device audit) marked `@pending`; `PENDING_ENDPOINTS` checked against the readiness report | FE-05 | 2 | — | **Done** | `tests/pending-endpoints.test.ts` |
| FE-15.1 Alerts centre: current / saved-on-this-phone with last check; shown at once while asking the shop; read marks per person; bell | FE-15 | 3 | DEF-006 | **Done** | AUD-ALRT-01…06, 02b; E2E alerts centre |
| FE-15.2 Notification settings: explain first, states, dismissed, kinds, turn off; single-flight; 20 s subscribe limit; release on sign-out / switch; cleanup retried as the same person | FE-15 | 3 | DEF-006 | **Done** | AUD-PUSH-01…11, 04b, 07b, 07c; E2E permission/subscription |
| FE-15.3 Service worker: details only for signed-in person + shop; generic otherwise; tag = alert id (no duplicates); click focuses the app | FE-15 | 3 | DEF-006 | **Done** | `tests/service-worker.test.ts` (push block) |
| Shared alert rules (`computeAlerts`) for mock server and phone | FE-14 | 3 | — | **Done** | AUD-ALRT-01, AUD-ACC-FE14 |
| Batch 3 follow-up: regression tests for the push read that doesn't wait for the service worker, and for the settings card applying only the latest read | FE-15 | 3 | — | **Done** | AUD-PUSH-12, 12b; E2E "service worker not installed yet", "slow state read…" (before-fix runs fail) |
| FE-18.1 `/activity` screen: newest first, "Load more" (API page links, no duplicates), filters for product, person and type (a filter change starts again from the first page; late answers for an older filter are dropped), who / what / product / quantity / when, value only with the effective `viewCost` (`cost.view`), loading, empty, error (Try again) and offline states; "Activity" in More | FE-18 | 4 | DEF-007 | **Done** (PR #4, merged `81e7374`; demo backend only) | `tests/activity-screen.test.ts` (22); `e2e/activity.demo.spec.ts` (5 of its tests) |
| FE-18.2 Activity contract, `getActivity()` (pending), demo backend | FE-18 | 4 | DEF-007 | **Done** (PR #3, merged `9f4a0cb`; endpoint pending on the backend) | `tests/activity.test.ts` (18) |
| FE-18.3 Activity screen sections "On this phone, not sent yet" (outbox: waiting, sending, not accepted; the maker as actor; someone else's held changes show their kind only unless the reader has `deleteRecords`) and "Thrown away on this phone" (`deviceAudit`: who threw away whose changes, kinds, items, never cost); money only with `viewCost`; shown offline; same filters; a change already in the shop's list is not shown twice | FE-18 | 4 | — | **Built, in review** (branch `feat/fe-18-3-local-activity`) | `tests/activity-local.test.ts` (12); `e2e/activity.demo.spec.ts` (FE-18.3 and Batch 4 tests, 3) |
| FE-07.1 Proposed catalogue (34 items, measures flagged for the product owner) in `docs/PROPOSED_CATALOGUE.md`; demo templates generated from it (`npm run catalogue`) | FE-07 | 5 | DEF-011 | **Done** (pending product-owner approval) | `tests/catalogue.test.ts` (≥ 30, one base and one default sale unit, positive sizes, generated file matches the document); AUD-ACC-FE07 now passes |
| FE-07.2 Bulk add as one `products.createMany` change per ≤ 100 products (**pending** `POST /products/bulk`) | FE-07 | 5 | DEF-011 | **Done** (endpoint pending) | `tests/catalogue.test.ts` (one change, one request, refused batch removed and restored, HTTP shape); `e2e/catalogue.demo.spec.ts` |
| FE-07.3 "Start from an empty shop" in the demo tools | FE-07 | 5 | DEF-011 | **Done** | `tests/catalogue.test.ts`; `e2e/catalogue.demo.spec.ts` (empty shop → pick 30 → prices → 30 products in one change) |
| FE-02.1 Contrast: `ink-faint` #6f685e, `warn-600` #8f5300 (≥ 4.5:1) | FE-02 | 5 | DEF-013 | **Done** (to confirm in the UI kit) | `tests/contrast.test.ts` (36 pairs) |
| FE-19.1 Terminology ("Deliveries", "oldest stock first", "Cost of what you sold" in the demo CSV) | FE-19 | 5 | DEF-018 | **Done** | `tests/jargon.test.ts` (banned-terms scan of user-facing text, negative control) |
| FE-19.2 Dismissible first-run tips, once per person (Sell, Count, Delivery, Products) | FE-19 | 5 | DEF-014 | **Done** | `tests/tips.test.ts`; `e2e/tips.demo.spec.ts` |
| FE-06.2 / FE-13.2 Shared `ConfirmSheet` instead of `window.confirm` (delete product, stop count); the Staff screen's reset-code `alert()` replaced too | FE-06 / FE-13 | 5 | DEF-020 | **Done** | `e2e/dialogs.demo.spec.ts` (any native dialog fails it); `tests/no-native-dialogs.test.ts` |
| FE-21.3–21.5, FE-10.3, FE-20.1 | FE-21, FE-10, FE-20 | 6 | DEF-008 | Not started | — |

## Contract additions needed for the remaining tasks
Agree these with Timi before building:
- **FE-05**: `POST /auth/signup {ownerName, phone, password, businessName, currency}` → Session; `POST /staff/invites {name, phone, role}` → Invite with 6-digit code; `POST /auth/accept-invite`.
- **FE-06/07**: mutations `product.create {productId, product}` → `POST /products` and `product.delete {productId}` → `DELETE /products/:id` (soft delete). *Implemented in the contract, mock server and `http-client.ts` as a proposal — still to confirm with Timi.* `POST /uploads/photo` → URL is not built yet: for now `photoUrl` holds a compressed JPEG data URL (≤480 px, ~20–60 KB) sent in `product.create` / `product.update`. `GET /catalogue/templates`.
- **FE-15**: `POST /push/subscriptions {endpoint, keys}`.
- **FE-18**: `GET /activity?before&limit&productId&userId&type` → `{entries:[{event, userName, productName, valueMinor?}], next}`.
- **FE-22**: `Recipe {id, name, priceMinor, ingredients[{productId, unitId, qty}]}`; a menu sale is recorded as one `sale` event per ingredient, all sharing `recipeSaleId`.
- **FE-24**: optional `locationId` on every event; `pull(cursor, locationId)`; transfer = `adjustment(-, reason 'transfer')` at the source location + `stock_in(transferId)` at the destination.

## Week gates you can demo now
- **Week 3 — offline sale on 2 devices, synced and merged**: open `/` and `/?device=B` in two tabs. Go to More → Network → Offline in both and sell the last items of the same product on each. Switch both back online: both sales are kept and the Sync screen flags "Sold more than we had". This is covered by `tests/sync.test.ts`.
- **Week 4 — delivery → FEFO sale → count variance**: Home → Record delivery (add a batch with an expiry date) → Sell (the earliest-expiring batch goes first) → Count (review shows the variance). FEFO and variance logic are covered by tests.
