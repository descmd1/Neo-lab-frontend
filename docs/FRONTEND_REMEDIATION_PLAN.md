# Frontend completion: remediation plan (revision 2)

| | |
|---|---|
| Date | 6 Dec 2026 |
| Code baseline | `main` at `6f0b901` |
| Milestone | **Frontend completion.** All 21 P0 frontend tasks (FE-01 to FE-21) implemented and tested with local tools and mock services. Backend integration is tracked separately in [`BACKEND_INTEGRATION_READINESS_REPORT.md`](BACKEND_INTEGRATION_READINESS_REPORT.md). |
| Approval | Approved with conditions on 6 Dec 2026. This revision adds those conditions (section 2). |
| Unchanged | The original audit documents ([`POST_BUILD_ACCEPTANCE_REPORT.md`](POST_BUILD_ACCEPTANCE_REPORT.md), [`REQUIREMENTS_TRACEABILITY_MATRIX.md`](REQUIREMENTS_TRACEABILITY_MATRIX.md), [`DEFECT_REGISTER.md`](DEFECT_REGISTER.md), [`RELEASE_READINESS_REPORT.md`](RELEASE_READINESS_REPORT.md)) stay as the audit record. Defect IDs DEF-001 to DEF-020 refer to the register. DEF-021 to DEF-023 are defined in section 4. |

**Revision history**

| Rev | Date | Change |
|---|---|---|
| 1 | 6 Dec 2026 | Frontend-first re-assessment, seven batches, decisions requested |
| 2 | 6 Dec 2026 | Approval conditions added: marking of pending contracts, shared-phone protection with an audit record, a replaceable session/token store, dev-only dependencies, a catalogue proposal for product-owner review, completion criteria and regression tests per batch, subtask IDs traced to FE tasks, a regression test required for every defect |

## 1. Ground rules for all batches

1. **The FE task IDs and acceptance criteria from the MVP Task Plan don't change.** All new work is a subtask with a traceable ID: `FE-nn.m`, parent `FE-nn`.
2. **A defect counts as fixed only when a regression test reproduces it** (it fails before the fix and passes after) and that test is in the repo's test suite or CI.
3. **Pending contracts are never presented as existing backend features.** That applies to code, UI copy and reports.
4. **Mock success is never reported as server success.** Server-dependent checks stay in the backend readiness report.
5. **No P1 features** (FE-22/23/24, WhatsApp digest).
6. **Each batch ends with:**
   - a list of changed files;
   - `typecheck`, `lint` (from Batch 0), unit tests, the batch's E2E specs, `build` and the bundle checks, all run with real results reported;
   - the tracker in `FRONTEND_PLAN.md` updated;
   - the backend readiness report updated where contracts changed;
   - a small commit with no co-author lines;
   - the remaining work listed.
7. **A task is marked VERIFIED (LOCAL) only when its local acceptance criteria have passed:** unit or integration tests **and** a browser E2E test against the mock, with no open Critical or High defect against the task.

## 2. Approval conditions and how each is met

### 2.1 Pending API contracts
- **Where:** new types in `src/lib/api/contract.ts`, under a section headed `PENDING BACKEND CONFIRMATION`. Each type and `ApiClient` method gets a JSDoc tag: `@pending Backend has not confirmed this endpoint (see BACKEND_INTEGRATION_READINESS_REPORT.md §2 row n)`.
- **One list of paths:** `http-client.ts` keeps an exported `PENDING_ENDPOINTS` list. A unit test fails if a pending method's path isn't in that list, or if the readiness report's endpoint table no longer lists it as pending.
- **Contracts added:**

  | Area | Contract | Batch |
  |---|---|---|
  | Auth | `SignupRequest`, `LoginRequest`, `logout` | 2 |
  | Staff | `StaffMember`, `CreateInviteRequest`, `Invite`, `AcceptInviteRequest` | 2 |
  | Audit | `DeviceAuditRecord`: `POST /audit/device-records`, needed for discarded changes (2.2) | 2 |
  | Push | `PushSubscriptionRequest`, VAPID config | 3 |
  | Activity | `ActivityEntry`, `ActivityPage` | 4 |
  | Products | `products.createMany` mutation | 5 |

- **UI copy:** never says something "was saved on the server" for a pending feature unless the call actually succeeded. In mock mode the More page shows "Demo mode: not connected to a real server".

### 2.2 Shared phones: unsent changes are never credited to another user
**Subtask FE-04.5** (parent FE-04) with **FE-05.4** (sign-out and switching), Batch 2.

**Rules:**
1. Every outbox entry records the `userId` of the person signed in when it was made. Events already carry `userId`; mutations will too (Dexie schema v2; existing entries are assigned to the signed-in user during migration).
2. **The sync engine only sends entries whose `userId` matches the current signed-in user.** Entries for anyone else are *held*. This rule holds even if every UI check fails.
3. **Sign-out with unsent changes** opens a sheet showing:
   - the count and a breakdown, for example "3 sales, 1 delivery, 1 product change not sent yet";
   - **Send now (recommended):** stay signed in and sync;
   - **Sign out and keep them on this phone:** they're sent only when *the same person* signs in again;
   - **Throw them away:** a second step explains the consequences ("Other phones and reports will never include these. Stock on this phone will change back. This can't be undone.") and requires an explicit confirmation (a checkbox plus a button labelled "Throw away 5 changes").
4. **Switching account while someone else's changes are held:**
   - Sign-in is allowed.
   - The new user sees a notice: "5 changes from Amaka are waiting on this phone. They'll be sent when Amaka signs in."
   - They can't send those changes. Only the owner, or a manager, can throw them away, with the same two-step confirmation.
   - The notice shows counts and types only; quantities are hidden from attendants.
5. **Audit record for every discard**, kept in two places:
   - **On the phone:** a new device-owned Dexie table `deviceAudit`, never wiped on sign-out. It records id, time, device, who discarded (id, name, role), whose changes they were, counts by type, and a summary of each discarded item (type, product name, quantity, unit, original time, event or mutation id). **No cost values are kept.**
   - **For the server:** a `DeviceAuditRecord` queued in the outbox under the discarding user's identity (**PENDING**: `POST /audit/device-records`), so the record reaches the server when online.
   - Both appear in the activity log (Batch 4).
6. Rejected items follow the same per-user rule.

**Regression tests (Batch 2):**

| Test | Checks |
|---|---|
| AUD-SHARE-01 | User A's queued events are never pushed with user B's session (the mock server records the session user for each received event; the test asserts that no event arrives with `userId ≠ session user`) |
| AUD-SHARE-02 | Sign-out with pending items is blocked until a choice is made |
| AUD-SHARE-03 | "Keep" → A signs in again → the items are sent under A |
| AUD-SHARE-04 | Discard writes a `deviceAudit` record and a queued audit record with the right counts and no cost fields |
| AUD-SHARE-05 | An attendant can't discard another user's items |
| E2E | Two-user shared-phone flow |

### 2.3 Token storage: a replaceable session abstraction
**Subtask FE-05.1** (parent FE-05), Batch 0. It fixes the frontend part of DEF-015 and enables DEF-022/023.

**Design:**

