# Post-build acceptance report: Afro Food Inventory PWA (P0 frontend, FE-01 to FE-21)

| | |
|---|---|
| Audit date | 6 Dec 2026 |
| Code audited | `main` at `6f0b901`, with no uncommitted source changes. No source code was changed during the audit. |
| Source of truth | *PRD: Inventory Management Tool for Small Afro Food Businesses* (30 Nov 2026) and *Afro Food Inventory — MVP Task Plan*, using each task's "Done when" as its acceptance criterion |
| Not used as evidence | The task statuses in `docs/FRONTEND_PLAN.md` and earlier implementation reports. Each task was re-checked independently. |
| Related documents | [Defect register](DEFECT_REGISTER.md) · [Traceability matrix](REQUIREMENTS_TRACEABILITY_MATRIX.md) · [Release readiness](RELEASE_READINESS_REPORT.md) · [Evidence](audit-evidence/) |

## 1. How the audit was done

| Activity | Tool | Evidence |
|---|---|---|
| Type check | `npm run typecheck` (`tsc --noEmit`) | [`typecheck.txt`](audit-evidence/typecheck.txt) |
| Lint | `npm run lint` | [`lint.txt`](audit-evidence/lint.txt) |
| Unit and integration tests in the repo | `npm test` (Vitest, fake IndexedDB, mock backend) | [`test.txt`](audit-evidence/test.txt) |
| Production build and bundle budget | `npm run build`, `npm run check:bundle` | [`build.txt`](audit-evidence/build.txt), [`bundle.txt`](audit-evidence/bundle.txt) |
| Failure-scenario tests written for this audit, kept **outside** the repo's test suite | Vitest with a separate config | [`failure-scenarios.audit.ts`](audit-evidence/failure-scenarios.audit.ts), [`seed-future.audit.ts`](audit-evidence/seed-future.audit.ts), results in [`audit-tests.txt`](audit-evidence/audit-tests.txt) |
| Role-gating review | Code search for `useCan(…)` / `can(…)` on every screen, plus API-level tests | Section 4.10 |
| Copy and jargon scan | Code search of user-facing strings | DEF-018 |
| Colour contrast | WCAG 2.x contrast formula on the tokens | DEF-013 |

### Environment limits

These limits apply to every verdict below.

1. **No real backend.** The Nest.js API (BE-01…BE-23) wasn't available. Every run used the in-browser **mock** backend in `src/lib/api/mock/`. Under the audit rules, mock results show that the frontend logic works; they **do not** show production readiness.
2. **No browser automation and no Lighthouse.** Playwright isn't installed and no browser tool was available. Screens were checked by reading the code, not by rendering them. No screenshots were taken, and none are claimed.
3. **No Android devices.** No physical-device or emulator testing was done. Installability, the 2 GB RAM target, 3G load time and push delivery are **not verified**.
4. **No user testing.** Criteria that depend on people, such as "without help", "< 2 min", "< 20 min", "< 30 s" and "3 taps / < 5 s on a 2 GB Android", couldn't be measured.
5. **No design deliverables in the repo.** Wireframes and hi-fi screens (FE-01/FE-02) weren't available to the auditor.

### Status definitions

| Status | Meaning |
|---|---|
| **VERIFIED** | The acceptance criterion was demonstrated with evidence, in the conditions the criterion names. Only VERIFIED counts as complete. |
| **IMPLEMENTED** | The code exists and the logic was tested, but the criterion could not be demonstrated in its stated conditions (real backend, device, timed user test). |
| **IN PROGRESS** | Partly built. |
| **BLOCKED** | Can't be assessed or finished, because something outside the frontend code is missing. |
| **NOT STARTED** | No meaningful implementation. |
| **DEFERRED** | Moved out of scope by decision. No P0 task is in this state. |

## 2. Automated gate results

