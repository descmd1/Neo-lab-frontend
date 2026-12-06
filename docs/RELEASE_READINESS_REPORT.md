# Release readiness report: Afro Food Inventory PWA (pilot deployment)

| | |
|---|---|
| Date | 6 Dec 2026 |
| Code assessed | `main` at `6f0b901` |
| Question | Is the frontend ready for the 10-shop pilot described in the PRD (week-6 exit gate: "Prod live; 3 pilot shops onboarded")? |
| Detail | [Acceptance report](POST_BUILD_ACCEPTANCE_REPORT.md) · [Traceability matrix](REQUIREMENTS_TRACEABILITY_MATRIX.md) · [Defect register](DEFECT_REGISTER.md) · [Evidence](audit-evidence/) |

## Decision: **FAIL**

The app is **not ready for pilot deployment.** Several mandatory P0 requirements aren't built, and the parts that are built have only been tested against a simulated backend.

1. **Shops can't sign up or sign in.** Without FE-05 (DEF-001), the production build stops at a placeholder page.
2. **No real backend has been connected.** All sync, role and report results come from the in-browser mock (DEF-002). The week-5 gate, "all P0 on staging", hasn't been reached.
3. **Three P0 features are missing:** push alerts (FE-15, DEF-006), the activity log (FE-18, DEF-007), and E2E and device testing (FE-21, DEF-008).
4. **Two role-restriction defects:** an attendant can adjust stock or cancel sales through conflict resolution (DEF-004), and owner cost data stays readable on a shared phone (DEF-005).
5. **One stock-accuracy defect:** undoing a sale during sync leaves it on the server (DEF-003).

A clean production build and a 67/67 unit test pass don't change this decision. Both ran against the mock backend, and neither covers the missing features.

## Task status (21 P0 frontend tasks)

| Status | Count | Tasks |
|---|---|---|
| VERIFIED | **0** | — |
| IMPLEMENTED | **12** | FE-03, 04, 06, 07, 08, 09, 11, 12, 13, 14, 16, 17 |
| IN PROGRESS | **4** | FE-02, 10, 19, 20 |
| BLOCKED | **1** | FE-01 (design evidence not available) |
| NOT STARTED | **4** | FE-05, 15, 18, 21 |

"IMPLEMENTED" means the code exists and its logic passes automated tests against the mock backend. The acceptance criterion hasn't been shown in its stated conditions: a real server, a 2 GB Android phone, or a timed user test.

## Release gates

| # | Gate (source) | Required for pilot | Status | Evidence |
|---|---|---|---|---|
| G1 | Owners can sign up, set up the business and currency, and invite staff (FE-05, BE-04/06) | Yes | ❌ Not met | DEF-001 |
| G2 | All P0 running on **staging** with the real API (week-5 gate) | Yes | ❌ Not met | DEF-002 |
| G3 | Offline sale on 2 devices syncs and merges correctly (week-3 gate) | Yes | ⚠️ Met against the mock only | `sync.test.ts` week-3 test ✓; AUD-SYNC-01 ✓ (3 devices). Not run against the real API. |
| G4 | Delivery → FEFO sale → count variance (week-4 gate) | Yes | ⚠️ Logic met against the mock only | `projection.test.ts` ✓, `sync.test.ts` ✓; screens exist but weren't rendered |
| G5 | Offline events reach the server once, with no duplicates, across restarts and interruptions (FE-04) | Yes | ⚠️ Mostly met against the mock; **1 failure** | AUD-OFF-01/02/03/04 ✓; **AUD-OFF-05 ✗ (DEF-003)**; AUD-ENG-01 ✗ (DEF-010) |
| G6 | Attendants never get cost or margin and can't delete records, **enforced by the API** (PRD; BE-05; FE-10) | Yes | ❌ Not met | AUD-RBAC-01…04 ✓; **AUD-RBAC-05 ✗ (DEF-004)**; **AUD-RBAC-06 ✗ (DEF-005)** |
| G7 | Low-stock and near-expiry alerts by push (PRD P0, FE-15) | Yes | ❌ Not met | DEF-006 |
| G8 | Every change visible with user and time (PRD P0, FE-18) | Yes | ❌ Not met | DEF-007 |
| G9 | Bundle under 5 MB, enforced in CI (PRD NFR, FE-03) | Yes | ✅ **Met** | 1.29 MB; CI build and `check:bundle` |
| G10 | First load under 3 s on throttled 3G (PRD NFR, FE-20) | Yes | ⛔ Not measured | Lighthouse unavailable |
| G11 | Works on Android 9+, 2 GB RAM; installs as a PWA; tested on 2 low-end Androids (PRD NFR, FE-03, FE-21) | Yes | ⛔ Not tested | No devices used in this audit |
| G12 | E2E tests green on CI (FE-21) | Yes | ❌ Not met | No Playwright (DEF-008) |
| G13 | TypeScript, lint, unit tests and build pass in CI | Yes | ⚠️ 3 of 4 | typecheck ✓, tests 67/67 ✓, build ✓, **lint can't run** (DEF-009) |
| G14 | No accounting jargon (PRD NFR, FE-19) | Yes | ⚠️ Nearly | DEF-018 (three wording fixes) |
| G15 | Data encrypted in transit and at rest; NDPA/GDPR (PRD NFR, BE-21) | Yes | ⛔ Decision needed | DEF-015; server side is BE-21 |
| G16 | P1 items (FE-22/23/24) not introduced as MVP commitments | Yes | ✅ **Met** | Acceptance report §7 |

Legend: ✅ met · ⚠️ partly met, or met only against the mock · ❌ not met · ⛔ couldn't be verified