| Piece | Held where | Survives restart? | Why |
|---|---|---|---|
| **Access token** | **Memory only** | No | Short-lived; never written to storage |
| **Session profile** (user id, name, role, business, currency; no secrets) | `localStorage` | Yes | Needed to use the app offline after a restart |
| **Refresh credential** | Behind a `RefreshCredentialStore` interface | Depends on the adapter | See below |

The two `RefreshCredentialStore` adapters, selected with `NEXT_PUBLIC_AUTH_REFRESH=cookie|storage`:

- `HttpOnlyCookieStore` (**preferred for production**): JavaScript never sees the refresh token. `POST /auth/refresh` is called with `credentials: 'include'`, and the server sets and rotates an HttpOnly, Secure, SameSite cookie. Implemented and unit-tested with a fake transport. **It can't be verified until the backend supports cookies** (readiness report §4).
- `LocalStorageRefreshStore` (**temporary**): used in mock mode and until the backend offers cookies. Marked `TEMPORARY` in the code.

After a restart there's no access token, so the app works offline from the profile, and the first network call triggers a renewal.

**Documented limitations:** a new `docs/SESSION_SECURITY.md` (Batch 0) records that:
- a refresh token in `localStorage` can be read by any script injected through XSS;
- mitigations are a strict CSP, short refresh lifetime with rotation, revoking on logout, and wiping on sign-out;
- this is **not** the final production security decision.

**Renewal rules (DEF-023):**
1. **Single flight:** at most one renewal at a time. Concurrent 401s wait for the same renewal.
2. **Bounded retry per request:** at most 1 renewal plus 1 retry. A 401 after a successful renewal is treated as session expiry, never as another loop.
3. **Network failure during renewal:** up to 2 more attempts (1 s, then 3 s), then report "offline". The session is kept, and the sync engine's own backoff takes over.
4. **Renewal refused (401/403):** session expired (DEF-022).

**Session expiry (DEF-022):**
- Clear the tokens; keep the profile, outbox and local data.
- The app shows a "Your sign-in has expired" screen. It doesn't log the user out silently.
- Signing in as the **same** user resumes everything, including sending the outbox.
- Signing in as a **different** user follows the shared-phone rules (2.2) and the data wipe (DEF-005).

**Regression tests (Batch 0):**

| Test | Checks |
|---|---|
| AUD-AUTH-01 | 5 parallel requests get 401 → exactly 1 renewal call |
| AUD-AUTH-02 | Server always answers 401 → exactly 1 renewal plus 1 retry, then a session-expired event (no loop) |
| AUD-AUTH-03 | Renewal network error → 3 attempts in total, then `NetworkError`; session kept |
| AUD-AUTH-04 | Renewal returns 401 → session expired; outbox untouched |
| AUD-AUTH-05 | Access token never appears in `localStorage` or IndexedDB |
| AUD-AUTH-06 | Cookie adapter sends `credentials: 'include'` and stores nothing |

### 2.4 Development dependencies stay out of production
- `@playwright/test`, `eslint` (plus `eslint-config-next`) and `lighthouse` are installed as **devDependencies** only.
- **Bundle guard** (`scripts/check-bundle.mjs`, extended): it fails CI if `out/` contains:
  - any marker of mock code or demo data (`Mama Ngozi`, `MockServer`, `buildSeed`), checked on the **http-mode** build;
  - any dev-tool marker (`@playwright`, `lighthouse`, `eslint`), checked on every build.
- **Lint rule:** `no-restricted-imports` forbids importing `@/lib/api/mock/*` outside `src/lib/api/`, and forbids importing Playwright or Lighthouse from `src/`.

### 2.5 Catalogue: a proposal awaiting product-owner review
- **Batch 5 deliverable:** `docs/PROPOSED_CATALOGUE.md`, with at least 30 items. Each row gives name, category, base unit, selling units, conversion factors, and a **"Needs product-owner confirmation" flag** on every factor that varies by market or region (for example derica, mudu, paint bucket, "cup", bunch sizes, carton counts).
- The mock templates are generated from the same list, with a code comment `PROPOSED — not approved by product owner`.
- The catalogue is **not** marked approved anywhere until the product owner signs off. FE-07's "30 products" criterion is tested against the proposal and reported as "met on the proposed catalogue".

### 2.6 Order and per-batch criteria
Batches run 0 → 6. Each one has its own completion criteria and regression tests (section 6).

### 2.7 Separate reports
- `docs/FRONTEND_COMPLETION_REPORT.md`: created at the end of Batch 6 and updated in outline after each batch.
- `docs/BACKEND_INTEGRATION_READINESS_REPORT.md`: updated whenever a batch adds or changes a contract.

## 3. Status definitions

| Status | Meaning |
|---|---|
| **VERIFIED (LOCAL)** | Local acceptance criteria passed: unit or integration tests and a browser E2E test against the mock, with no open Critical or High defect |
| **IMPLEMENTED** | Built and logic-tested; browser E2E missing, or a High defect open |
| **IN PROGRESS** | Partly built |
| **NOT STARTED** | No meaningful implementation |
| **BLOCKED** | Needs a design deliverable or an external decision |

External verification (real backend, Android devices, timed user tests) is tracked separately and never counted from mock runs.

## 4. Defects found in re-inspection (added to scope)

| ID | Severity | Finding | Evidence |
|---|---|---|---|
| DEF-021 | Medium | The mock server and demo seed ship in every build, including http mode (a 57 KB chunk containing "Mama Ngozi"). `AppShell.tsx`, `more/page.tsx` and `hooks/index.ts` import mock modules directly. | Import search; search of `out/_next/static/chunks` |
| DEF-022 | Medium | No session-expired / re-authentication state; a failed renewal just surfaces as `ApiError(401)` | `http-client.ts` lines 50–54 |
| DEF-023 | Medium | Unbounded retry after renewal (it can loop); no coordination between concurrent renewals | Same |
| DEF-024 | **High** | *(found during Batch 1 testing)* Offline, an in-app link to a screen whose page data (`<route>/index.txt`, the RSC payload) wasn't fetched while online fails: Next.js falls back to loading `…/index.txt` as a page, and the service worker answers with the cached Home page. In a probe from Home offline, "Count stock" opened but "Record delivery" and "Products" landed on Home. Cause: `scripts/postbuild.mjs` leaves `.txt` files out of the precache list. Proposed fix: precache the RSC payloads (about 17 small files) and match them ignoring the query string in `public/sw.js`. | E2E `[OPEN: DEF-024]` in `e2e/sync.demo.spec.ts` (expected failure) |
| DEF-025 | **High** | *(found during the DEF-024 change; fixed in it)* The service worker cached every same-origin GET, API responses included when the API shares the origin, cache-first, ignoring the query string and `Authorization` | `tests/service-worker.test.ts`; E2E cache-contents test |
| DEF-026 | Low | *(found during the DEF-024 change; open)* FE-13: the "Count saved" screen can vanish straight after confirming, because the active-count view unmounts on submit. The toast still confirms | Noted in `e2e/offline-navigation.demo.spec.ts` |

## 5. Current task status (baseline, before Batch 0)