| Gate | Expected | Actual | Result |
|---|---|---|---|
| TypeScript | 0 errors | 0 errors (exit 0) | **PASS** |
| Lint | Runs with 0 errors | Not configured. `next lint` stops at a setup prompt and exits 1. | **FAIL** (DEF-009) |
| Unit and integration tests (repo) | All pass | 9 files, **67 / 67 pass** | **PASS**, against the mock backend only |
| Production build | Builds and exports | Exit 0, 17 static pages | **PASS** |
| Bundle budget (< 5 MB) | Under 5 MB | `out/` = **1.29 MB**; precache 1.23 MB (0.39 MB gzipped) | **PASS** |
| Audit failure-scenario tests | All pass | **11 pass, 8 fail** | **FAIL** (DEF-003, -004, -005, -010, -011, -016, -017) |
| Playwright E2E | Green on CI | Not present | **FAIL** (DEF-008) |
| Lighthouse, throttled 3G (< 3 s) | Under 3 s | Not run (tooling unavailable) | **NOT VERIFIED** |
| Real-device testing (2 low-end Androids) | Done | Not done | **NOT VERIFIED** |

Build note: on Windows, run the build from the drive path with the correct case (`C:\…`). Building from a lowercase `c:\…` working directory loads React twice and fails on `/500`. This is an environment quirk, not a code defect.

## 3. Results by task

| ID | Task | Acceptance criterion ("Done when") | Status | Criterion met? | Main defects |
|---|---|---|---|---|---|
| FE-01 | Wireframes | Flows approved by Chris by mid-W1 | **BLOCKED** | Not verifiable: no design files or approval record available | — |
| FE-02 | UI kit tokens + hi-fi screens | Sale + stock-in screens ready end W1; rest by W2 | **IN PROGRESS** | No. Tokens are labelled "PLACEHOLDER until Waarith's UI kit lands" | DEF-013 |
| FE-03 | PWA scaffold, CI, budget | Installs on Android 9; CI fails if bundle > 5 MB | **IMPLEMENTED** | Partly: budget gate verified; Android install not tested | DEF-009 |
| FE-04 | Offline data layer and sync engine | Events created offline reach server once online, no duplicates | **IMPLEMENTED** | Against the mock only | DEF-002, -003, -010, -012, -019 |
| FE-05 | Auth and onboarding | New owner set up in < 2 min | **NOT STARTED** | No | DEF-001 |
| FE-06 | Product list, add/edit, photo | Works offline from local DB | **IMPLEMENTED** | Logic yes (tests); UI not rendered; endpoints only proposed | DEF-002, -017, -020 |
| FE-07 | Catalogue picker | 30 products added in < 20 min | **IMPLEMENTED** | **No**: 18 catalogue items; not timed | DEF-011 |
| FE-08 | Units editor | Owner sets bag → kg → cup without help | **IMPLEMENTED** | Conversion logic yes; "without help" needs a usability test | — |
| FE-09 | Quick Sale | Sale in 3 taps / < 5 s on a 2 GB Android | **IMPLEMENTED** | 2 taps by code inspection; not timed on a device | DEF-003 |
| FE-10 | Role-aware UI | Attendant view shows no cost anywhere | **IN PROGRESS** | UI gating looks complete by code review, but cost data stays on shared phones and the API lets attendants resolve conflicts | DEF-004, -005 |
| FE-11 | Stock-in (delivery) | Delivery logged in < 30 s | **IMPLEMENTED** | Logic yes; not timed | — |
| FE-12 | Spoilage / adjustment | Reason required; value shown to owner | **IMPLEMENTED** | Yes in logic tests and code review; not rendered or run against a real API | — |
| FE-13 | Stock count | Count of 50 items works fully offline | **IMPLEMENTED** | Yes at the data layer (AUD-OFF-06); UI flow not rendered | DEF-012, -016, -020 |
| FE-14 | Near-expiry and low-stock lists | Lists match server alerts | **IMPLEMENTED** | Yes, against **mock** alerts (AUD-ACC-FE14) | DEF-002 |
| FE-15 | Push + alerts centre | Push arrives on Android Chrome | **NOT STARTED** | No (only the service worker `push` handler exists) | DEF-006 |
| FE-16 | Reports + CSV | Owner sees sales, margin, top sellers, waste, reorder list | **IMPLEMENTED** | Figures match a hand-calculated shop (mock); UI not rendered | DEF-002, -018 |
| FE-17 | Sync status + conflict review | Pending count visible; flagged conflicts resolvable | **IMPLEMENTED** | Code review and mock tests | DEF-004 |
| FE-18 | Activity log | Every change shows user and time | **NOT STARTED** | No | DEF-007 |
| FE-19 | Empty states, copy, first-run tips | No accounting jargon anywhere | **IN PROGRESS** | No: some jargon left; no first-run tips | DEF-014, -018 |
| FE-20 | Performance pass | Lighthouse on throttled 3G: load < 3 s | **IN PROGRESS** | Not measured (tooling unavailable) | — |
| FE-21 | Playwright E2E + device testing | Green on CI + tested on 2 low-end Androids | **NOT STARTED** | No | DEF-008, -009 |

