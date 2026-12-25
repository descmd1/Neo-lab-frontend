# Frontend task reassessment: FE-01 to FE-21 (25 Dec 2026)

| | |
|---|---|
| Repository state | `main` at `647270e` (after PR #7, Batch 6, merge `76c46bf`, and PR #14, docs, merge `647270e`) |
| Replaces | The task statuses last assessed on 14 Dec 2026 ([`FRONTEND_PLAN.md`](FRONTEND_PLAN.md) → Task status, [`FRONTEND_COMPLETION_REPORT.md`](FRONTEND_COMPLETION_REPORT.md) → Current status). Those records are kept as they were |
| Criteria used | Each task's "done when" criterion from the MVP Task Plan, as recorded in [`POST_BUILD_ACCEPTANCE_REPORT.md`](POST_BUILD_ACCEPTANCE_REPORT.md) §3 |
| Ground rule | A passing demo-backend test does not prove real-backend integration. In the [readiness report](BACKEND_INTEGRATION_READINESS_REPORT.md), **no endpoint is confirmed**. Only the DEF-028 count endpoints (rows 30–33) passed a local, controlled real-backend run (A17, 12 Dec 2026) |

## Status labels

| Label | Meaning |
|---|---|
| **Complete** | The task's own acceptance criterion is met and adequately verified, in the environment the criterion describes |
| **Partial** | Implementation exists, but part of the criterion, its verification, or its real-backend integration is outstanding |
| **Blocked** | Everything still needed depends on an external deliverable that does not exist yet: a missing backend endpoint, a design deliverable, or a product-owner decision |
| **Not started** | No meaningful implementation |

Categories of remaining work:
- **FE**: frontend implementation or frontend verification;
- **BE-INT**: real-backend integration;
- **DESIGN/PO**: design or product-owner approval;
- **RELEASE**: device, timed, staging or production verification.

## Results

| Task | Criterion ("done when") | Previous (14 Dec) | Recommended | Evidence | Remaining work (category) |
|---|---|---|---|---|---|
| FE-01 Wireframes | Flows approved by Chris by mid-W1 | BLOCKED | **Blocked** | No design files or approval record in the repository | Wireframes and approval (DESIGN/PO) |
| FE-02 UI kit tokens + hi-fi screens | Sale and stock-in screens ready end W1; rest by W2 | IN PROGRESS | **Blocked** | Screens are built on placeholder tokens; contrast fixes are done (DEF-013, `tests/contrast.test.ts`); the UI kit has not been delivered | Waarith's UI kit, then apply it to the screens (DESIGN/PO, then FE) |
| FE-03 PWA scaffold | Installs on Android 9; CI fails if the bundle exceeds 5 MB | VERIFIED (LOCAL) | **Partial** | Budget gate in CI (2.00 MB production, 2.07 MB demo); service-worker E2E (`offline-navigation`, `sw-control`, DEF-024/025/027 fixed); chunk-load recovery (`chunk-recovery` e2e and unit tests) | Install on an Android 9 device (RELEASE) |
| FE-04 Offline data layer and sync | Events created offline reach the server once online, with no duplicates | VERIFIED (LOCAL) | **Partial** | Demo backend only: `tests/audit/offline-sync.test.ts`, `sync.test.ts`, `full-suite:66` (offline sale survives a reload), `smoke:8`. `POST /sync/events` and `GET /sync/pull` are **Proposed (FE)**, not confirmed | Real-backend sync verification, IT-01…IT-05 (BE-INT) |
| FE-05 Auth and onboarding | New owner set up in < 2 min | VERIFIED (LOCAL) | **Partial** | Sign-up, sign-in, staff, first password, deactivation and shared phones covered by E2E (`account.demo.spec.ts`, 9 tests) on the demo backend. Auth and staff endpoints are "built against the backend, not yet verified" | Real-auth integration (BE-INT); timed set-up with a person (RELEASE) |
| FE-06 Products | Works offline from the local database | IMPLEMENTED | **Partial** | `tests/products.test.ts` (logic); a product page reopens offline (`offline-navigation:79`); delete confirmation E2E. **No browser test adds or edits a product offline.** `POST /products` and `DELETE` are pending; `POST /uploads/photo` is missing | Browser test of offline add/edit (FE); product and photo endpoints (BE-INT) |
| FE-07 Catalogue picker | 30 products added in < 20 min | IMPLEMENTED | **Blocked** | 34-item proposed catalogue; E2E: empty shop, then 30 products in one change (demo); AUD-ACC-FE07 | Product-owner approval of the catalogue (DESIGN/PO); `POST /products/bulk`, **missing** (BE-INT); the timed test (RELEASE) |
| FE-08 Units editor | Owner sets bag → kg → cup without help | IMPLEMENTED | **Partial** | `tests/units.test.ts`; E2E `full-suite`: units bag → kg → cup, then a delivery and sales convert correctly | "Without help" usability test (RELEASE); `PUT /products/:id/units` (BE-INT) |
| FE-09 Quick Sale | Sale in 3 taps / < 5 s on a 2 GB Android | VERIFIED (LOCAL) | **Partial** | Sale in 2 taps, offline (E2E); undo during sync (DEF-003, `sync:22`) | Timing on a 2 GB Android (RELEASE); sale sync on the real backend (BE-INT) |
| FE-10 Role-aware UI | Attendant view shows no cost anywhere | IMPLEMENTED | **Partial** | Every route audited as an attendant, with an owner negative control (`attendant-audit.demo.spec.ts`); cost dropped on the phone for non-cost roles; DEF-004 and DEF-005 fixed. Permissions come from `GET /me` ("built against the backend, not yet verified") | Real-backend check of roles and permissions, and of what the server sends to attendants (BE-INT) |
| FE-11 Stock-in (delivery) | Delivery logged in < 30 s | IMPLEMENTED | **Partial** | `tests/delivery.test.ts`; E2E deliveries in `full-suite:116` and `activity` | Timed test (RELEASE); real-backend sync (BE-INT) |
| FE-12 Spoilage / adjustment | Reason required; value shown to owner | IMPLEMENTED | **Partial** | Reason (and note for "Other") required: `tests/writeoff.test.ts`, E2E `full-suite:150`. The value is shown only to cost-viewing roles (`spoilage/page.tsx`), but **no unit or browser test checks the value display** | Test of the value shown to the owner (FE); real-backend sync (BE-INT) |
| FE-13 Stock count | A count of 50 items works fully offline | IMPLEMENTED | **Partial** | 50-item offline count E2E (`full-suite:167`, in all 12 gate runs). DEF-028: frontend merged (PR #1); its §10.3 items are now met locally, since the 12-consecutive-run item is met by the Batch 6 gate; A17 passed against the real backend **in a local, controlled environment only**. DEF-026 (Low) is open | DEF-028 staging/production verification, backend deployment and B5 test shops (RELEASE, BE-INT); backend `staging` migration reconciliation (BE-INT); DEF-026 (FE, Low) |
| FE-14 Near-expiry and low-stock lists | Lists match server alerts | IMPLEMENTED | **Partial** | One shared alert rule set (`computeAlerts`); `tests/attention.test.ts`, AUD-ACC-FE14; the `/attention` list is checked in a browser (`full-suite:116`). Matched against the **demo** backend only; `GET /alerts` is Proposed (FE) | Match against the real server's alerts (BE-INT) |
| FE-15 Push + alerts centre | Push arrives on Android Chrome | VERIFIED (LOCAL), frontend part | **Blocked** | Frontend part complete, with unit and E2E tests against a **stubbed** push API (`alerts.demo.spec.ts`, 11 tests) | `POST`/`DELETE /push/subscriptions` and the VAPID key, **missing** (BE-INT); push delivery on Android Chrome (RELEASE) |
| FE-16 Reports + CSV | Owner sees sales, margin, top sellers, waste and the reorder list | IMPLEMENTED | **Partial** | Figures: `tests/reports.test.ts`. Browser (`full-suite` reports test): only the summary's "Sales" and the CSV downloads are asserted. Margin, top sellers, waste and the reorder list are **not checked in a browser**. Report endpoints are Proposed (FE) | Browser check of every report section (FE); report endpoints (BE-INT) |
| FE-17 Sync status + conflict review | Pending count visible; flagged conflicts resolvable | IMPLEMENTED | **Partial** | Pending, sending, sent and failed states in E2E (`sync.demo.spec.ts`); conflict resolution and its role rules in unit and audit tests (`tests/audit/roles.test.ts`). **No browser test resolves a conflict.** `POST /sync/conflicts/:id/resolve` is Proposed, and its role rule is missing on the backend | Browser test of resolving a conflict (FE); resolve endpoint and its role rule (BE-INT) |
| FE-18 Activity log | Every change shows user and time | IMPLEMENTED (Batch 4 criteria met) | **Blocked** | Met on the demo backend: every kind (`tests/activity-every-kind.test.ts`), E2E (`activity.demo.spec.ts`, 8 tests); DEF-007 fixed on the frontend | `GET /activity` and `POST /audit/device-records`, **missing** (BE-INT) |
| FE-19 Empty states, copy, first-run tips | No accounting jargon anywhere | IMPLEMENTED | **Complete** | Banned-jargon scan of all user-facing text, with a negative control (`tests/jargon.test.ts`, in CI); first-run tips (unit and E2E); DEF-014 and DEF-018 fixed. The criterion does not depend on a server | None (recheck the copy when the UI kit lands) |
| FE-20 Performance pass | Lighthouse on simulated 3G: the formally revised criteria (LCP < 2.5 s, TBT < 200 ms; TTI diagnostic). The original TTI < 3 s was **not met** and was replaced on 25 Dec 2026 | IN PROGRESS | **Complete** | Blocking CI job on the production build: LCP 1.50–1.53 s and TBT 73–163 ms across four CI runs ([`lighthouse.md`](remediation-evidence/batch-6/lighthouse.md)) | None for the criterion. Real-3G timing stays external, never claimed (RELEASE) |
| FE-21 Playwright E2E + device testing | Green on CI, and tested on 2 low-end Androids | IN PROGRESS | **Partial** | CI green; full suite 68 tests; 12 consecutive clean runs (Batch 6 gate). DEF-008's frontend part (the E2E suite) is addressed | Device testing on 2 low-end Androids ([`DEVICE_TEST_SCRIPT.md`](DEVICE_TEST_SCRIPT.md), not run) (RELEASE) |

**Counts:** Complete 2 (FE-19, FE-20) · Partial 14 · Blocked 5 (FE-01, FE-02, FE-07, FE-15, FE-18) · Not started 0.

**What changed from 14 Dec:**
- The five VERIFIED (LOCAL) tasks (FE-03, 04, 05, 09, 15) were local-only verifications. Their own criteria need a
  device, a timed test, a real server or real push, so none of them is Complete.
- FE-19 and FE-20 become Complete.
- FE-02, FE-07, FE-15 and FE-18 become Blocked on external deliverables, and FE-01 stays Blocked.

## Defects

- **DEF-008 (High):**
  - the frontend part (an E2E suite green in CI, and the stability gate) is **addressed**;
  - the device-testing part is **outstanding** (FE-21).
- **DEF-028 (High):**
  - frontend implementation merged (PR #1);
  - backend B1–B4 merged on backend `main` (`404a45b`);
  - local, controlled real-backend acceptance (A17) passed;
  - the §10.3 browser-stability item is now met by the Batch 6 gate;
  - **outstanding:** deployment, B5 staging test shops, staging and production verification, and the backend `staging`
    migration reconciliation.
  - It is not production-ready. [Remediation plan §10.5](FRONTEND_REMEDIATION_PLAN.md#105-current-status-12-dec-2026)
    is kept as the 12 Dec record.
- **DEF-026 (Low):** open. The "Count saved" screen can vanish straight after confirming (FE-13).
- **DEF-012:** backend rule only.
- **DEF-018:** fixed in Batch 5. FE-12 and FE-16 still listed it as open in the tracker, so that is corrected.

## Newly identified in this reassessment

1. **The readiness report's endpoint inventory is out of date with `main`.** PRs #8–#13 (19–20 Dec 2026) added
   real-backend calls that [`BACKEND_INTEGRATION_READINESS_REPORT.md`](BACKEND_INTEGRATION_READINESS_REPORT.md) does not
   list:
   - `POST /staff` (add a person directly, D-073);
   - `POST /auth/change-password` (first password);
   - `GET /audit` (audit log page);
   - 12 `/platform/operator/*` endpoints (the operator area).

   Its row 3 still describes `POST /auth/register` as invite-only with a registration code; open sign-up removed the
   code. Not changed here; recommended as the first step of integration work.
2. **Browser verification gaps** in otherwise-built features:
   - offline product add/edit (FE-06);
   - the spoilage value shown to the owner (FE-12; no test of any kind);
   - every report section (FE-16);
   - resolving a sync conflict (FE-17).
3. **The operator area and audit log page (PRs #8–#13)** sit outside FE-01…FE-21. They have unit tests
   (`tests/operator.test.ts`, `tests/audit/audit-log.test.ts`) but no browser tests, and are not covered by this task
   list.

## Remaining work by area

**Frontend implementation and verification (FE):**
- browser tests for FE-06, FE-12, FE-16 and FE-17 (above);
- DEF-026 (Low);
- applying the UI kit once it exists (FE-02).

**Backend integration (BE-INT):** nothing is confirmed against the real backend yet.
- Endpoints that are **missing** on the backend:
  - `GET /activity`;
  - `POST /audit/device-records`;
  - `POST /products/bulk`;
  - `POST`/`DELETE /push/subscriptions`, with the VAPID key;
  - `POST /uploads/photo`.
- Endpoints that are only **proposed**: sync, products, units, alerts, reports, catalogue templates and conflict
  resolution (whose role rule is also missing).
- Endpoints that are **built against the backend but not verified here**: auth, staff and `GET /me`, plus the calls
  added by PRs #8–#13 (above).
- The integration tests IT-01…IT-20, and the backend `staging` migration reconciliation.

**Design and product owner (DESIGN/PO):**
- FE-01 wireframes and approval;
- FE-02 UI kit;
- approval of the proposed catalogue (FE-07).

**Release verification (RELEASE):**
- Android 9 install (FE-03);
- device testing on 2 low-end Androids (FE-21);
- timed tests: set-up < 2 min (FE-05), 30 products < 20 min (FE-07), units "without help" (FE-08), sale < 5 s on a
  2 GB Android (FE-09), delivery < 30 s (FE-11);
- push delivery on Android Chrome (FE-15);
- DEF-028 staging and production verification (FE-13);
- real-network 3G timing (never claimed).