| ID | Status | Open defects |
|---|---|---|
| FE-01 | BLOCKED (design) | — |
| FE-02 | IN PROGRESS | DEF-013 |
| FE-03 | VERIFIED (LOCAL)* | DEF-021 |
| FE-04 | IMPLEMENTED | DEF-003 (High), 010, 012, 019, 022, 023 |
| FE-05 | NOT STARTED | DEF-001 (Critical), 015 |
| FE-06 | IMPLEMENTED | DEF-017, 020 |
| FE-07 | IMPLEMENTED (criterion not met) | DEF-011 |
| FE-08, FE-11, FE-12, FE-14, FE-16 | IMPLEMENTED | DEF-018 (FE-12, FE-16) |
| FE-09 | IMPLEMENTED | DEF-003 (via FE-04) |
| FE-10 | IN PROGRESS | DEF-005 (High), 004 |
| FE-13 | IMPLEMENTED | DEF-016, 020 |
| FE-15 | NOT STARTED | DEF-006 (High) |
| FE-17 | IMPLEMENTED | DEF-004, 012 |
| FE-18 | NOT STARTED | DEF-007 (High) |
| FE-19 | IN PROGRESS | DEF-014, 018 |
| FE-20 | IN PROGRESS | DEF-021 |
| FE-21 | NOT STARTED | DEF-008 (High), 009 |

\*FE-03 is re-checked in Batch 0, because DEF-021 touches its build.

## 6. Batches

Each batch lists its subtasks (traced to FE tasks), defects, changes, regression tests, completion criteria and risks.

### Batch 0: Foundations

| Subtask | Parent | Defect | Change |
|---|---|---|---|
| FE-21.1 | FE-21 | DEF-009 | ESLint flat config (`eslint.config.mjs`, `eslint-config-next`); `lint` script uses the ESLint CLI; lint step in CI; `no-restricted-imports` rules (2.4) |
| FE-03.1 | FE-03 | DEF-021 | `src/lib/api/index.ts` loads `MockApiClient` with a dynamic `import()` only when `API_MODE === 'mock'` (exposed as async `apiReady()`). Demo helpers move into `src/lib/api/mock/dev-tools.ts`, loaded only in mock mode. A new `src/lib/api/connectivity.ts` replaces the mock-network import in hooks. The bundle guard is extended (2.4). |
| FE-05.1 | FE-05 | DEF-015 (frontend part) | Session/token abstraction (2.3); `docs/SESSION_SECURITY.md` |
| FE-04.1 | FE-04 | DEF-022, DEF-023 | Single-flight renewal, bounded retries, session-expired event; a minimal "sign-in expired" screen in the app shell (replaced by the full login UI in Batch 2) |
| FE-21.2 | FE-21 | DEF-008 (start) | `@playwright/test`, `playwright.config.ts` (mobile Chromium, serves the static mock build), smoke spec |

**Regression tests:**
- DEF-009: CI lint step; `npm run lint` exits 0.
- DEF-021: bundle guard on the http-mode build (no mock markers); the lint rule fails on a mock import from `src/app`.
- DEF-022/023: AUD-AUTH-01 to AUD-AUTH-04.
- DEF-015 (frontend part): AUD-AUTH-05 and AUD-AUTH-06.
- Smoke E2E: app loads, sells one item offline, the pill shows "1 waiting".

**Completion criteria:**
1. Lint, typecheck, all existing 67 tests and the new tests pass.
2. The mock build works as before.
3. The http-mode build passes the bundle guard.
4. Both builds are under 5 MB.
5. The Playwright smoke test is green locally.
6. No file under `src/app` or `src/components` imports `@/lib/api/mock`.

**Risks:**
- Fixing first-time lint errors may touch many files; warnings left in place will be listed.
- `apiReady()` makes `api()` asynchronous, so call sites need a mechanical update.
- Playwright needs a Chromium download for developers and CI.

### Batch 1: Sync correctness and mock fidelity

| Subtask | Parent | Defect | Change |
|---|---|---|---|
| FE-04.2 | FE-04 | DEF-003 | Outbox status `sending`. Undo of a `sending` or `acked` sale sends a `sale_void`; only a `pending` sale is deleted. |
| FE-04.3 | FE-04 | DEF-010 | 401 on a mutation is retried, not rejected |
| FE-04.4 | FE-04 | DEF-019 | The `offline` listener is removed on cleanup |
| FE-06.1 | FE-06 | DEF-017 | A rejected `product.create` removes the optimistic product and is shown on the Sync screen |
| FE-17.1 | FE-17 | DEF-012 (frontend part) | Per-item states (waiting, sending, sent, failed); clock-skew warning when the phone differs from `serverTime` by more than 5 minutes |
| FE-10.1 | FE-10 | DEF-004 (mock fidelity) | Mock `resolveConflict` returns 403 for attendants |
| FE-13.1 | FE-13 | DEF-016 | Seed events capped at "now" |

**Regression tests:** these audit tests move into `tests/` and must pass:
- AUD-OFF-05 (DEF-003)
- AUD-ENG-01 (DEF-010)
- AUD-ENG-02 (DEF-017)
- AUD-RBAC-05 (DEF-004)
- AUD-SEED-01 (DEF-016)

New tests: AUD-ENG-03 (spies on add/remove event listener; DEF-019) and AUD-SYNC-02 (clock-skew detection; DEF-012 frontend part). The passing audit tests (AUD-OFF-01…04, 06, AUD-SYNC-01, AUD-RBAC-01…04, AUD-ACC-FE11/14) also move in as permanent regression tests. E2E: sell → undo during a slow sync → stock correct after sync.

**Completion criteria:** all of the above pass; the 67 existing tests stay green; the Sync screen shows the four item states in E2E.

**Risks:** the outbox state change touches the engine, the counts hook and the Sync screen. The Dexie v2 change is value-only, with no index migration.

### Batch 2: Authentication, onboarding, staff, sign-out, shared phones, data isolation

| Subtask | Parent | Defect | Change |
|---|---|---|---|
| FE-05.2 | FE-05 | DEF-001 | `/welcome`, `/signup` (name, phone, password → shop name → currency: NGN/GHS/GBP/USD/EUR), `/login`, with loading, validation, wrong-password, phone-in-use and offline states. **Pending contracts** added (2.1). |
| FE-05.3 | FE-05 | DEF-001 | `/staff`: list staff, invite (name, phone, role → 6-digit code to share), revoke; `/join` with a code. **Pending contracts.** |
| FE-05.4 | FE-05 | DEF-001 | Route guard (signed out → `/welcome`); sign-out on More; mock auto-sign-in removed (demo shortcuts only on `/welcome` in mock mode) |
| FE-04.5 | FE-04 | — (approval condition) | Shared-phone protection and audit record (2.2) |
| FE-10.2 | FE-10 | DEF-005 | Wipe server-owned tables, the report and catalogue caches, the cursor and the sale journal on sign-out, user change, business change and role change; then a full pull. The outbox and `deviceAudit` are kept, under the per-user rules. |

**Regression tests:**
- AUD-RBAC-06 (DEF-005)
- AUD-SHARE-01 to AUD-SHARE-05
- Form validation unit tests
- E2E: sign up → choose currency → add a first product; owner invites an attendant → attendant joins with the code → attendant sees no cost; sign-out with unsent changes (blocked, keep, discard); expired session → same-user re-login sends the outbox.

**Completion criteria:**
1. All of the above pass.
2. No route renders app data while signed out.
3. In http mode, the app never signs anyone in automatically.
4. FE-05's local criterion is shown: a new owner can complete set-up in the E2E flow.
5. The "< 2 minutes" timing stays external.