### Status counts (21 P0 tasks)

| Status | Count | Tasks |
|---|---|---|
| VERIFIED | **0** | — |
| IMPLEMENTED | **12** | FE-03, 04, 06, 07, 08, 09, 11, 12, 13, 14, 16, 17 |
| IN PROGRESS | **4** | FE-02, 10, 19, 20 |
| BLOCKED | **1** | FE-01 |
| NOT STARTED | **4** | FE-05, 15, 18, 21 |
| DEFERRED | 0 | — |

**Why nothing is VERIFIED:** every P0 acceptance criterion depends on at least one of a real server, a real Android device, a timed user test, an external design approval, or tooling that wasn't available. The logic behind 12 tasks is well tested against the mock backend, but that isn't the condition the criteria set. This is a statement about the available evidence, not about code quality.

## 4. Task details

Each entry lists the criterion, the implementation files, the tests run, the expected and actual results, and the limits.

### 4.1 FE-01: Wireframes (BLOCKED)
- **Criterion:** flows approved by Chris by mid-W1.
- **Evidence searched:** no wireframes, Figma links or approval records in the repo or docs.
- **Limit:** design work happens outside the repo. **Needed:** a link to the approved flows and the approval date.

### 4.2 FE-02: UI kit tokens and hi-fi screens (IN PROGRESS)
- **Files:** [`tailwind.config.ts`](../tailwind.config.ts), [`src/components/ui.tsx`](../src/components/ui.tsx).
- **Found:** the token file says "PLACEHOLDER until Waarith's UI kit lands (FE-02)". Screens use semantic token names only (verified by search), so swapping in the kit later is a one-file change.
- **Defect:** DEF-013. Secondary text and warning badges fail WCAG AA contrast.

### 4.3 FE-03: PWA scaffold (IMPLEMENTED)
- **Files:** [`public/manifest.webmanifest`](../public/manifest.webmanifest), [`public/sw.js`](../public/sw.js), [`scripts/postbuild.mjs`](../scripts/postbuild.mjs), [`scripts/check-bundle.mjs`](../scripts/check-bundle.mjs), [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).
- **Expected:** installs on Android 9, and CI fails if the bundle is over 5 MB.
- **Actual:**
  - The manifest has name, `start_url`, `display: standalone`, and 192, 512 and maskable icons. The service worker precaches the app.
  - CI runs typecheck, test, build (which fails over 5 MB) and `check:bundle`.
  - Measured size: 1.29 MB.
- **Not verified:** installation on Android 9 (no device). **Defect:** DEF-009 (no lint in CI).