## Defects by severity

| Severity | Count | Items |
|---|---|---|
| Critical | 2 | DEF-001 no sign-in/onboarding; DEF-002 no real backend / contract not frozen |
| High | 6 | DEF-003 undo race; DEF-004 attendant can resolve conflicts through the API; DEF-005 cost data stays on shared phones; DEF-006 no push alerts; DEF-007 no activity log; DEF-008 no E2E or device tests |
| Medium | 7 | DEF-009 lint; DEF-010 401 rejects queued edits; DEF-011 catalogue of 18 items and no bulk request; DEF-012 future-dated events; DEF-013 contrast; DEF-014 no first-run tips; DEF-015 encryption at rest |
| Low | 5 | DEF-016 to DEF-020 |

## What is in good shape

These parts are worth keeping as they are. They're backed by evidence, but against the mock backend only.

- **The offline core holds up under failure scenarios:**
  - restart with pending sales (AUD-OFF-01);
  - crash between push and pull (AUD-OFF-02);
  - flaky network (AUD-OFF-03);
  - concurrent pushes (AUD-OFF-04);
  - three devices overselling the same item (AUD-SYNC-01).

  All synced exactly once, with the oversell flagged rather than overwritten.
- **FEFO, counts "as of" their time, and report maths** all match hand-calculated expectations (`projection.test.ts`, `reports.test.ts`).
- **The server strips cost from attendant responses** and returns 403 on reports and CSVs (AUD-RBAC-01/02). Attendant voids are limited to their own sale within 10 minutes (AUD-RBAC-04).
- **The expiring and low-stock lists match the alert rules exactly** (AUD-ACC-FE14).
- **Bundle size is a quarter of the budget:** 1.29 MB against 5 MB.

## Recommended remediation order

Ordered by what blocks the pilot first, then by risk to stock and money accuracy, then by effort.

| Step | Work | Fixes | Owner (plan) | Why this order |
|---|---|---|---|---|
| 1 | **Freeze the API contract with the backend**, including the proposed `product.create` / `product.delete`, a bulk catalogue add, photo upload, sign-up/invite, push subscription, activity, and a rule that only owners and managers resolve conflicts | DEF-002 (start), DEF-004 (contract part), DEF-011 (contract part) | Timi + Chris | Everything else depends on it |
| 2 | **Fix the three stock and role defects in the built code:** undo race; 401 handling for mutations; wipe local data and re-pull on sign-in, sign-out or role change; role check on conflict resolution in the mock | DEF-003, DEF-010, DEF-005, DEF-004 | Chris | Small, contained changes. They affect stock accuracy and privacy, and the audit tests that reproduce them already exist |
| 3 | **Build FE-05:** sign-up, business and currency setup, login, invites, sign-out | DEF-001, NFR-7 | Pascal | Pilot blocker; also needed to test roles with real accounts |
| 4 | **Connect to staging** and re-run the sync, role and report tests against the real API (see the re-verification plan below) | DEF-002 | Chris + Timi | Turns IMPLEMENTED into VERIFIED for FE-04/06/07/11–14/16/17 |
| 5 | **Build FE-15** (push subscription and alerts centre) **and FE-18** (activity log) | DEF-006, DEF-007 | Pascal | Remaining P0 features |
| 6 | **Quality gates:** configure ESLint and add it to CI; add Playwright E2E for offline sale, stock-in, count and sync; move the audit tests into `tests/` | DEF-009, DEF-008 (part) | Pascal / Chris | Stops regressions before pilot hardening |
| 7 | **Smaller fixes:** catalogue to 30+ items, future-timestamp rule, contrast tokens, jargon, first-run tips, demo-seed dates, rejected-product rollback, listener leak, confirm dialogs | DEF-011–014, DEF-016–020 | Mixed | Low risk, mostly small |
| 8 | **Device and performance verification:** Lighthouse on throttled 3G; install and use on 2 low-end Android 9+ phones; timed tests (sale < 5 s, delivery < 30 s, 30 products < 20 min, owner setup < 2 min); usability of the units editor | G10, G11, FE-03/08/09/11 | Pascal + Waarith | Must run on the final build |
| 9 | **Security decision on device storage**, recorded in the compliance notes | DEF-015 | Product owner + Hammed | Needed before handling real shop data |
| 10 | **Design sign-off:** approved wireframes, then the UI kit replaces the placeholder tokens | FE-01, FE-02 | Waarith | Can run in parallel from step 1 |

## Re-verification plan (to reach PASS)

Once steps 1–8 are done, the release can be reassessed. Each item below must produce recorded evidence.

1. Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` in CI. All must be green.
2. Run Playwright E2E against **staging**: offline sale, delivery, count, two-device sync, and the attendant role. All must be green in CI.
3. Re-run AUD-OFF-01…06, AUD-SYNC-01, AUD-RBAC-01…06 and AUD-ENG-01/02 against **staging**, with the attendant token calling the real API directly (not through the UI).
4. Compare FE-14 lists with BE-18 alerts, and report figures with BE-19, for a hand-calculated test shop on staging.
5. Lighthouse on throttled 3G: first load under 3 s.
6. Two physical low-end Android 9+ phones: install, offline sale, sync, push received. Record the model, RAM, Android version and timings.
7. Timed user tests for owner setup (< 2 min), 30 products (< 20 min), a sale (< 5 s), a delivery (< 30 s), and the units editor without help.

**PASS** requires every gate G1–G16 to be ✅. **CONDITIONAL PASS** could be considered if only G14 (copy) and the Medium/Low defects remain open, with no Critical or High defects.