**Risks:**
- Largest batch. Existing E2E specs need a signed-in fixture (Playwright `storageState`).
- Dexie v2 migration for mutation `userId`.
- The audit-record endpoint is pending.

### Batch 3: Push permission, subscription and alerts centre

| Subtask | Parent | Defect | Change |
|---|---|---|---|
| FE-15.1 | FE-15 | DEF-006 | `/alerts` centre: online from `listAlerts()`, offline from the phone's own alert rules (labelled with which source it's showing); read/unread kept on the phone; a bell with a count in the top bar; loading, empty, error and offline states |
| FE-15.2 | FE-15 | DEF-006 | Notification settings: explain first, ask permission only on a tap; states unsupported (including iOS when not installed), default, denied (how to re-enable), granted, subscribed; subscribe with `NEXT_PUBLIC_VAPID_PUBLIC_KEY` → `subscribePush()` (**pending**); unsubscribe |
| FE-15.3 | FE-15 | — | Service worker `notificationclick` opens `/alerts` |

**Regression tests:** unit tests for the permission state machine and source choice. E2E: alerts centre online and offline; permission granted with `pushManager` stubbed → the subscription is sent to the (mock) API.

**Completion criteria:** all pass. Real push delivery is **external** (IT-17).

**Risks:** browser push behaviour differs between browsers; headless Chromium can't receive real pushes.

### Batch 4: Activity log

| Subtask | Parent | Defect | Change |
|---|---|---|---|
| FE-18.1 | FE-18 | DEF-007 | `/activity`: newest first, load more, filters (product, person, type); who, what, how much, when; value only for `viewCost`; loading, empty, error and offline states |
| FE-18.2 | FE-18 | DEF-007 | `getActivity()` (**pending**). The mock builds entries from events, mutations (now with the user) and conflict resolutions |
| FE-18.3 | FE-18 | — | "On this phone, not sent yet" section from the outbox, plus `deviceAudit` discard records |

**Regression tests:** unit tests (event-to-entry mapping, attendant entries have no value fields, filters). E2E: sell, deliver and edit a product → all three appear with the person's name and time; a discard record appears.

**Completion criteria:** all pass. The local criterion "every change shows user and time" is shown for every event and mutation type.

**Risk:** the activity contract is pending.

### Batch 5: Catalogue, terminology, tokens, dialogs, first-run tips

| Subtask | Parent | Defect | Change |
|---|---|---|---|
| FE-07.1 | FE-07 | DEF-011 | `docs/PROPOSED_CATALOGUE.md` (≥ 30 items, factors flagged for product-owner confirmation); mock templates generated from it |
| FE-07.2 | FE-07 | DEF-011 | Bulk add as one `products.createMany` mutation (**pending**: `POST /products/bulk`) |
| FE-07.3 | FE-07 | DEF-011 | "Start from an empty shop" option in the demo tools |
| FE-02.1 | FE-02 | DEF-013 | Token contrast fixes (`ink-faint`, `warn-600`, ≥ 4.5:1) |
| FE-19.1 | FE-19 | DEF-018 | Terminology fixes ("Deliveries", "oldest stock first", "Cost of what you sold" in the mock CSV) |
| FE-19.2 | FE-19 | DEF-014 | Dismissible first-run tips, once per user (Sell, Count, Delivery, Products) |
| FE-06.2 / FE-13.2 | FE-06 / FE-13 | DEF-020 | A shared `ConfirmSheet` replaces `window.confirm` |

**Regression tests:**
- Template validity: ≥ 30 items; exactly one base unit and one default sale unit each; positive factors (DEF-011).
- A contrast unit test over the token pairs (DEF-013).
- A jargon unit test that scans user-facing strings for a banned-terms list (DEF-018).
- E2E: first-run tip shown once, then dismissed (DEF-014).
- E2E: no native browser dialog is ever opened (Playwright `page.on('dialog')` fails the test) (DEF-020).
- E2E: empty shop → pick 30 → set prices → 30 products in one bulk mutation.

**Completion criteria:** all pass. FE-07 is reported as "criterion met on the proposed catalogue, pending product-owner approval".

**Risk:** catalogue content needs review; the real catalogue seed is BE-08.

### Batch 6: Full E2E suite, attendant audit, performance, CI, final reports

| Subtask | Parent | Defect | Change |
|---|---|---|---|
| FE-21.3 | FE-21 | DEF-008 | Full E2E suite on mobile Chromium (mock build): onboarding, offline sale with reload, two devices (two pages, `?device=A/B`, shared mock server), delivery → FEFO sale → count variance (week-4 gate), spoilage with required reason, 50-item offline count, alerts, activity, catalogue, units editor bag → kg → cup, reports and CSV download |
| FE-10.3 | FE-10 | DEF-005 | Attendant audit: visit every route as an attendant; assert no cost or profit wording, no cost amounts, and no delete or adjust controls |
| FE-20.1 | FE-20 | — | Lighthouse (mobile, simulated slow 3G and CPU slowdown) on the static build; record results; if load is over 3 s, code-split the heavy screens and lazy-load sheets until it passes |
| FE-21.4 | FE-21 | DEF-008 | CI jobs: lint, unit, build and bundle guard (mock and http), E2E, Lighthouse report as an artifact |
| FE-21.5 | FE-21 | — | `docs/DEVICE_TEST_SCRIPT.md` for the two low-end Android check (external; not claimed) |

**Regression tests:** the full suite plus everything from earlier batches.

**Completion criteria:**
1. Everything is green in CI.
2. Lighthouse shows < 3 s **under simulation**. Real-3G and device results stay external.
   *25 Dec 2026: formally replaced by the product owner. On simulated regular 3G (settings unchanged): LCP < 2.5 s and TBT < 200 ms are blocking; TTI is reported as a diagnostic. The original TTI < 3 s was **not met** (bounded by the framework runtime download); see [`lighthouse.md`](remediation-evidence/batch-6/lighthouse.md).*
3. `FRONTEND_COMPLETION_REPORT.md` and the updated `BACKEND_INTEGRATION_READINESS_REPORT.md` are published.

**Risk:** CI run time (mitigated with sharding and caching).

## 7. Defect to regression-test map

| Defect | Regression test (must fail before the fix, pass after) | Batch |
|---|---|---|
| DEF-001 | E2E onboarding; route-guard unit test | 2 |
| DEF-002 | Not a frontend defect; IT-01…IT-20 in the backend report | — |
| DEF-003 | AUD-OFF-05; E2E undo during a slow sync | 1 |
| DEF-004 | AUD-RBAC-05 (mock); backend: IT-10 | 1 |
| DEF-005 | AUD-RBAC-06; E2E attendant audit | 2, 6 |
| DEF-006 | Alerts unit and E2E tests | 3 |
| DEF-007 | Activity unit and E2E tests | 4 |
| DEF-008 | The E2E suite existing and green in CI | 0, 6 |
| DEF-009 | CI lint step | 0 |
| DEF-010 | AUD-ENG-01 | 1 |
| DEF-011 | Template validity test; bulk E2E | 5 |
| DEF-012 | AUD-SYNC-02 (frontend part); backend: IT-20 | 1 |
| DEF-013 | Contrast unit test | 5 |
| DEF-014 | First-run tip E2E | 5 |
| DEF-015 | AUD-AUTH-05/06 (frontend part); production decision documented in `SESSION_SECURITY.md` | 0 |
| DEF-016 | AUD-SEED-01 | 1 |
| DEF-017 | AUD-ENG-02 | 1 |
| DEF-018 | Jargon unit test | 5 |
| DEF-019 | AUD-ENG-03 | 1 |
| DEF-020 | E2E with no native dialogs | 5 |
| DEF-021 | Bundle guard (http build) and lint rule | 0 |
| DEF-022 | AUD-AUTH-02, AUD-AUTH-04 | 0 |
| DEF-023 | AUD-AUTH-01, AUD-AUTH-02, AUD-AUTH-03 | 0 |