### 4.4 FE-04: Offline data layer and sync engine (IMPLEMENTED)
- **Files:** [`src/lib/db/local-db.ts`](../src/lib/db/local-db.ts), [`src/lib/sync/engine.ts`](../src/lib/sync/engine.ts), [`src/lib/sync/actions.ts`](../src/lib/sync/actions.ts), [`src/lib/sync/local-stock.ts`](../src/lib/sync/local-stock.ts).
- **Expected:** events created offline reach the server once online, with no duplicates; retry with backoff; survives restarts; multiple devices merge.
- **Tests and results:**

  | Scenario | Test | Result |
  |---|---|---|
  | Offline queue, sync, retry after lost response, no duplicates | repo `sync.test.ts` | ✓ |
  | Same batch sent twice | repo `sync.test.ts` | ✓ |
  | Backoff grows and caps | repo `sync.test.ts` | ✓ |
  | **App restart with pending offline sales** | AUD-OFF-01 | ✓ synced exactly once |
  | **Crash between push and pull, then resend** | AUD-OFF-02 | ✓ no duplicate |
  | **Flaky network mid-sync** | AUD-OFF-03 | ✓ stays pending, retries |
  | **Concurrent pushes** | AUD-OFF-04 | ✓ no double count |
  | **Undo during an in-flight push** | AUD-OFF-05 | ✗ the sale stays on the server (DEF-003) |
  | **401 on a queued catalogue change** | AUD-ENG-01 | ✗ permanently rejected (DEF-010) |
  | **Three devices oversell the same item** | AUD-SYNC-01 | ✓ all sales kept, conflict flagged, devices agree |

- **Not verified:** everything above ran against the mock server. Real-server ingestion, cursor pulls, and 1,500 SKUs on 3G (BE-12/BE-22) are blocked (DEF-002).
- **Other defects:** DEF-012 (future-dated events), DEF-019.

### 4.5 FE-05: Auth and onboarding (NOT STARTED)
- **Files:** only the session store, [`src/lib/auth/session.ts`](../src/lib/auth/session.ts), and the placeholder in [`AppShell.tsx`](../src/components/AppShell.tsx).
- **Actual:**
  - No sign-up, login, business setup, currency choice or invites.
  - Mock mode signs everyone in as the owner automatically.
  - In http mode the app is a dead end.
- **Defect:** DEF-001. This is a **pilot blocker**.

### 4.6 FE-06: Products (IMPLEMENTED)
- **Files:** [`src/app/products/page.tsx`](../src/app/products/page.tsx), [`src/app/products/edit/page.tsx`](../src/app/products/edit/page.tsx), [`src/lib/domain/products.ts`](../src/lib/domain/products.ts), [`src/lib/photo.ts`](../src/lib/photo.ts).
- **Expected:** works offline from the local database.
- **Actual:**
  - Repo `products.test.ts`: create offline → shows straight away → reaches the server once; edit and soft-delete; attendant creation rejected; validation; search; photo resize maths (4000×3000 → 480×360).
  - AUD-RBAC-03: an attendant's delete is rejected.
  - AUD-ACC-FE11: a delivery for a product created offline syncs in the right order.