## 8. Expected outcome

| Result | Tasks |
|---|---|
| VERIFIED (LOCAL) | FE-03 to FE-21 (19 tasks), once each batch's criteria pass |
| Still BLOCKED / IN PROGRESS on design | FE-01 (wireframes and approval); FE-02 hi-fi screens (the token fixes are done by engineering) |
| Never claimed from local runs | Real backend integration (IT-01…IT-20); push delivery on Android; installation and use on 2 low-end Androids; real-network 3G timing; timed user tests (setup < 2 min, 30 products < 20 min, sale < 5 s, delivery < 30 s, units editor without help); product-owner approval of the catalogue |

## 9. Batch results

| Batch | Status | Date | Report |
|---|---|---|---|
| 0: Foundations | **Complete.** All 6 completion criteria passed. On `main` (`091a707`) | 6 Dec 2026 | [Frontend completion report → Batch 0](FRONTEND_COMPLETION_REPORT.md#batch-0-foundations-complete-6-dec-2026) |
| 1: Sync correctness and mock fidelity | **Complete.** All completion criteria passed (details in the report). On `main` (`c524bb8`) | 6 Dec 2026 | [Frontend completion report → Batch 1](FRONTEND_COMPLETION_REPORT.md#batch-1-sync-correctness-and-mock-fidelity-complete-6-dec-2026) |
| DEF-024 change (separate, approved after Batch 1) | **Complete.** DEF-024 and DEF-025 fixed; DEF-026 recorded. On `main` (`34d874a`) | 6 Dec 2026 | [Frontend completion report → DEF-024 change](FRONTEND_COMPLETION_REPORT.md#def-024-change-offline-navigation-and-service-worker-caching-complete-6-dec-2026) |
| 2: Authentication, onboarding, staff, shared phones, data isolation | **Complete.** All completion criteria passed. On `main` (`20c81be`) | 6 Dec 2026 | [Frontend completion report → Batch 2](FRONTEND_COMPLETION_REPORT.md#batch-2-authentication-onboarding-staff-shared-phones-data-isolation-complete-6-dec-2026) |
| 3: Push permission, subscription and alerts centre | **Complete.** All completion criteria passed; real push delivery is external (IT-17). On `main` (`b399861`) | 7 Dec 2026 | [Frontend completion report → Batch 3](FRONTEND_COMPLETION_REPORT.md#batch-3-push-permission-subscription-and-alerts-centre-complete-7-dec-2026) |
| 3 review follow-up | **Complete.** Regression tests added (before-fix runs fail). The intermittent E2E failure was reproduced (6 of 12 full runs, retries off) and traced to one cause, **DEF-027** (open, fix proposed) | 7 Dec 2026 | [Frontend completion report → Batch 3 review follow-up](FRONTEND_COMPLETION_REPORT.md#batch-3-review-follow-up-7-dec-2026) |
| Merge with `origin/main` (Chris's real-backend connection and desktop layout) | **Complete.** Integrated per the owner's decisions; DEF-028 found (not fixed) | 7 Dec 2026 | [Frontend completion report → Merge](FRONTEND_COMPLETION_REPORT.md#merge-with-originmain-7-dec-2026) |
| DEF-027 fix (separate, approved; rated High) | **Complete.** 12/12 consecutive clean full runs, retries off; FE-03 and FE-09 VERIFIED (LOCAL) again | 7 Dec 2026 | [Frontend completion report → DEF-027 fix](FRONTEND_COMPLETION_REPORT.md#def-027-fix-service-worker-control-recovery-complete-7-dec-2026) |
| DEF-028 and role changes: decisions approved | **Approach and acceptance criteria documented (§10); not built.** Contract defined (`@pending`), 10 acceptance tests written as expected failures | 7 Dec 2026 | [§10](#10-def-028-and-role-changes-approach-and-acceptance-criteria-for-review-before-batch-4) |
| DEF-028 implementation | **In progress, not complete.** Frontend 19/19 acceptance tests pass; backend B1–B4 merged on `main` (PR #5, `404a45b`); real-backend acceptance (A17) **passed in a local controlled environment**. 12 clean browser runs outstanding | 11–12 Dec 2026 | [§10.5](#105-current-status-12-dec-2026) |
| 4: Activity log | **Complete; merged.** PRs #3 (`9f4a0cb`), #4 (`81e7374`), #5 (`232f0ff`). `GET /activity` and `POST /audit/device-records` remain pending on the real backend | 13–14 Dec 2026 | [Frontend completion report → Batches 4–6](FRONTEND_COMPLETION_REPORT.md#batches-46-1314-dec-2026) |
| 5: Catalogue, terminology, tokens, dialogs, first-run tips | **Complete; merged.** PR #6 (`6fad9e2`). Catalogue awaits product-owner approval; `POST /products/bulk` pending on the real backend | 14 Dec 2026 | [Frontend completion report → Batches 4–6](FRONTEND_COMPLETION_REPORT.md#batches-46-1314-dec-2026) |
| 6: Full E2E suite, attendant audit, performance, CI, final reports | **Complete; merged.** PR #7, merge commit `76c46bf` (normal merge commit). 12 consecutive clean full runs; Lighthouse criterion 2 formally replaced (below) and met | 25 Dec 2026 | [Frontend completion report → Batch 6 completion](FRONTEND_COMPLETION_REPORT.md#batch-6-completion-merged-25-dec-2026) |

**Batch 0 deviations from this plan (for review):**
1. `api()` stays synchronous, and `initApi()` runs once at start-up, instead of an asynchronous `apiReady()` with call-site changes. Same isolation, with no screen or sync-engine changes.
2. Local E2E ran on the installed Microsoft Edge 158 (`PW_CHANNEL=msedge`), because Playwright's Chromium download is blocked on this machine. CI is set up for bundled Chromium but hasn't run yet.
3. `npm run build` is now the **production** (http) build, and the demo build moved to `npm run build:demo` → `out-demo/`.

**Batch 1 deviations and new findings (for review):**
1. **New defect DEF-024 (High)** found while writing the E2E tests. It's outside Batch 1's approved scope, so it's **not fixed**. It's recorded with an expected-failure regression test, and FE-03 and FE-09 were moved back to IMPLEMENTED. Recommendation: fix it as a small, separate change (precache RSC payloads) before or at the start of Batch 2.
2. **Extra engine changes beyond the plan, each needed to make the Batch 1 tests reliable or to fix a regression found during the batch:**
   - `syncNow()` now queues one follow-up cycle when a sync is already running, so "Sync now" always includes the latest change (AUD-DUP-06).
   - `cancelScheduledSync()` was added.
   - Sending stops as soon as the sign-in expires mid-cycle.
   - A "sending" entry left by a page that closed mid-send is resent at once while this page holds the device sync lock. This replaced a 2-minute wait that the first Batch 1 version introduced and the E2E caught (AUD-DUP-04b).
3. A demo-only "server clock offset" and a "slow network" switch were added to the mock dev tools, so the clock warning and undo-during-sync can be shown and tested in the browser. Both are absent from production builds (bundle inspection).

**Batch 2 deviations and findings (for review):**
1. **The mock decides roles from its own registry,** with one mock server per business. That's beyond the plan's "mock enforces conflict resolution" scope, and was needed to meet "enforce role restrictions at the mock-service layer": a phone can't claim a role it doesn't have.
2. **The ownership check also runs before every pull,** not only at sign-in, so isolation holds however the session changes (renewal with a new role, demo switch, direct calls).
3. **Found and fixed:** the sync pill counted held changes as your own; the DEF-024 top-up ran only once per worker lifetime; an interrupted sign-out could leave a session behind.
4. **A demo-only "refuse writes" mock switch** replaces the role-switch stand-in in the E2E "failed" test. It's absent from production builds.

**Batch 3 deviations and findings (for review):**
1. **More notification states than planned.** The plan listed unsupported, default, denied, granted and subscribed. The build uses unsupported, install-needed (iOS not installed), not set up (no VAPID key), blocked, off and on, plus a note when the prompt is dismissed.
2. **The service worker checks identity before showing details** (beyond FE-15.3's "click opens /alerts"). A push for another person or shop, or any push while signed out, shows only a generic notice, and repeats replace each other by alert id. This needs payload fields the backend hasn't confirmed (readiness §4.2 P4).
3. **One shared alert rule set (`computeAlerts`)** for the mock server and the phone. It touches FE-14, which was outside Batch 3's scope, and was needed so that offline alerts match the shop's.
4. **Push is released on sign-out and when switching person**, with failed server removals retried later only as the same person. This extends the Batch 2 shared-phone rules to notifications.
5. **Demo builds carry a demo VAPID public key** (not connected to any push server) so the screens can be tried. Production has no key and shows "not set up for this shop yet"; the bundle inspection checks that the demo key is absent.
6. **Found and fixed outside FE-15:** the sync pill said "Sending N" when nothing was being sent (FE-17, code from before Batch 3). Its wording rules moved into `src/lib/sync/pill.ts`; regression test AUD-PILL-01 fails on `20c81be` and passes now.
7. **Residual risk:** about one E2E test per full run failed intermittently during development, a different one each time, never reproduced in isolation. Root cause unknown; carried to Batch 6 (FE-21). Not masked locally (`retries: 0`); CI's `retries: 1` could mask it.

## 10. DEF-028 and role changes: approach and acceptance criteria (for review before Batch 4)

Status (12 Dec 2026): **implemented, not complete.** Frontend built against the demo backend; backend B2–B4 in an open PR. See **§10.5** for exactly what is and is not verified. (Originally: documented, not built; the contract in `contract.ts` (`@pending`), the service-layer interface in `src/lib/counts/review.ts` (stub), acceptance tests as expected failures.)

### 10.1 Owner's decisions (7 Dec 2026)

**DEF-028: High.**
- Owners and managers can view and confirm stock counts created by other users in the same shop.
- Attendants can create and view their own counts, but cannot view or confirm another person's count.
- Both the count creator's identity and the confirmer's identity are kept.
- Permissions are enforced in the service layer, not only in the UI.
- Unsynced changes are never submitted under another user's identity.
- Pending-sync and confirmation states are explicit.

**Role changes.**
- The backend team (Chris) is asked to include the updated role and permissions in the session-renewal response.
- The frontend applies them immediately after renewal and removes access to newly restricted functions.
- The backend remains the final authority.

**API decisions (7 Dec 2026, after the backend readiness audit).** Backend plan: [DEF028_BACKEND_IMPLEMENTATION_PLAN.md](DEF028_BACKEND_IMPLEMENTATION_PLAN.md).
- **Permissions:** new `count.request_review` (owner, manager, attendant) to send a count for review. **`count.submit` is unchanged** (owner, manager) and needed to confirm, return and post counts. This is an explicit D-012 amendment.
- **Paths:** `POST /stock/counts`, `GET /stock/counts`, `GET /stock/counts/:id`, `POST /stock/counts/:id/confirm`, `POST /stock/counts/:id/return`.
- **Quantities** in these routes are **decimal strings** (backend D-055); the phone converts them for calculations and display.
- **Counter identity:** the server derives the counter from the token; a different `countedByUserId` → **403 `user_mismatch`**.
- **Variance read:** the existing `GET /stock/counts/:sessionId/variance` is restricted: attendants only their own counts.
- **Own-count visibility:** enforced by the server's application layer on top of business-level RLS.
- **Tables:** new `count_review` / `count_review_line` (migration `0009_count_review`).
- **Login:** login, registration and invitation responses are unchanged; only `POST /auth/refresh` gains user and permissions.
- **Resolved later the same day:**
  - the OpenAPI spec and client are regenerated in backend batches B1 and B4;
  - confirmation event ids are deterministic and unique in the database;
  - old counts can be confirmed, with the counting date, the changes since, a stale warning and an explicit confirmation, and counting and confirmation times kept separately;
  - a pending review is visible only to its counter and to owners and managers of the same shop.
- **Stale-count policy:** more than 24 hours since counting OR relevant stock movement since counting. The two reasons are separate (`age_threshold_exceeded`, `stock_movement_detected`); the 24 hours is one central backend setting returned to the phone; explicit owner/manager acknowledgement is required; times are kept separately.
- **Real-backend testing:** the frontend's normal integration target and tests stay on the demo backend; an opt-in staging suite tests the real endpoints in two marked test shops ([DEF028_STAGING_TEST_SUITE.md](DEF028_STAGING_TEST_SUITE.md)).
- **Separate compatibility task** for backend `main` vs `staging` (not part of DEF-028; the frontend's integration target is not switched): [COMPATIBILITY_BACKEND_MAIN_VS_STAGING.md](COMPATIBILITY_BACKEND_MAIN_VS_STAGING.md).

### 10.2 Approach

**Counts become server objects once sent for review.** Today a count lives only on the phone of the person who made it, and confirming it writes count events directly. New flow:

| Who | Step | Where | State shown |
|---|---|---|---|
| Anyone | Count on the phone | Local `counts` table (unchanged) | **Draft** |
| Attendant (or anyone who wants a second check) | "Send for review" queues `count.submit_for_review` in the outbox **under the counter**; stock is not changed | Outbox → `POST /stock/counts` | **Waiting to send** (shown to the counter only); **Held** (shown to an owner or manager of the same shop only) while it hasn't been sent |
| Server | Stores the review for the counter's shop | `GET /stock/counts` | **Awaiting confirmation** |
| Owner / manager of that shop | Confirm: the server writes one count event per line, author = confirmer, `countedByUserId` = counter, `occurredAt` = when each line was counted (sales after that still apply) | `POST /stock/counts/:id/confirm` | **Confirmed by X at T** |
| Owner / manager | Or return it with a reason; stock is not changed | `POST /stock/counts/:id/return` | **Returned by X: reason** |
| Owner / manager | Their own count can still be confirmed directly (today's path) | Count events | Confirmed by themselves |

**Enforcement, three layers:**
1. **Screens** hide what the role can't do (sending for review needs `count.request_review`; confirming and returning need `count.submit`).
2. **Service layer** (`src/lib/counts/review.ts`, plus a check added to `submitCount`) refuses with `CountPermissionError` before any network call:
   - attendants confirming anything;
   - anyone but the counter sending a count for review;
   - anyone confirming or returning a count that isn't on the server yet;
   - attendants viewing anyone else's count, held or not;
   - anyone viewing another shop's count.
3. **Server (and the mock, as the server's stand-in):**
   - 403 when the counter isn't the token's user (`user_mismatch`) or the shop isn't the token's shop (`wrong_business`);
   - 403 when an attendant confirms or returns;
   - 404 for another shop's count, and for an attendant asking for someone else's;
   - confirm is idempotent; a returned count can't be confirmed (409).

**Shared phones: unsent (held) counts.** Sending for review goes through the outbox, so only the signed-in person's own entries are ever sent; anyone else's stay **held** on the phone. Who sees a held count (owner's correction, 7 Dec 2026):

| Person signed in on the phone | Sees the held count? | Can send it? | Can confirm it? |
|---|---|---|---|
| **The attendant who counted** | Yes, as their own **Waiting to send** | **Yes**, under their own identity (it is sent when they are online) | No (attendants confirm nothing) |
| **Another attendant** of the same shop | **No**: it is not listed at all | No | No |
| **An owner or manager** of the same shop | Yes, as **Held: not yet sent by Amaka** | **No** | **No**, not until the attendant has sent it and it is on the server |
| **Anyone from another shop** | **No** | No | No |

Authorship is never transferred: the queued entry keeps the counter's `userId` whoever is signed in, and nothing unsent is ever submitted under another person's identity.

**Role changes:** when the renewal response carries `user.role` and `permissions`, `HttpApiClient.refreshOnce` stores them in the profile at once. The existing ownership check (`ensureDataBelongsTo`) then sees a role change, wipes the cached shop data, and re-pulls with the new role's filtering (cost removed for roles without `cost.view`). Screens re-render from `useCan`, so newly restricted functions disappear immediately.

### 10.3 Acceptance criteria (each is a test that exists now as an expected failure)

| # | Criterion | Test |
|---|---|---|
| A1 | An attendant (who has `count.request_review`) sends their count for review; it shows **Waiting to send** offline, then **Awaiting confirmation**; stock is unchanged | AUD-COUNT-01 |
| A2 | An attendant cannot view or confirm anyone else's count, on the server or held on the phone: service layer (`CountPermissionError`) and server (404 / 403) | AUD-COUNT-02, 06b |
| A3 | An attendant cannot confirm their own count either, and `submitCount` refuses them in the service layer | AUD-COUNT-03 |
| A4 | A manager, and an owner, see the attendant's count (counter's name shown) and confirm it: stock is set; the count event's author is the confirmer and `countedByUserId` the counter; the review shows both | AUD-COUNT-04 (manager, owner) |
| A5 | Confirming twice writes stock once; a returned count can't be confirmed (409) and leaves stock alone; the counter sees **Returned** with the reason | AUD-COUNT-05 |
| A6.1 | The attendant who counted sees their own held count (as **Waiting to send**) when they sign in again, and it is sent under their own identity | AUD-COUNT-06a |
| A6.2 | A different attendant of the same shop, signed in on that phone, cannot see the held count, nor send or confirm it | AUD-COUNT-06b |
| A6.3 | An owner and a manager of the same shop, signed in on that phone, see that the count is **Held** (and by whom), but cannot send or confirm it until the attendant has submitted it; it stays off the server meanwhile | AUD-COUNT-06c (manager, owner) |
| A6.4 | Someone from another shop, signed in on that phone, cannot see or act on the held count, and nothing reaches either shop's server | AUD-COUNT-06d |
| A6.5 | Authorship is never transferred: through all of the above, the queued entry keeps the counter's identity, and the review and the count events on the server show the attendant as the counter | AUD-COUNT-06e |
| A7 | The counter is always the signed-in person: the server derives it from the token and refuses a request naming someone else with 403 `user_mismatch` | AUD-COUNT-07 |
| A8 | Another shop's owner can neither see nor confirm this shop's counts | AUD-COUNT-08 |
| A9 | A renewal reporting a lower role and fewer permissions updates the phone at once (role, permissions, `can()`) | AUD-ROLE-05 |
| A10 | Browser: attendant counts and sends for review → manager sees it and confirms → stock and both names shown; attendant sees no Confirm button and nobody else's counts. On a shared phone: the held count appears for the counter and as **Held** for a manager (no Send or Confirm), and not at all for another attendant | E2E, written during implementation |
| A12 | Count-review quantities travel as **decimal strings** (D-055): the phone sends exact strings (at most 6 places) and converts received strings for calculations and display, with no rounding drift (e.g. `"0.125"`, `"12.5"`, `"1000000"` round-trip unchanged) | AUD-COUNT-09 (new, expected failure) |
| A13 | The phone's permission check has the new `count.request_review` (all roles) alongside the unchanged `count.submit` (owner, manager), and the demo backend's attendant permissions match the real backend (`sale.record`, `stock.spoilage`, `count.enter`, `count.request_review`) | AUD-ROLE-06 (new, expected failure) |
| A14 | **Stale counts** (owner's policy, 7 Dec 2026): a count is stale when **more than 24 hours** have passed since counting **or** relevant stock movement happened since counting; the reasons are shown separately (`age_threshold_exceeded`, `stock_movement_detected`). The 24 hours comes from the **server's single central setting** (`staleThresholdHours` in the response); the phone never defines its own value or computes staleness. The review shows the counting date and the changes since per product. Confirming a stale count needs an explicit second step by an owner/manager, and the server refuses it without the acknowledgement (409 `stale_count_unacknowledged`). Counting and confirmation times are kept and shown separately | AUD-COUNT-10 (movement), AUD-COUNT-10b (age) |
| A15 | **Confirmation never posts twice:** confirmation events have deterministic ids (from the review id and product id) and the database refuses a second set; repeating or racing a confirmation changes nothing | AUD-COUNT-05 (repeat); backend B3/B4 tests (database level) |
| A16 | **Pending review visibility:** only the counter and the owners and managers of the same shop can see a pending review; another attendant and other shops cannot (on the phone and from the server) | AUD-COUNT-02, 06b, 06d, 08 |
| A17 | The **opt-in staging suite** (`tests/staging/def028.staging.test.ts`) passes against backend `staging` with B1–B4 merged: **7 passed, 0 skipped**, run only in the two marked test shops, with authorization failures as well as successful flows. Evidence as in [DEF028_STAGING_TEST_SUITE.md](DEF028_STAGING_TEST_SUITE.md) | Staging suite run (evidence file) |
| A11 | The usual gates: lint, typecheck, unit, both builds, **12 consecutive clean full browser runs, retries off** | Evidence |

**When DEF-028 is complete (exact definition, owner's correction of 7 Dec 2026).** Every one of these holds:

1. **19 DEF-028 unit/integration tests pass as normal tests.** Each `it.fails` becomes `it` with its body **unchanged**:
   - **17 count tests** (`tests/audit/count-review.test.ts`): AUD-COUNT-01, 02, 03, 04 (manager), 04 (owner), 05, 06a, 06b, 06c (manager), 06c (owner), 06d, 06e, 07, 08, 09, 10, 10b.
   - **2 role tests:** AUD-ROLE-05 (`tests/auth.test.ts`) and AUD-ROLE-06 (`tests/audit/count-review.test.ts`).
2. **A10:** the browser test is written and passes.
3. **12 consecutive clean runs** of the complete browser suite, with retries off.
4. **A17:** the opt-in staging suite passes against backend `staging`, with evidence.
5. **Security requirements unchanged:**
   - cross-user (A2, A6.1–A6.5, A16);
   - cross-role (A3, A4, A13);
   - cross-business (A8, A6.4);
   - no duplicate posting (A5, A15).
6. Lint, typecheck, unit tests and both builds pass (A11).

**DEF-011 is not part of DEF-028.** It's the catalogue-size test (AUD-ACC-FE07, `tests/audit/engine-acceptance.test.ts`), an unrelated expected failure, tracked and verified separately (Batch 5). The full unit run therefore shows **20** expected failures today: the 19 DEF-028 tests plus DEF-011. When DEF-028 is done, only DEF-011 remains.

FE-13 stays IMPLEMENTED until all of the above hold.

### 10.4 Backend work and remaining points

The backend work is planned in five batches (B1 refresh, B2 permissions and D-012 amendment, B3 migration, B4 endpoints, B5 OpenAPI, client and docs) in [DEF028_BACKEND_IMPLEMENTATION_PLAN.md](DEF028_BACKEND_IMPLEMENTATION_PLAN.md). Starting point: backend `origin/staging` at `885353b` (re-checked 7 Dec 2026). That document also lists the remaining inconsistencies between the repositories and the four remaining decisions.

### 10.5 Current status (12 Dec 2026)

DEF-028 is **not complete and not production-ready**: one completion item (12 consecutive clean browser runs) is outstanding. Real-backend acceptance (A17) **passed in a local, controlled environment**; nothing has been verified on staging or production.

**Frontend** (working tree, not committed)
- Implemented against the demo backend (11 Dec 2026): service layer (`src/lib/counts/review.ts`), demo backend endpoints, count screen (send for review; review list and panel with confirm, return and stale acknowledgement), `count.request_review`, renewal applies role and permissions.
- **19/19 DEF-028 acceptance tests pass** as normal tests. One deviation from "bodies unchanged" (item 1 below), approved by the owner: **AUD-COUNT-10b**'s set-up now picks a product with no stock movement since the counting time; its assertions are unchanged.
- Full unit suite: **245 passed, 0 failed, 1 expected failure (DEF-011, unrelated, Batch 5), 9 skipped** (the 8 opt-in real-backend tests, skipped unless configured, and one other). Lint and typecheck pass.
- A10 browser test written (`e2e/count-review.demo.spec.ts`, 2 tests) and passing on the demo build. It signs in with the demo build's buttons, so it does not run against a real backend.
- **12 consecutive clean full browser runs: not achieved (outstanding).** The criterion (complete suite, retries off) does not specify a worker count. Evidence: [`browser-stability.txt`](remediation-evidence/def-028/browser-stability.txt).
  - **1 worker:** 5 consecutive complete runs, all clean (44/44 each). Five, not twelve.
  - **4 workers (kept separate):** 2 of 10 valid complete runs clean; intermittent failures in the push-permission, `sw-control`, staff-deactivation and offline-refresh tests, none in DEF-028's tests and none reproduced in isolation except `sw-control` under load. No product defect found.
  - **Date-dependent test data:** the "1 to check" failure in `smoke.demo` and `offline-navigation` depends on the seeded stock of the first favourite, which cannot oversell on 12 Dec, so runs that day do not show it is gone.

**Real-backend acceptance (A17), 12 Dec 2026: passed, local controlled environment.** Evidence: [`remediation-evidence/def-028/staging-suite.txt`](remediation-evidence/def-028/staging-suite.txt).
- Backend `main` at `404a45b` (PR #5 merge), isolated PostgreSQL 17 (no shared, staging or production database), migrations 0001–`0009_count_review` applied by the backend migrator, non-superuser runtime role, two provisioned `DEF028 TEST` shops.
- `tests/staging/def028.staging.test.ts`: **7 passed, 0 skipped**. Its session switching was fixed first: it restored a spent refresh token, which the backend correctly refused as token reuse (test-harness defect; product and assertions unchanged).
- `tests/staging/def028-outbox.staging.test.ts` (new): **1 passed**. A count queued offline stays held while a manager and another attendant sign in and sync, is sent only when its counter signs in again, under the counter's identity, and the manager then confirms it (counter kept, manager recorded).
- Database checks: counter and confirmer kept, counting time kept, at most one count event per review line, nothing in the other shop. No 5xx; every 4xx was an asserted case.
- Regression: backend unit 467/467 and integration 727/727 at `404a45b` (one intermittent failure in a pre-existing sync test on the first run, 727/727 on re-run); production build pointed at the local backend: production browser test passed.

**Backend** (`descmd1/Neo-lab-backend`)
- **B1** merged on `main` (PRs #3, #4). **B2–B4** merged on `main` through **PR #5** (merge commit `404a45b`, 11 Dec 2026; CI `verify` passed).
  - Includes `count.request_review` (D-012 amended as D-067), migration `0009_count_review`, the five `/stock/counts` endpoints, variance restricted to owners and managers (403 for attendants), and audit records for refused attendant confirm and return attempts.
- **Changes from the original backend plan** (owner's decisions, 11 Dec 2026):
  - built on and merged into **`main`**, not `staging`;
  - `0009_count_review` is valid for `main`'s migration history: no persistent database had applied `staging`'s `0009`/`0010` (checked 11 Dec 2026). **Staging reconciliation is deferred**; before `staging` is merged, its `0009`/`0010` must be ordered or renumbered;
  - variance is owner/manager only, instead of "attendants their own" (the frontend does not call it);
  - added in review: long labels are shortened to 200 characters, a racing retry returns the stored review, client event ids of UUID version 5 are reserved for the server. **Known limitation:** at most 1,000 lines per count.
- Not deployed anywhere yet. B5 (staging test shops, R12) not done.

**Completion definition (§10.3), item by item**

| # | Item | Status |
|---|---|---|
| 1 | 19 DEF-028 tests pass as normal tests | **Done** (AUD-COUNT-10b set-up changed with owner approval, assertions unchanged) |
| 2 | A10 browser test | **Done** (demo build) |
| 3 | 12 consecutive clean browser-suite runs | **Outstanding** (5 consecutive clean with 1 worker; 4 workers unstable) |
| 4 | Real-backend suite passes (A17) | **Done in a local controlled environment** (7 passed, 0 skipped; plus the outbox test). Not run on staging or production |
| 5 | Security requirements unchanged | **Verified against the real backend** in that environment: cross-user, cross-role, cross-business, no duplicate posting, shared-phone attribution |
| 6 | Lint, typecheck, unit, both builds | **Done** (frontend) |

**Next steps**
1. Complete the browser stability requirement (12 consecutive clean runs).
2. Commit the frontend DEF-028 work (not yet committed).
3. When a backend is deployed: run the same opt-in suites against it (B5 test shops, R12).