- **Not verified:**
  - Rendering, and real photo compression in a browser (canvas isn't available in Node).
  - The `product.create`, `product.delete` and photo upload endpoints are proposals that haven't been agreed.
- **Defects:** DEF-017, DEF-020.

### 4.7 FE-07: Catalogue picker (IMPLEMENTED, criterion failed)
- **Files:** [`src/app/products/catalogue/page.tsx`](../src/app/products/catalogue/page.tsx), [`src/lib/catalogue.ts`](../src/lib/catalogue.ts), [`src/lib/domain/products.ts`](../src/lib/domain/products.ts).
- **Expected:** 30 products added in under 20 minutes.
- **Actual:**
  - Picking, pricing, bulk add, offline cache and "already added" marking all pass in repo `catalogue.test.ts`.
  - **AUD-ACC-FE07 fails:** only 18 templates exist.
  - Bulk add sends one request per product, not BE-08's single request.
  - The demo shop already owns all 18 templates, so the picker can't be demonstrated without resetting.
- **Defect:** DEF-011.

### 4.8 FE-08: Units editor (IMPLEMENTED)
- **Files:** [`src/components/UnitsEditor.tsx`](../src/components/UnitsEditor.tsx), [`src/app/units/page.tsx`](../src/app/units/page.tsx), [`src/lib/domain/units.ts`](../src/lib/domain/units.ts).
- **Expected:** an owner sets bag → kg → cup without help.
- **Actual:**
  - Repo `units.test.ts`: factors resolved relative to any unit; conversion both ways (1 bag = 200 cup); loop and missing-base detection; plain-word chain; editor round-trip; exactly one default sale unit; fractional input ("1½", "1/2", "½").
- **Not verified:** "without help" needs a usability session with an owner.

### 4.9 FE-09: Quick Sale (IMPLEMENTED)
- **Files:** [`src/app/sale/page.tsx`](../src/app/sale/page.tsx).
- **Expected:** a sale in 3 taps or under 5 s on a 2 GB Android.
- **Actual:**
  - By code inspection: tap 1 opens the product sheet with the usual unit and quantity 1 already selected; tap 2 is "Sell". That's **2 taps** at minimum.
  - Writes are local first (outbox), so a sale doesn't wait for the network.
  - Undo: DEF-003.
- **Not verified:** timing on a 2 GB Android.

### 4.10 FE-10: Role-aware UI (IN PROGRESS)
- **Files:** [`src/lib/auth/session.ts`](../src/lib/auth/session.ts) (permission matrix) and every screen.
- **Expected:** the attendant view shows no cost anywhere; no delete for attendants. The PRD and BE-05 require this at the API level too.
- **UI gating found by code review:**

  | Screen | Gate |
  |---|---|
  | Reports nav and screen | `viewReports` |
  | Count review values | `viewCost` |
  | Delivery cost fields | `viewCost` |
  | Spoilage value | `viewCost` |
  | Attention values | `viewCost` |
  | Product edit, units, catalogue | `editProducts` |
  | Product delete | `deleteRecords` |
  | Sale undo beyond 10 minutes | `deleteRecords` |
  | Conflict resolve buttons | `adjustStock` |

  No ungated cost display was found.
- **API-level results:**

  | Test | Result |
  |---|---|
  | AUD-RBAC-01: no cost fields in an attendant pull | ✓ |
  | AUD-RBAC-02: attendant gets 403 on reports and every CSV | ✓ |
  | AUD-RBAC-03: attendant delete rejected | ✓ |
  | AUD-RBAC-04: attendant can only void their own sale within 10 minutes | ✓ |
  | **AUD-RBAC-05: attendant can resolve conflicts** | ✗ DEF-004 |
  | **AUD-RBAC-06: cost data stays on a shared phone after switching to an attendant** | ✗ DEF-005 |

- **Not verified:** rendering as an attendant in a browser. All API checks used the mock.

### 4.11 FE-11: Stock-in / delivery (IMPLEMENTED)
- **Files:** [`src/app/delivery/page.tsx`](../src/app/delivery/page.tsx), [`src/lib/domain/delivery.ts`](../src/lib/domain/delivery.ts).
- **Expected:** a delivery logged in under 30 s; it creates a batch with supplier, quantity, cost and expiry.
- **Actual:**
  - Repo `delivery.test.ts`: biggest unit by default; cost per unit or line total; validation; expiry warnings.
  - Repo `sync.test.ts`: a batch is created with cost and expiry.
  - Cost fields are hidden from attendants, and the cost is dropped on save if an attendant somehow enters one.
- **Not verified:** the 30-second timing.

### 4.12 FE-12: Spoilage / adjustment (IMPLEMENTED)
- **Files:** [`src/app/spoilage/page.tsx`](../src/app/spoilage/page.tsx), [`src/lib/domain/writeoff.ts`](../src/lib/domain/writeoff.ts).
- **Expected:** a reason is required, and the value is shown to the owner.
- **Actual:**
  - Repo `writeoff.test.ts`: a reason is required and must match the mode; a note is required for "Other"; quantities are converted to base units.
  - Value lost or added is shown only to users with `viewCost` (code review).
  - Server accepts an attendant's spoilage but rejects their adjustment (test).
- **Limit:** not rendered; mock only.

### 4.13 FE-13: Stock count (IMPLEMENTED)
- **Files:** [`src/app/count/page.tsx`](../src/app/count/page.tsx).
- **Expected:** a count of 50 items works fully offline.
- **Actual:**
  - **AUD-OFF-06:** 32 products created offline (50 in total); a 50-line count submitted offline (`submitCount` returned 50); all 50 local levels were correct; synced with **0 rejections**.
  - The final post-sync check failed for 6 seeded products, because the demo seed holds deliveries dated later today (DEF-016). Those apply after the count under contract rule 3. This exposes DEF-012, not a count defect.
  - Repo `projection.test.ts`: counts set stock "as of" when counted.
- **Not verified:** the counting UI with 50 rows on a low-end device.

### 4.14 FE-14: Near-expiry and low-stock lists (IMPLEMENTED)
- **Files:** [`src/app/attention/page.tsx`](../src/app/attention/page.tsx), [`src/lib/domain/attention.ts`](../src/lib/domain/attention.ts), and the Home preview.
- **Expected:** the lists match the server alerts.
- **Actual:** **AUD-ACC-FE14 passes.** For the seeded shop, the low-stock product IDs and the batch IDs expiring within 3 days match `listAlerts()` exactly. Repo `attention.test.ts` covers the filters and sorting.
- **Limit:** compared with **mock** alerts only. BE-18 isn't available.

### 4.15 FE-15: Push and alerts centre (NOT STARTED)
- Only a service-worker `push` handler exists. There is no subscription flow, no alerts screen, and no agreed `POST /push/subscriptions`. **Defect:** DEF-006.

### 4.16 FE-16: Reports and CSV (IMPLEMENTED)
- **Files:** [`src/app/reports/page.tsx`](../src/app/reports/page.tsx), [`src/lib/domain/reports.ts`](../src/lib/domain/reports.ts).
- **Expected:** the owner sees sales, margin, top sellers, waste and a reorder list.
- **Actual:**
  - The report screen shows sales, profit and margin %, stock value, top sellers, slow movers, waste by reason and the reorder list, plus CSV download and an offline cache (code inspection).
  - Repo `reports.test.ts`: figures match a hand-calculated test shop.
  - Attendants are blocked in the UI and get 403 from the API (AUD-RBAC-02).
- **Not verified:** real BE-19/BE-20 figures; whether the CSV opens cleanly in Excel/Sheets; rendering.
- **Defect:** DEF-018 ("Cost of goods sold" in the CSV).

### 4.17 FE-17: Sync status and conflict review (IMPLEMENTED)
- **Files:** [`src/components/AppShell.tsx`](../src/components/AppShell.tsx) `SyncPill`, [`src/app/sync/page.tsx`](../src/app/sync/page.tsx).
- **Expected:** the pending count is visible, and flagged conflicts can be resolved.
- **Actual:**
  - The pill shows waiting, offline, syncing and problem counts.
  - The Sync screen lists conflicts with three choices (count it now / cancel that sale / keep it) and shows rejected items with retry or discard. The resolve buttons are gated to `adjustStock`.
  - The week-3 gate test (two devices) passes; the three-device test AUD-SYNC-01 passes.
- **Defect:** DEF-004 (no API-side role check).

### 4.18 FE-18: Activity log (NOT STARTED)
- There's no screen, and the endpoint is a proposal. **Defect:** DEF-007.

### 4.19 FE-19: Empty states, copy, first-run tips (IN PROGRESS)
- Every built screen has an empty state written in plain words (code review).
- Jargon remains (DEF-018). There are no first-run tips (DEF-014).

### 4.20 FE-20: Performance pass (IN PROGRESS)
- **In place:**
  - System fonts only; no chart library.
  - Static export and per-route code splitting (largest first-load JS is 164 kB, for `/products/edit`).
  - Product photos compressed on the phone to 480 px.
  - Bundle 1.29 MB.
- **Not done:** the Lighthouse throttled-3G measurement, which is the acceptance criterion. Tooling was unavailable.

### 4.21 FE-21: E2E tests and device testing (NOT STARTED)
- `data-testid` attributes exist. There's no Playwright dependency, config, specs or CI job, and no device test log. **Defects:** DEF-008, DEF-009.

## 5. Failed acceptance criteria

| Task | Criterion | Why it failed |
|---|---|---|
| FE-05 | New owner set up in < 2 min | Not built (DEF-001) |
| FE-07 | 30 products added in < 20 min | Catalogue has 18 items (DEF-011) |
| FE-10 | Attendant view shows no cost anywhere (and the PRD's no deleting records) | Cost data stays on a shared phone; the API lets attendants resolve conflicts (DEF-005, DEF-004) |
| FE-15 | Push arrives on Android Chrome | Not built (DEF-006) |
| FE-18 | Every change shows user and time | Not built (DEF-007) |
| FE-19 | No accounting jargon anywhere | Jargon remains (DEF-018) |
| FE-21 | Green on CI + tested on 2 low-end Androids | No E2E tests; no device testing (DEF-008) |
| Gate | Lint passes | Not configured (DEF-009) |
| FE-04 (scenario) | Undoing a sale must not leave it on the server | Race condition (DEF-003) |

## 6. Criteria that couldn't be verified

| Task | Criterion | What's missing |
|---|---|---|
| FE-01 | Flows approved | Design files and an approval record |
| FE-02 | Hi-fi screens ready | Design deliverables |
| FE-03 | Installs on Android 9 | An Android 9 device |
| FE-04 | Events reach the **server** | The real backend (DEF-002) |
| FE-06 | Works offline (UI); photo compression in a browser | A browser test run |
| FE-08 | Without help | A usability session |
| FE-09 | 3 taps / < 5 s on a 2 GB Android | A 2 GB Android device and timing |
| FE-11 | Logged in < 30 s | A timed user test |
| FE-13 | 50-item count, UI fully offline | A browser or device run |
| FE-14 | Matches **server** alerts | BE-18 |
| FE-16 | Real report figures; CSV opens in Excel/Sheets | BE-19/BE-20; opening the file in Excel |
| FE-17 | Conflicts resolvable against the real API | BE-13 |
| FE-20 | Lighthouse 3G < 3 s | Lighthouse and throttled network |
| PRD NFR | Android 9+, 2 GB RAM; encryption at rest; NDPA/GDPR | Devices; a security decision (DEF-015); BE-21 |

## 7. Scope check: FE-22, FE-23 and FE-24 (P1)

| Item | Finding | Result |
|---|---|---|
| FE-22 Recipes UI | No recipe screens or types; the plan lists recipe *contract ideas* under "agree before building" only | Not introduced ✓ |
| FE-23 Suppliers & POs UI | `Supplier` / `PurchaseOrder` types, mock data and `upsertSupplier` / `upsertPurchaseOrder` actions exist, but there are **no supplier or PO screens**. Picking a supplier on the delivery screen is part of FE-11 ("supplier, qty, cost, expiry"). | Not introduced as a commitment ✓. Advisory: keep it that way. |
| FE-24 Locations UI | No location switcher or transfers; only an optional future field is proposed | Not introduced ✓ |

None of FE-22, FE-23 or FE-24 has been committed as MVP scope. `FRONTEND_PLAN.md` lists them as "⬜ (P1)".
