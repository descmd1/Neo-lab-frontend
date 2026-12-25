# Frontend completion report (FE-01 to FE-21)

| | |
|---|---|
| Scope | Frontend completion only: implemented and tested with local tools and mock services. Server-dependent behaviour is in [`BACKEND_INTEGRATION_READINESS_REPORT.md`](BACKEND_INTEGRATION_READINESS_REPORT.md). **Mock results are not server results.** |
| Plan | [`FRONTEND_REMEDIATION_PLAN.md`](FRONTEND_REMEDIATION_PLAN.md) revision 2 |
| Tracker | [`FRONTEND_PLAN.md`](FRONTEND_PLAN.md) → Task status |
| State | **After the Batch 6 merge (25 Dec 2026). Batches 0–6 (with the DEF-024 change) are complete and on `main`**; Batch 6 is PR #7, merged as `76c46bf`. See [Batch 6 completion](#batch-6-completion-merged-25-dec-2026). **The frontend as a whole is NOT complete:** design, device, real-backend and approval items remain open ([still open](#still-open-after-batch-6)), and the task statuses below await re-assessment. |

## Current status (task statuses as assessed on 14 Dec 2026; re-assessment after the Batch 6 merge pending)

> **Reassessed on 25 Dec 2026:** see [`FRONTEND_TASK_REASSESSMENT.md`](FRONTEND_TASK_REASSESSMENT.md) (Complete 2 · Partial 14 · Blocked 5 · Not started 0). The table below is kept as the 14 Dec 2026 record.

| Status | Count | Tasks |
|---|---|---|
| VERIFIED (LOCAL) | 5 | FE-03, FE-04, FE-05, FE-09, FE-15 (frontend part) |
| IMPLEMENTED | 12 | FE-06, 07 (on the proposed catalogue), 08, 10, 11, 12, 13, 14, 16, 17, 18 (FE-18.3 merge pending), 19 |
| IN PROGRESS | 3 | FE-02 (tokens placeholder until the UI kit), FE-20 (revised Lighthouse criteria met 25 Dec 2026; status re-assessment pending), FE-21 (12 consecutive clean runs reached 25 Dec 2026; device testing external; status re-assessment pending) |
| NOT STARTED | 0 | — |
| BLOCKED | 1 | FE-01 (design) |

History:
- **After Batch 0:** FE-03 VERIFIED (LOCAL).
- **After Batch 1:** FE-04 → VERIFIED (LOCAL); FE-03 → back to IMPLEMENTED (DEF-024).
- **After the DEF-024 change:** FE-03 and FE-09 → VERIFIED (LOCAL).
- **After Batch 2:** FE-05 → VERIFIED (LOCAL); FE-10 → IMPLEMENTED.
- **After Batch 3:** FE-15 → VERIFIED (LOCAL), frontend part only. Real push delivery is external (IT-17).
- **After the merge:** FE-03 and FE-09 → back to IMPLEMENTED, because the owner rated DEF-027 **High** (7 Dec 2026). They return only after its fix and 12 consecutive clean full runs.
- **After the DEF-027 fix:** FE-03 and FE-09 → VERIFIED (LOCAL) again: fixed, and 12/12 consecutive full runs clean with retries off.
- **After Batches 4–6:** FE-18 and FE-19 → IMPLEMENTED; FE-18 (DEF-007), FE-07 (DEF-011), FE-02 (DEF-013), FE-19 (DEF-014, DEF-018), FE-06/FE-13 (DEF-020), FE-10 (FE-10.3) and FE-21 (FE-21.3–21.5) done on the frontend. Nothing moves to VERIFIED (LOCAL): Batch 6's criteria are not met.
- **After the Batch 6 merge (25 Dec 2026):** Batch 6's criteria are met (12 consecutive clean full runs; Lighthouse under the formally revised criteria) and PR #7 is merged. The task statuses above are **not** re-assessed in this update.

Until Batch 3, this section also kept four older status tables that had lost their header rows. They were removed because the history list above already records the same changes.

---

## Batch 0: Foundations (complete, 6 Dec 2026)

### Completion criteria (from plan §6, Batch 0)

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Lint, typecheck, the existing 67 tests and the new tests pass | ✅ lint 0 problems; typecheck 0 errors; **80 / 80** tests (67 existing + 13 new) | `remediation-evidence/batch-0/lint.txt`, `typecheck.txt`, `unit-tests.txt` |
| 2 | Mock build works as before | ✅ `npm run build:demo` OK; demo E2E smoke passes (offline sale → sync) | `build-demo.txt`, `e2e-smoke.txt` |
| 3 | Http-mode build passes the bundle guard | ✅ no mock or demo markers in 66 text files; no dev-tool markers | `build-production.txt`, `bundle-inspection.txt` |
| 4 | Both builds under 5 MB | ✅ production **1.285 MB**; demo **1.309 MB** | `bundle-inspection.txt` |
| 5 | Playwright smoke green locally | ✅ **4 / 4** (see the browser note under "Limitations") | `e2e-smoke.txt` |
| 6 | No file under `src/app` or `src/components` imports `@/lib/api/mock` | ✅ 0 (it was 4 before) | `tests/architecture.test.ts`, `before-fix.txt` |

### Defects fixed (each with a regression test that fails before the fix)

| Defect | Fix | Regression test | Before → after |
|---|---|---|---|
| DEF-009 lint not configured | `eslint.config.mjs` (flat, `next/core-web-vitals` + `next/typescript`), `lint` = `eslint .`, CI step | CI `npm run lint`; negative control: a mock import from a screen is rejected (`lint-negative-control.txt`) | Lint couldn't run (exit 1 at a setup prompt) → 0 problems |
| DEF-021 mock not isolated | Dynamic mock import behind a build-time check in `initApi()`; demo code moved to `src/lib/api/mock/dev-tools.tsx`; new `src/lib/api/connectivity.ts`; production/demo build split; bundle guard | `tests/architecture.test.ts` (3); bundle guard (http) with a control (mock); guard negative tests | 4 mock imports from app code and a mock chunk in every build → 0 imports; no mock code in the production build |
| DEF-022 no session-expiry handling | `markSessionExpired()`; "sign-in expired" banner, re-sign-in limited to the same person, sync pill state, account card; sync makes no server calls while expired; expiry never rejects queued changes | AUD-AUTH-02, 04, 07, 08; E2E expiry smoke | No handling → expiry keeps all data and the outbox and is shown clearly |
| DEF-023 unbounded / uncoordinated renewal | `src/lib/auth/renewal.ts`: single flight; 1 renewal + 1 retry per request; 3 network attempts (1 s, 3 s) | AUD-AUTH-01, 02, 03, 03b, 09 | Original client: **5** renewals for 5 parallel 401s, and **26** renewals before a loop guard on always-401 → **1** and **1** |
| DEF-015 (frontend part) | Access token in memory only; profile kept separately; refresh store adapter (temporary `localStorage` / HttpOnly cookie); old key migrated | AUD-AUTH-05, 06 | Whole session (access token included) in `localStorage` → no access token at rest |

### Files changed

| File | Change |
|---|---|
| `src/lib/auth/session.ts` | Rewritten as the session/token store: memory-only access token; saved profile; `RefreshCredentialStore` with `LocalStorageRefreshStore` (TEMPORARY) and `HttpOnlyCookieStore`; auth states; `markSessionExpired`; old-session migration. `getSession()` keeps its name but returns the profile (no tokens). Permission matrix unchanged. |
| `src/lib/auth/renewal.ts` (new) | Single-flight, bounded renewal |
| `src/lib/api/http-client.ts` | Auth flow: refuses immediately when expired, renews before calling if there's no token, one renewal + one retry on 401, then expiry; cookie credentials for auth endpoints only; `refresh()` returns `void` |
| `src/lib/api/contract.ts` | `SessionExpiredError` (transport error class next to `NetworkError` / `ApiError`). No contract shapes changed. |
| `src/lib/api/client.ts` | `refresh(): Promise<void>`; `ClientContext.getSession()` returns the profile |
| `src/lib/api/index.ts` | `initApi()` with a build-time-gated dynamic mock import; `loadDevTools()`; `api()` stays synchronous, so no call sites changed |
| `src/lib/api/connectivity.ts` (new) | Forced-offline source (no mock code) |
| `src/lib/api/mock/dev-tools.tsx` (new) | Mock client factory, demo auto-sign-in (kept until Batch 2), demo tools panel (moved from More) plus a "Make sign-in expire" demo button |
| `src/lib/api/mock/server.ts` | `refresh()` returns `void` |
| `src/lib/hooks/index.ts` | No mock import; `useOnline` uses connectivity; `useSession` returns the profile; new `useAuthState` |
| `src/lib/sync/engine.ts` | `expired` sync phase; no network calls while expired; `SessionExpiredError` keeps mutations pending; removed an unused variable |
| `src/components/AppShell.tsx` | Starts via `initApi()` / `loadDevTools()`; expiry banner; pill state "Sign in to send N" |
| `src/components/SessionExpired.tsx` (new) | Expiry banner and re-sign-in form (same person only) |
| `src/app/more/page.tsx` | No mock imports; account card (Connected / Working on this phone / Sign-in expired); demo tools loaded only in demo builds |
| `src/app/products/edit/page.tsx` | Lint fix: memoised `others` |
| `eslint.config.mjs` (new), `postcss.config.mjs` | Lint config (plus import restrictions); named default export |
| `playwright.config.ts` (new), `e2e/smoke.demo.spec.ts` (new), `e2e/smoke.prod.spec.ts` (new) | E2E harness; 3 demo and 1 production smoke tests |
| `scripts/build.mjs` (new) | Production (`http` → `out/`) and demo (`mock` → `out-demo/`) builds; clean `.next`; keeps the production `out/` during a demo build |
| `scripts/check-bundle.mjs` | Bundle guard: size, dev-tool markers, mock markers (http) or control (mock) |
| `scripts/serve-static.mjs` (new) | Dependency-free static server for preview and E2E |
| `tests/auth.test.ts` (new) | AUD-AUTH-01…09 (10 tests) |
| `tests/architecture.test.ts` (new) | Isolation tests (3) |
| `tests/sync.test.ts` | Helper renamed `useDevice` → `switchToDevice` (a lint false positive for React hook rules); logic unchanged |
| `package.json` / `package-lock.json` | Scripts (`build`, `build:demo`, `start`, `start:demo`, `lint`, `check:bundle`, `test:e2e`); dev dependencies |
| `tsconfig.json` | Excludes `docs/` (audit evidence files) and build output folders |
| `.github/workflows/ci.yml` | lint → typecheck → test → production build (guard) → demo build → Playwright |
| `.gitignore`, `.env.example`, `README.md` | Build outputs; `NEXT_PUBLIC_AUTH_REFRESH`; new commands and the Windows note |
| `docs/SESSION_SECURITY.md` (new) | Temporary token storage, limitations, mitigations, renewal rules |
| `docs/FRONTEND_PLAN.md`, `docs/BACKEND_INTEGRATION_READINESS_REPORT.md`, `docs/FRONTEND_REMEDIATION_PLAN.md` | Tracker, readiness and plan updated with Batch 0 results |
| `docs/remediation-evidence/batch-0/` (new) | Command outputs and before-fix evidence |

### Dependencies added (all devDependencies)

| Package | Version | Purpose |
|---|---|---|
| `eslint` | ^9.39.5 | Lint |
| `eslint-config-next` | ^15.5.29 | Next.js rules |
| `@eslint/eslintrc` | ^3.3.7 | Flat-config compatibility for `eslint-config-next` |
| `@playwright/test` | ^1.65.2 | E2E |

Runtime `dependencies` are unchanged: `dexie`, `next`, `react`, `react-dom`. Proof that dev tooling isn't bundled: the production bundle guard checks for `@playwright/test`, `playwright-core`, `fake-indexeddb`, `vitest`, `lighthouse` and `eslint-config-next` and finds none; the ESLint rule forbids importing them from `src/` (negative control: `remediation-evidence/batch-0/lint-negative-control.txt`). Lighthouse is approved but not installed yet (Batch 6).

### Bundle inspection (production vs demo)

| Check | Production `out/` | Demo `out-demo/` |
|---|---|---|
| Size (excluding `.map`) | **1.285 MB**, 69 files | 1.309 MB, 70 files |
| Precache (from postbuild) | 1.22 MB (0.39 MB gzipped) | 1.24 MB (0.40 MB gzipped) |
| Mock or demo strings (10 searched: shop name, mock DB name, supplier names, product names, network-sim key, demo-tools text…) | **0 files** | Present (control) |
| Mock chunk | None | `972.*.js` (28 KB: mock server + seed + dev tools), plus `999.*.js` (code the mock needs) |
| Dev-tool markers | None | None |
| Guard negative tests | Oversized folder → exit 1; folder with demo data and a Playwright marker → exit 1 | — |

### Playwright smoke results (4 / 4 passed)

| Project | Test | Result |
|---|---|---|
| production | Production build loads with no demo shop and no demo tools, not signed in, no page errors | ✅ |
| demo | Sale made offline waits on the phone ("Offline · 1 saved on phone"), then syncs when back online (**mock** sync) | ✅ |
| demo | More shows the account card and the demo tools | ✅ |
| demo | Expired sign-in: banner, cached data still usable, pill says "Sign in", same person signs back in and the banner clears | ✅ |

### Limitations and blocked criteria (Batch 0)

1. **Local E2E browser.** Playwright's Chromium download is blocked from this machine (`ENOTFOUND cdn.playwright.dev`), so the local run used the installed **Microsoft Edge 158** (Chromium engine) through `PW_CHANNEL=msedge`. CI is configured to use Playwright's bundled Chromium, but **CI hasn't run yet** (nothing has been pushed). This is emulation, **not device testing**.
2. **Cookie refresh mode** is implemented and unit-tested with a fake transport only. It needs the backend to confirm it.
3. **Windows path case.** Next.js and ESLint fail if run from a lowercase `c:\` working folder (modules load twice). Run from `C:\`. CI (Linux) isn't affected.
4. **Auto sign-in in demo mode** stays until Batch 2 (FE-05.4). It's inside the mock-only dev tools, so it never runs in production. The production build shows the existing placeholder sign-in page, because FE-05 screens are Batch 2.
5. **Re-sign-in after expiry** accepts only the person already signed in on the phone. Switching people is Batch 2 (FE-04.5 / FE-05.4).
6. **Plan deviation:** the plan proposed an asynchronous `apiReady()` accessor with call-site changes. Instead `initApi()` runs once at start-up and `api()` stays synchronous. That achieves the same isolation with no changes to screens or the sync engine.

### Remaining defects after Batch 0

| Severity | Open |
|---|---|
| Critical | DEF-001 |
| High | DEF-003, DEF-005, DEF-006, DEF-007, DEF-008 (partly addressed) |
| Medium | DEF-004 (frontend part), DEF-010, DEF-011, DEF-013, DEF-014; DEF-015 (production decision pending) |
| Low | DEF-012 (frontend part), DEF-016, DEF-017, DEF-018, DEF-019, DEF-020 |
| Fixed in Batch 0 | DEF-009, DEF-021, DEF-022, DEF-023, DEF-015 (frontend part) |

---

## Batch 1: Sync correctness and mock fidelity (complete, 6 Dec 2026)

Mock sync is **not** server sync. Everything below was shown against the in-browser mock backend; the server-side checks are IT-01…IT-20 in the backend readiness report.

### Completion criteria (plan §6, Batch 1)

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Regression tests for DEF-003, 004, 010, 012 (frontend part), 016, 017 and 019 pass, and each fails on the code before the fix | ✅ **16** of the `tests/audit` tests failed on the Batch 0 code (`091a707`) and pass now, including at least one per defect | `remediation-evidence/batch-1/before-fix.txt`, `unit-tests.txt` |
| 2 | Audit tests moved into `tests/` without weakening assertions | ✅ `tests/audit/` (4 files). The original assertions are kept word for word. AUD-OFF-05 gained an *extra* assertion (`how === 'voided'`). The two still-open defects (AUD-RBAC-06 → DEF-005, AUD-ACC-FE07 → DEF-011) are kept as `it.fails`, so they stay visible and alert us when fixed | `tests/audit/*.test.ts` |
| 3 | The 67 original tests stay green | ✅ part of **115 passed + 2 expected failures** (117 in total) | `unit-tests.txt` |
| 4 | Sync screen shows the four item states in E2E | ✅ waiting, sending, sent and failed, each asserted in a browser test | `e2e.txt` (sync.demo tests 6, 8, 9) |
| 5 | Lint, typecheck, production build and Playwright pass | ✅ lint 0 problems; typecheck 0; both builds within budget and the guard passes; E2E **10 passed** (9 + 1 expected failure for DEF-024) | `lint.txt`, `typecheck.txt`, `build-*.txt`, `e2e.txt` |

### Defects fixed

| Defect | What was wrong | Fix | Regression tests | Before → after |
|---|---|---|---|---|
| **DEF-003** (High) | Undo deleted a sale that was already on its way to the server; the server kept it | New outbox status `sending`. The engine claims work **atomically** (one IndexedDB transaction: `pending` → `sending`) before each request. Undo deletes only an entry that never reached the server (`pending` or `rejected`); anything `sending` or `acked` gets a `sale_void`. The message says "Sale undone. The cancellation will be sent with your next sync." | AUD-OFF-05; E2E undo during a 3-second sync | Server stock 94 (sale kept) → 95 (sale + cancellation). The phone never says "removed" for a sale the server may have |
| **DEF-004** (Medium) | The mock let attendants resolve conflicts (adjust stock, void sales) | `MockServer.resolveConflict` refuses all three actions (accept / adjust / void) for attendants with 403, **inside the server**, so direct calls are blocked too | AUD-RBAC-05 (client), **05b (direct mock-service calls; nothing changes)**, 05c (owner and manager still allowed) | Attendant resolved → 403 |
| **DEF-010** (Medium) | A 401 on a queued catalogue change parked it as rejected | 401, session expiry and network errors put the claim back to `pending` | AUD-ENG-01 | `rejected` → `pending` |
| **DEF-012** frontend part (Low) | A wrong phone clock silently produced wrong dates | Every pull measures phone-vs-server time from `serverTime` (halfway through the round trip) and stores it. Over 5 minutes, an app-wide banner and a Sync-screen panel explain it in plain words and say how to fix it. The server-side rule is still a backend requirement | AUD-SYNC-02, 02b; E2E clock warning | No detection → warning shown and cleared |
| **DEF-016** (Low) | Demo deliveries dated later "today" overrode stock counts and expiry tests | Seeded event times are capped at "now − 1 min" (the random sequence is unchanged, so the demo stays deterministic) | AUD-SEED-01, **01b (clock fixed at 06:30, so it reproduces at any hour)**, 02 | 6 future deliveries at 06:30 → 0. AUD-OFF-06 now passes after sync too |
| **DEF-017** (Low) | A refused new product stayed visible on the phone | A refused `product.create` removes the product; "Try again" restores it; the Sync screen labels it "New product · name" (it used to be mislabelled "Purchase order saved") | AUD-ENG-02, 02b | Ghost product kept → removed and restorable |
| **DEF-019** (Low) | Stopping the sync loop left the `offline` listener attached | The handler is kept and removed on cleanup | AUD-ENG-03 | `offline` listeners 1 → 0 after stop |

### Duplicates: retries, reconnects and concurrent syncs

| Scenario | Test | Result |
|---|---|---|
| Offline sales survive a restart and sync exactly once | AUD-OFF-01 | ✅ |
| Crash after the server got it but before the phone recorded the answer | AUD-OFF-02 | ✅ stored once |
| Network fails mid-sync, then retries | AUD-OFF-03 | ✅ stays pending, then acked |
| Concurrent pushes in one page | AUD-OFF-04, **AUD-DUP-01** | ✅ stored once **and sent once** (3 concurrent pushes, 5 sales → 5 sends, no repeats) |
| Two tabs on the same phone syncing at once | **AUD-DUP-02** | ✅ each event sent once; stock moved once |
| Page crashes mid-send (stale claim) | **AUD-DUP-03**, **04b** | ✅ resent once. With the device sync lock held, resent at once |
| Another tab is mid-request | **AUD-DUP-04** | ✅ its claim isn't taken over |
| Deliveries and spoilage on a 50%-failing network, repeated reconnects | **AUD-DUP-05** | ✅ every movement stored exactly once (+104 kg) |
| "Sync now" pressed while a sync is already running | **AUD-DUP-06** | ✅ the latest sale is included |

### User attribution

| Check | Test | Result |
|---|---|---|
| Events keep the user, device and time they were created with, through network failure, retry and crash recovery | AUD-ATTR-01 (attendant's sales) | ✅ identical on the server |
| An undo is attributed to the person who undid it; the sale keeps its own author | AUD-ATTR-02 | ✅ |
| Changes queued by one person are never **sent under another person's sign-in** | Not in Batch 1 scope | ⏳ **Batch 2 (FE-04.5).** Today, a demo role switch with unsent changes still sends them under the new role (the E2E "failed" test relies on this as a stand-in). The events still carry their original `userId` |

### Files changed

| File | Change |
|---|---|
| `src/lib/db/local-db.ts` | Outbox status `sending`; `sendingSince` (value-only, no index change) |
| `src/lib/sync/engine.ts` | Atomic `claimNext`; `release`; `recoverStaleSending` (immediate while holding the device sync lock, otherwise 2 minutes); retryable vs refused errors (DEF-010); refused `product.create` removes the product (DEF-017); `syncNow` follow-up queueing; `cancelScheduledSync`; stops on expiry mid-cycle; clock measurement on pull; `offline` listener cleanup (DEF-019) |
| `src/lib/sync/clock.ts` (new) | Skew measurement, storage, plain-words message |
| `src/lib/sync/actions.ts` | `undoSale` (pending/rejected → removed; sending/acked → void); `undoMessage`; `retryRejected` restores a refused new product |
| `src/lib/hooks/index.ts` | `OutboxCounts` with `sending` and `waiting`; `useClockSkew` |
| `src/components/ClockSkewWarning.tsx` (new) | Banner and panel |
| `src/components/AppShell.tsx`, `src/components/SessionExpired.tsx` | Clock banner; counts use `waiting` |
| `src/app/sync/page.tsx` | Per-item states; clock panel; correct labels and names for product create/delete |
| `src/app/sale/page.tsx` | Undo messages say whether a cancellation will be sent |
| `src/lib/api/mock/server.ts` | `resolveConflict` role check (DEF-004); demo server clock offset on pull |
| `src/lib/api/mock/network.ts`, `src/lib/api/mock/dev-tools.tsx` | Demo-only `serverClockOffsetMs`; "Slow (3 s)" and "Phone clock 2 h fast" switches |
| `src/lib/api/mock/seed.ts` | Event times capped at now (DEF-016) |
| `tests/audit/helpers.ts`, `offline-sync.test.ts`, `roles.test.ts`, `engine-acceptance.test.ts` (new) | 19 audit tests moved (37 tests in total, counting `it.each` cases: 19 moved + 18 new) |
| `tests/auth.test.ts`, `catalogue.test.ts`, `products.test.ts`, `sync.test.ts`, `writeoff.test.ts` | `cancelScheduledSync()` in set-up only (stops a stray timer from a previous test firing into the next). No assertion changed |
| `e2e/sync.demo.spec.ts` (new) | Undo during slow sync, waiting / sending / sent / failed states, clock warning, DEF-024 expected failure |
| `docs/FRONTEND_PLAN.md`, `FRONTEND_REMEDIATION_PLAN.md`, `BACKEND_INTEGRATION_READINESS_REPORT.md`, this report | Updated with Batch 1 evidence |
| `docs/remediation-evidence/batch-1/` (new) | Command outputs; before-fix run |

No dependencies were added in Batch 1.

### Results

| Check | Result |
|---|---|
| Lint | 0 problems |
| Typecheck | 0 errors |
| Unit and integration | **115 passed + 2 expected failures** (DEF-005, DEF-011); stable over repeated runs |
| Production build | 1.283 MB; guard: no mock or dev markers; 0 of 10 mock strings (including the new demo-only clock/slow switches) |
| Demo build | 1.307 MB; control: mock markers present |
| Playwright | **10 passed**: 1 production + 8 demo + 1 expected failure (DEF-024) |

### Tests that could not run, and why

| Test | Why |
|---|---|
| Playwright on Playwright's bundled Chromium; the CI pipeline | The Chromium download is blocked from this machine (`ENOTFOUND cdn.playwright.dev`), so local runs used the installed Microsoft Edge 158. CI hasn't run because nothing has been pushed |
| Conflict resolution in the browser (owner resolves; attendant sees no buttons) | Needs a two-device conflict in the browser; scheduled for the Batch 6 two-device spec. Covered at the API level now (AUD-RBAC-05/05b/05c) |
| Anything against a real server (IT-01…IT-20) | No backend available |
| Before-fix run of AUD-DUP-04b | It was added after the before-fix run, to catch a regression that the first Batch 1 version introduced and fixed within this batch (a 2-minute wait after a page closed mid-send). It wasn't run against `091a707`, where the "sending" state didn't exist |
| AUD-OFF-02 on the old code | Fails only sometimes on the Batch 0 code (once in two before-fix runs), because of the "Sync now" timing problem this batch fixed. It passed in every run on the fixed code |

### New defect found: DEF-024 (High, open)

Offline, an in-app link to a screen whose page data (`<route>/index.txt`) was never fetched while online lands on **Home** instead of the screen. Probe from Home while offline: "Count stock" opened; "Record delivery" and "Products" ended at `/delivery/index.txt` and `/products/index.txt` and showed Home. Typing the address or opening the app directly on a screen still works (the HTML is precached).

- **Cause:** `scripts/postbuild.mjs` leaves `.txt` RSC payloads out of the service-worker precache.
- **Proposed fix:** precache them (about 17 small files) and match ignoring the query string.
- **Status:** not fixed in Batch 1 (outside the approved scope). The regression test is in the suite as an expected failure. FE-03 and FE-09 are held at IMPLEMENTED until it's fixed.

### Remaining defects after Batch 1

| Severity | Open |
|---|---|
| Critical | DEF-001 |
| High | DEF-005, DEF-006, DEF-007, DEF-008 (partly addressed), **DEF-024 (new)** |
| Medium | DEF-011, DEF-013, DEF-014; DEF-015 (production decision pending) |
| Low | DEF-012 (backend rule only), DEF-018, DEF-020 |
| Fixed in Batch 1 | DEF-003, DEF-004 (frontend/mock part; the backend must enforce too), DEF-010, DEF-012 (frontend part), DEF-016, DEF-017, DEF-019 |

---

## DEF-024 change: offline navigation and service-worker caching (complete, 6 Dec 2026)

A separate remediation change, approved after Batch 1 and done before Batch 2. Its scope is limited to offline navigation and service-worker caching.

### Why screens were unavailable offline (requirement 1)

1. **Route data wasn't precached.** For in-app links, Next.js fetches each screen's RSC payload, `<route>/index.txt` (14 files, 63 KB). `scripts/postbuild.mjs` excluded every `.txt` file from the precache list, so a screen whose link wasn't prefetched while online had no data offline.
2. **Failures were hidden.** The worker's catch-all handler returned *nothing* when both the cache and the network failed. Next.js then fell back to loading `…/index.txt` **as a page**, and the page fallback served the cached **Home** page for any unknown path. So the person landed on Home with no explanation.
3. **First-visit installs could leave permanent gaps.** Install ignores individual download failures (on purpose, for flaky 3G), but never retried them. If the connection dropped during the first install, files stayed missing until the next deploy.
4. **DEF-025 (High, found here).** The catch-all handler also cached **every** same-origin GET, API calls included when the API shares the app's origin, and served it cache-first, ignoring the query string and the `Authorization` header. One person's cached report or sync response could be served to another person on the same phone.

### What changed (requirements 2 and 3)

| File | Change |
|---|---|
| `scripts/postbuild.mjs` | Route payloads (`<route>/index.txt`) are added to the precache. `/offline.html` is picked up automatically |
| `public/sw.js` | One pure routing function, `routeFor()`, unit-tested. **Only the app shell is cached:** precached files of this build and immutable `/_next/static/` assets. RSC requests are served from the precache, ignoring the query string. A payload URL loaded as a page maps back to its page. Unknown pages offline get `/offline.html`, not a silent Home page. **API calls, any request with `Authorization`, writes, other origins and any other same-origin GET go straight to the network and are never stored.** Precache top-up on the first online page load the worker handles. Old caches are still deleted on every new version |
| `public/offline.html` (new) | Self-contained "This page isn't saved on this phone" page with a way back into the app |
| `tests/service-worker.test.ts` (new) | 18 unit tests on `routeFor` and `pageForPayload`: RSC routes, pages, shell files, and DEF-025 (API paths, authenticated, POST, other origin → network) |
| `e2e/offline-navigation.demo.spec.ts` (new), `e2e/helpers.ts` (new) | 9 browser tests, plus a shared readiness check (worker activated, controlling, all precache files stored) |
| `e2e/sync.demo.spec.ts` | The DEF-024 test changed from an expected failure to a normal test, and waits for offline readiness |
| `playwright.config.ts` | Optional `E2E_DEMO_DIR` to run the same specs against another build (used for the before-fix run) |

**Private data:** the precached files are build artifacts. Searching every precached page and payload for shop data, tokens, cost fields and the session key found **0** hits (`bundle-inspection.txt`). Business data stays in IndexedDB under the existing session rules (Batch 0) and the data-wipe rules due in Batch 2.

### Test evidence (requirements 4–7)

| # | Requirement | Test | Before fix (`c524bb8` build) | After fix |
|---|---|---|---|---|
| 4 | Each screen opened online, then offline, reached again by in-app link (12 screens) | E2E "after being opened online first" | ✗ failed at "Record a delivery" | ✅ |
| 4/2 | Each screen reached by in-app link offline **without ever being opened** | E2E "even if it was NEVER opened online" | ✗ failed at "Needs attention" (the first seven worked only because Next.js had prefetched their links) | ✅ |
| 5 | Direct navigation (typing an address) offline, all 12 screens | E2E | ✅ (HTML was already precached) | ✅ |
| 5 | Refresh while offline, including a product opened by id | E2E | ✅ | ✅ |
| 5 | Genuinely unknown page offline → offline page with a way back, not a silent Home page | E2E | ✗ (served Home) | ✅ |
| 5 | Unknown page online → normal 404, not the offline page | E2E | ✅ | ✅ |
| 2 | Interrupted first install heals on the next online page load | E2E (4 precache entries deleted, restored, then "Needs attention" opens offline) | ✗ | ✅ |
| 3 | After real use, every cached entry is an app-shell file; authenticated and API-looking same-origin requests aren't stored | E2E cache-contents test + 18 unit tests | ✗ (the old worker stored `/sw.js`, an ordinary non-shell response; a same-origin API response with status 200 would be stored the same way) | ✅ |
| 6 | Offline stock count started by in-app link, saved, synced | E2E | ✅ | ✅ |
| 6 | Offline sale → sync; undo during sync; waiting / sending / sent / failed; clock warning; expiry | Existing E2E (smoke + sync specs) | — | ✅ all still pass |
| 7 | Lint / typecheck / unit / production build / browser tests | Gates | — | ✅ lint 0; typecheck 0; **133 passed + 2 expected failures**; production 1.287 MB with guard passing; **19/19 browser tests in two consecutive runs** |

Evidence: `docs/remediation-evidence/def-024/` (`before-fix-e2e.txt`, `e2e-run1.txt`, `e2e-run2.txt`, `unit-tests.txt`, `build-*.txt`, `bundle-inspection.txt`, `lint.txt`, `typecheck.txt`).

### Findings during this change

| Item | Outcome |
|---|---|
| **DEF-025** (High): worker cached arbitrary same-origin GETs, including API responses | **Fixed** in this change (inside its service-worker scope) |
| **DEF-026** (Low, FE-13): after confirming a count, the "Count saved" screen can vanish straight away, because the active-count view unmounts when the session becomes "submitted". The toast and the "Earlier counts" list still confirm it | **Open, not fixed** (outside scope). The count test checks the toast and the list instead |
| A test-harness mistake (not a product defect): `page.waitForFunction` with an async check returned before the worker had installed, so early runs went offline mid-install | Fixed in the test helper (`expect.poll`). A real-outage probe (server killed) confirmed the timeline: on a very first visit, offline use starts once the install completes (about 1.7 s locally). That's expected, and on that first visit there was nothing cached to serve yet |

### Not run, and why

| Test | Why |
|---|---|
| Playwright's bundled Chromium; CI | Chromium download blocked here (`ENOTFOUND cdn.playwright.dev`); the local runs used Microsoft Edge 158. CI hasn't run (nothing pushed) |
| Real devices and real mobile networks | No devices (external check) |
| Real API on the same origin | No backend. The routing rules are unit-tested with API paths, and the cache-contents test probes same-origin requests |
| Unit tests against the old worker | The old `sw.js` had no routing function to test, so the before-fix evidence is the browser run against the old build |

---

## Batch 2: Authentication, onboarding, staff, shared phones, data isolation (complete, 6 Dec 2026)

Everything below ran against the in-browser **mock** backend. The auth, staff, invite and device-audit endpoints are **pending backend confirmation** (readiness report §2). The mock implements them so the screens can be built and tested; that's not evidence of a working server.

### Completion criteria (plan §6, Batch 2)

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Regression tests for account switching, cross-user data access, pending changes, sign-out, expired sessions and role restrictions pass | ✅ AUD-SHARE-01…10, AUD-ACCT-01…05, AUD-ROLE-01…03, AUD-ISO-01/02, AUD-RBAC-06 (body unchanged since the audit) and the form and pending-endpoint tests: **177 passed + 1 expected failure** (DEF-011, Batch 5) | `remediation-evidence/batch-2/unit-tests.txt` |
| 2 | No route renders app data while signed out | ✅ route guard; E2E "signed out → welcome" (demo) and the production smoke | `e2e-run1.txt`, `e2e-run2.txt` |
| 3 | In http mode the app never signs anyone in automatically | ✅ demo auto-sign-in removed. The production build has no demo sign-in or demo password (bundle inspection), and the production smoke lands on Welcome | `bundle-inspection.txt` |
| 4 | FE-05 local criterion: a new owner can complete set-up | ✅ E2E: welcome → you → shop → currency → own empty shop (no demo data) in about 5 s. **Timing with a real person ("< 2 min") stays external** | `e2e-run*.txt` |
| 5 | Lint, typecheck, unit, production build, browser tests | ✅ lint 0; typecheck 0; 177 + 1 expected failure; production 1.474 MB with guard passing; **27/27 browser tests in two consecutive runs** | all files in `batch-2/` |

### Your conditions and how each is met

| Condition | Implementation | Tests |
|---|---|---|
| **Identity isolation at the sync boundary.** Never send another person's queued changes | Every outbox entry records who made it (Dexie v2, old entries backfilled). `claimNext` only claims the signed-in person's entries; others are **held**. The mock server also refuses events whose author or shop differ from the sender (readiness A9) | AUD-SHARE-01/01b/09/10, AUD-ISO-02; E2E shared phone. **Before Batch 2:** Amaka's queued sale was sent while Ngozi was signed in (`before-fix.txt`) |
| **No cached data across people** | `ensureDataBelongsTo` wipes products, stock, batches, conflicts, suppliers, orders, users, every cache (cursor, reports, catalogue, clock, last sync) and the sale journal whenever the person, shop or role changes. It runs at sign-in, in the app shell before sync starts, **and before every pull**. The local view drops cost fields for roles that can't see cost, including held deliveries made by an owner | AUD-RBAC-06 (unchanged), AUD-SHARE-07 (costs, journal, report and catalogue caches gone), AUD-SHARE-08 (another shop's held changes invisible) |
| **Pending changes and audit records preserved** through sign-out and switching | The wipe never touches the outbox, the device audit trail or count sessions (counts are now shown per person). Sign-out with unsent changes is refused until the person chooses *keep* or *discard* | AUD-SHARE-02/03/06; E2E keep → another person → return |
| **Explicit, audited discard** | Shows counts and kinds, explains the consequences, needs a checkbox before "Throw away N changes". Records what was thrown away (type, product, quantity, unit, time; **no cost**) in the device `deviceAudit` table, and queues `audit.record` for the server under the person who discarded. Only owners and managers can discard someone else's changes | AUD-SHARE-04/04b/05; E2E discard (two-step; audit row present) |
| **Role restrictions in the mock service** | The mock decides who is calling and their **role from its own registry** (like a server reading the token), not from the phone's claim. Staff rules: attendants none; managers attendants only; nobody removes the owner or themselves. Removed people lose access at once (their next call ends the session) | AUD-ROLE-01/02/03. **Before Batch 2:** an attendant account claiming "owner" could read reports (`before-fix.txt`) |
| **Offline and service-worker protections not weakened** | All offline E2E (DEF-024 matrix, shell-only cache, offline sale and count) still pass. New public routes are precached. The precache top-up now runs on every online page load (see the findings below) | `e2e-run*.txt` |
| **Pending endpoints labelled** | New types live in the `PENDING BACKEND CONFIRMATION` section of `contract.ts` with `@pending` tags; `PENDING_ENDPOINTS` in `http-client.ts`. A test fails if any of them is missing from the readiness report or isn't marked Missing/Proposed there | `tests/pending-endpoints.test.ts` (10 checks) |
| **Expired sessions** | From the expiry banner, the same person resumes; someone else can sign in, and the first person's changes stay held | AUD-SHARE-09; E2E expiry (same person) and expiry → someone else |

### Screens added

| Route | Purpose | States handled |
|---|---|---|
| `/welcome/` | Create shop / sign in / join; demo sign-in buttons **in demo builds only** | — |
| `/signup/` | You (name, phone with country code, password twice) → shop name → currency (NGN, GHS, GBP, USD, EUR) | Per-step validation, phone in use, offline (last step needs internet), busy |
| `/login/` | Phone + password | Validation, wrong password, removed account, offline |
| `/join/` | 6-digit code + phone + password (name optional) | Validation, wrong or used code, expired code, offline |
| `/staff/` | Owner/manager: staff list, pending invites, invite (shows code and share text), remove or cancel | Loading, error, offline (read-only), not permitted |
| More | Account card, **Staff** link (owner/manager), **Sign out** | Sign-out sheet: nothing unsent / send now / keep / discard (two steps) |
| App-wide | Held-changes banner ("N changes from Amaka are waiting…"); owner/manager can throw them away (two steps) | — |

### Defects fixed

| Defect | Before → after | Regression test |
|---|---|---|
| **DEF-001** (Critical): no sign-in, onboarding or invites | Placeholder page / automatic owner sign-in → full flows | E2E account suite; AUD-ACCT-* |
| **DEF-005** (High): owner cost data stayed on a shared phone | 43 cost values left (audit) → 0 | AUD-RBAC-06 (body unchanged), AUD-SHARE-07 |
| DEF-015 (frontend part, rest pending a decision) | Sign-out now revokes the session (best effort, bounded) and wipes cached data | AUD-SHARE-03 |

### Found and fixed during Batch 2

| Finding | Fix | Test |
|---|---|---|
| **Sync pill counted other people's held changes as your own** ("1 waiting" for Tunde, for Ngozi's sale) | Counts and the Sync screen list show only the signed-in person's changes; others' are in the held-changes banner | E2E shared phone (pill "Synced" for Tunde) |
| **The DEF-024 precache top-up ran only once per worker lifetime**, so entries lost later stayed missing | It now runs (single flight) on every online page load and does nothing when nothing is missing | E2E "interrupted first install heals itself" (passes after sign-in navigations) |
| **Sign-out interrupted half-way** (app closed) could leave the person signed in with cached data wiped | The session ends first, then the wipe; any leftover data is caught by the ownership check at the next sign-in | E2E sign-out flows |

### Test fixtures corrected (no assertion changed)

The stricter mock server, which now checks the author and the shop of each event, refused four test fixtures that had been sending unrealistic events:
- `sync.test.ts`: sender id `'u'` → the real sender.
- `writeoff.test.ts`: the attendant is now actually signed in on the phone.
- `roles.test.ts` (AUD-RBAC-04): business id `'b'` → the real shop, and each person's sales are sent by that person.
- `e2e/smoke.demo.spec.ts`: password `demo` → `demo1234` (the mock checks passwords now).

The E2E "failed state" test used a role switch as a stand-in. That now correctly *holds* the change, so it uses a demo-only "refuse writes" switch instead.

### Files changed

| Area | Files |
|---|---|
| Contracts (pending) | `src/lib/api/contract.ts` (pending section, `audit.record` mutation), `src/lib/api/client.ts` (signup, logout, acceptInvite, listStaff, createInvite, revokeStaff; `getRole` deprecated), `src/lib/api/http-client.ts` (implementations, `PENDING_ENDPOINTS`) |
| Mock | `src/lib/api/mock/auth.ts` (new registry), `server.ts` (per-business servers, author/shop checks, audit records, registry-decided roles), `dev-tools.tsx` (demo sign-in buttons; role switch via sign-in; reset clears the registry), `network.ts` (`refuseWrites`) |
| Accounts and isolation | `src/lib/auth/account.ts` (new: signIn, signOut, unsent, held, discard), `src/lib/sync/isolation.ts` (new: ensureDataBelongsTo, wipe), `src/lib/auth/session.ts` (`manageStaff`), `src/lib/domain/auth.ts` (new: form rules) |
| Sync | `src/lib/db/local-db.ts` (v2: outbox `userId`/`businessId`, `deviceAudit`), `src/lib/sync/actions.ts` (owner on every entry), `engine.ts` (claim only own; ownership check before pull), `local-stock.ts` (shop scope; cost dropped for non-cost roles) |
| UI | `src/app/welcome`, `signup`, `login`, `join`, `staff` (new); `src/components/SharedPhone.tsx` (new); `AppShell.tsx` (guard, ownership before sync, public layout, held banner); `SessionExpired.tsx` (switching person); `more/page.tsx`; `count/page.tsx` (per-person counts); `sync/page.tsx` (own changes only; audit label) |
| Service worker | `public/sw.js` (top-up on every online page load) |
| Tests | `tests/audit/account-helpers.ts`, `accounts.test.ts`, `shared-phone.test.ts`, `tests/auth-forms.test.ts`, `tests/pending-endpoints.test.ts` (new); fixture corrections listed above. E2E: `e2e/account.demo.spec.ts` (new, 8 tests), `helpers.ts` (`signInDemo`), sign-in `beforeEach` in the demo specs, updated production smoke |

No dependencies were added.

### Results

| Check | Result |
|---|---|
| Lint / typecheck | 0 / 0 |
| Unit and integration | **177 passed + 1 expected failure** (was 133 + 2; AUD-RBAC-06 moved from expected failure to passing) |
| Production build | 1.474 MB (new screens); no mock or demo strings, including the demo password and mock registry; precached files contain no business data or secrets |
| Demo build | 1.530 MB; control markers present |
| Browser tests | **27/27 in two consecutive runs** (1 production + 26 demo: 8 new account tests and 18 earlier ones, updated to sign in first) |
| Before-fix | On `34d874a`, a held sale was sent under another person, and an attendant account claiming "owner" read reports. Both fail as expected (`before-fix.txt`) |

### Tests that could not run, and why

| Test | Why |
|---|---|
| Playwright's bundled Chromium; CI | Download blocked here (`ENOTFOUND cdn.playwright.dev`); runs used the installed Microsoft Edge 158. CI hasn't run (nothing pushed) |
| Any real auth, staff or invite API; HttpOnly-cookie refresh; logout revocation on a server | No backend; the endpoints are pending confirmation (readiness report §2, §4) |
| Timed onboarding with real people ("< 2 min"); real devices | External checks |
| Before-fix runs of the new account and shared-phone tests themselves | They exercise features that didn't exist before Batch 2 (sign-in, sign-out, held changes). The two core defects were reproduced on the old code with equivalent tests instead (`before-fix-batch2.audit.ts`) |
| Full attendant audit of every screen | Planned for Batch 6 (FE-10.3); Batch 2 covers navigation, staff and delivery cost |

### Remaining defects after Batch 2

| Severity | Open |
|---|---|
| Critical | — |
| High | DEF-006, DEF-007, DEF-008 (partly addressed) |
| Medium | DEF-011, DEF-013, DEF-014; DEF-015 (production storage decision) |
| Low | DEF-012 (backend rule only), DEF-018, DEF-020, DEF-026 |
| Fixed in Batch 2 | DEF-001, DEF-005, DEF-015 (frontend part: revoke and wipe on sign-out) |

---

## Batch 3: Push permission, subscription and alerts centre (complete, 7 Dec 2026)

Everything below ran against the in-browser **mock** backend, with the browser's push API **stubbed** in the E2E tests. No push was sent or received. `POST` and `DELETE /push/subscriptions` and the VAPID key are **pending backend confirmation** (readiness report §2 rows 20–22, §4.2). Real delivery on Android Chrome is external (IT-17).

### Completion criteria (plan §6, Batch 3)

| # | Criterion | Result | Evidence |
|---|---|---|---|
| 1 | Unit tests for the permission state machine and the alerts source choice | ✅ AUD-PUSH-01…11 (with 04b, 07b, 07c, 09b), AUD-ALRT-01…06 (with 02b), service-worker push tests | `remediation-evidence/batch-3/unit-tests.txt` |
| 2 | E2E: the alerts centre online and offline | ✅ "current" online, "saved on this phone" offline with the last check time, "current" again when back online; bell count until the centre is opened | `e2e-run1.txt`, `e2e-run2.txt` |
| 3 | E2E: permission granted with `pushManager` stubbed sends the subscription to the (mock) API | ✅ one tap asks, subscribes once (even when tapped repeatedly) and registers with the shop; dismissed, denied, unsupported; preferences and turning off | `e2e-run*.txt` |
| 4 | Lint, typecheck, unit, production build, browser tests | ✅ lint 0; typecheck 0; **209 passed + 1 expected failure** (DEF-011, Batch 5); production 1.500 MB with guard passing; **36/36 in two consecutive runs** on the final code | all files in `batch-3/` |

### Your requirements and how each is met

| # | Requirement | Implementation | Tests |
|---|---|---|---|
| 1 | Explain first; never ask for permission on page load | The settings card explains what notifications are for. The browser is asked only when the person taps "Turn on"; reading the state never asks | AUD-PUSH-02; E2E "explains first and never asks the browser on page load" |
| 2 | Granted, denied, dismissed and unsupported states | States: on / off / blocked (denied, with how to undo it) / dismissed note / unsupported / install-needed (iOS) / not set up (no key) | AUD-PUSH-01, 03, 04, 04b; E2E granted, dismissed + denied, unsupported |
| 3 | Manage preferences and turn notifications off | Choose alert kinds (sent to the shop); choosing none turns notifications off; "Turn off" cancels the browser subscription at once and tells the shop now, or later when back online | AUD-PUSH-06, 07, 07b; E2E "preferences and turning off" |
| 4 | Alerts centre offline, clearly marked cached or current | "Current" when the shop answered; "saved on this phone" offline with the last check time; "checking" while asking; "current" again after reconnecting | AUD-ALRT-02, 02b, 03; E2E "online current; offline saved; back online current" |
| 5 | Duplicate notifications and repeated subscription attempts | Turning on is single-flight: repeated or simultaneous taps make one browser subscription and one shop record. The mock upserts by endpoint. The service worker tags each notification by alert id, so a repeat replaces instead of stacking | AUD-PUSH-05, 10; service-worker "repeated push … same tag"; E2E "subscribes once (even when tapped repeatedly)" |
| 6 | Identity, shop membership and roles; never another person's or shop's alerts | Read marks and the alerts cache belong to the person and are wiped on switching. Each shop's alerts come from its own (mock) server. Push is released on sign-out and switching; queued cleanup is never sent as someone else. The service worker shows details only for the signed-in person **and** shop. Attendants get stock alerts, never cost | AUD-ALRT-04, 05, 06; AUD-PUSH-08, 09, 09b, 10, 11; service-worker "details only for the person and shop signed in"; E2E isolation (2 tests) |
| 7 | Push endpoints and contracts marked pending | `PushSubscriptionRequest`, `PushUnsubscribeRequest`, `PushPayload` are `@pending` in `contract.ts`; the endpoints are in `PENDING_ENDPOINTS`; readiness report rows 20–22 say **Missing** and §4.2 lists P1–P8 to confirm | `tests/pending-endpoints.test.ts` |
| 8 | No simulated delivery reported as real | The E2E tests stub the browser's `PushManager`; nothing sends or receives a push. The demo VAPID key isn't connected to any push server, and the production build has no key | — (see the split below) |

### Verified locally vs. needs a real backend

| Verified locally (unit + E2E against the mock, stubbed push API) | Needs a real backend or device (not claimed) |
|---|---|
| Permission flow and every state; subscribe, unsubscribe, preferences, repeated attempts | A push actually arriving on Android Chrome (IT-17, BE-18) |
| The subscription is sent to `POST /push/subscriptions` **on the mock** and removed with `DELETE` | The real endpoints, their payloads and the real VAPID key (rows 20–22, pending) |
| Alerts centre online, offline and after reconnecting; bell count | "At most one push per item per day" on the server (P3) |
| Release on sign-out and switching; shop and person isolation; no cost for attendants | Server deleting dead endpoints (404/410, P5) |
| Service-worker display rules (identity check, tag by alert id), unit-tested as a pure function | iOS installed-PWA push; behaviour across browsers |
| Existing sign-in, offline navigation, sales and sync E2E tests: all pass in both runs (36/36) | — |

### Subtasks

| Subtask | What was built | Tests |
|---|---|---|
| FE-15.1 Alerts centre (`/alerts/`) | Online: the shop's current alerts, labelled "current". Offline: the list saved on this phone, updated for this phone's own unsent changes with the same alert rules, labelled "saved on this phone" with the last check time. While the shop is being asked, the saved list shows at once, labelled "checking". Read marks are kept per person. A bell in the top bar shows the unread count, worked out on the phone so it works offline. Loading, empty, error and offline states | AUD-ALRT-01…06, 02b; E2E alerts centre (2 tests) |
| FE-15.2 Notification settings (alerts centre and More → Alerts & notifications) | Explains first and asks the browser for permission only when the person taps. States: **unsupported**, **install-needed** (iOS when not installed), **not set up** (no VAPID key), **blocked** (with how to undo it), **off**, **on**. Dismissing the prompt shows a plain note. Alert kinds can be chosen, and choosing none turns notifications off. Turning on and off is single-flight; subscribing gives up after 20 s with a plain message. Push is released on sign-out and when someone else signs in; a server removal that fails offline is retried later, only as the same person | AUD-PUSH-01…11, 04b, 07b, 07c, 09b; E2E permission and subscription (5 tests) |
| FE-15.3 Service worker | `notificationFor` shows details only when the push is for the person **and** shop signed in on this phone (ids kept in IndexedDB `afroinv-sw`, no names or tokens); otherwise a generic "open the app" notice with no product names. The tag is the alert id, so a repeated push replaces the earlier notification instead of stacking. A tap focuses the open app on `/alerts/`, or opens it | `tests/service-worker.test.ts` (push block) |
| Shared alert rules (FE-14) | `computeAlerts` in `src/lib/domain/alerts.ts` is now the one rule set, used by both the mock server and the phone, so the lists match by construction | AUD-ALRT-01, AUD-ACC-FE14 |
| Identity and shop isolation | Signing out turns the owner's notifications off. An attendant who signs in next starts with them off and sees only their own unread marks. A new shop sees none of the demo shop's alerts. Attendants get stock alerts but never cost | AUD-ALRT-04/05/06, AUD-PUSH-08/09/09b/10/11; E2E isolation (2 tests) |

### Defects fixed

| Defect | Before → after | Regression test |
|---|---|---|
| **DEF-006** (High): no push subscription or alerts centre | No `/alerts/` route, no permission flow, no service-worker push handling → FE-15.1–15.3 above | AUD-ALRT-*, AUD-PUSH-*, service-worker push tests, E2E alerts suite (9 tests). A before-fix run isn't meaningful: the screens, functions and routes didn't exist at `20c81be` |

### Found and fixed during Batch 3

| Finding | Fix | Test |
|---|---|---|
| **The sync pill said "Sending N" when nothing was being sent** (code from before Batch 3). While syncing, N counted changes that were only queued or already sent and waiting for confirmation, for example "Sending 2" during a pull | The pill says "Sending N" only for changes actually being sent, and "Syncing" otherwise. The wording rules moved into a pure function, `syncPillState` (`src/lib/sync/pill.ts`), so they can be unit-tested; the component keeps only colours and icons | **AUD-PILL-01** fails on `20c81be` with the old rule (`Sending 2…` instead of `Syncing…`) and passes now; AUD-PILL-02 guards the other states (`before-fix-pill.txt`) |
| Reading the notification state waited for the service worker to finish installing | The state is read from the current registration without waiting for the worker | No dedicated test; the E2E permission tests pass with it |
| The settings card could show an older state when two reads overlapped | Only the latest read is applied | No dedicated test; the E2E permission tests pass with it |
| The alerts list waited for the network before showing anything | The saved list shows at once, labelled "checking", and is replaced when the shop answers | AUD-ALRT-02b |

These last three were in Batch 3's own new code, so there is no earlier commit to run a before-fix test against.

### Test changes (no assertion weakened)

| Test | Change | Why |
|---|---|---|
| `e2e/account.demo.spec.ts` (2 shared-phone tests), `e2e/sync.demo.spec.ts` ("waiting" test) | Wait until the app is ready offline (`waitOfflineReady`) before going offline | The next page is loaded offline; without the wait, a test could go offline before the service worker had finished caching |
| `e2e/sync.demo.spec.ts` ("failed" test) | Waits for the save to finish (back on Products) before opening Sync; `'failed'` now matches the state badge exactly | The test could leave the page before the save was queued. The exact match targets the state badge rather than any text containing "failed": stricter, not weaker |

### Files changed

| Area | Files |
|---|---|
| Contracts (pending) | `src/lib/api/contract.ts` (`PushSubscriptionRequest`, `PushUnsubscribeRequest`, `PushPayload`), `client.ts` (`subscribePush`, `unsubscribePush`), `http-client.ts` (implementations, added to `PENDING_ENDPOINTS`) |
| Mock | `src/lib/api/mock/auth.ts` (push subscriptions in the registry: upsert by endpoint, removed with the person), `server.ts` (alerts via `computeAlerts`; push calls) |
| Alerts and push | `src/lib/domain/alerts.ts`, `src/lib/alerts/alerts.ts`, `src/lib/push/push.ts`, `src/lib/push/sw-identity.ts` (all new); `src/lib/auth/account.ts` (release push on sign-out and switching) |
| Sync | `src/lib/sync/pill.ts` (new: pill wording rules) |
| UI | `src/app/alerts/page.tsx`, `src/components/NotificationSettings.tsx` (new); `AppShell.tsx` (bell, service-worker identity, cleanup retry, pill); `more/page.tsx` (link); `icons.tsx` (bell) |
| Service worker | `public/sw.js` (push and notification-click handlers) |
| Build | `scripts/build.mjs`: demo builds get a demo VAPID **public** key, not connected to any push server; production warns when no key is set and shows "not set up for this shop yet" |
| Tests | `tests/audit/alerts.test.ts`, `tests/audit/push.test.ts`, `tests/sync-pill.test.ts` (new); `tests/service-worker.test.ts` (push block); `e2e/alerts.demo.spec.ts` (new, 9 tests); the E2E changes above |
| Docs | `FRONTEND_PLAN.md` (tracker), `BACKEND_INTEGRATION_READINESS_REPORT.md` (rows 20–22, §4.2 P1–P8, IT-17, IT-23, change log), this report, plan §9 |

No dependencies were added.

### Results

| Check | Result |
|---|---|
| Lint / typecheck | 0 / 0 |
| Unit and integration | **209 passed + 1 expected failure** (was 177 + 1) |
| Production build | 1.500 MB. No mock or demo strings, including the demo VAPID key and the mock push store. Push code is present but has no key, so it shows "not set up yet". Precached pages and payloads contain no business data or secrets. `/alerts/` is precached |
| Demo build | 1.543 MB; control markers present, including the demo VAPID key |
| Browser tests | **36/36 in two consecutive runs** on the final code (1 production + 35 demo, of which 9 are new alerts tests) |
| Before-fix | AUD-PILL-01 fails on `20c81be` as expected (`before-fix-pill.txt`) |

Sizes use 1 MB = 1,048,576 bytes, the unit the build guard reports.

### Tests that could not run, and why

| Test | Why |
|---|---|
| Real push delivery: a low-stock push arriving on Android Chrome, at most one per item per day | Needs BE-18 and a push service. The E2E tests stub `PushManager` (IT-17, external) |
| Real `POST`/`DELETE /push/subscriptions`; the real VAPID key | No backend; the endpoints are pending (readiness report §2 rows 20–22) |
| iOS installed-PWA push; behaviour across browsers | No devices here. Headless and desktop Edge can't receive real pushes |
| Playwright's bundled Chromium; CI | Download blocked (`ENOTFOUND cdn.playwright.dev`); runs used the installed Microsoft Edge 158. CI hasn't run (nothing pushed) |

### Residual risk: an intermittent E2E failure

> **Superseded by the [review follow-up](#batch-3-review-follow-up-7-dec-2026):** reproduced (6 of 12 full runs, retries off) and traced to one cause, DEF-027 (service-worker `clients.claim()` race). The text below is kept as written at the time.

During Batch 3 development, about one test per full suite run failed, a different test each time. None of them failed when repeated on their own (6/6, 8/8, 10/10 and 30/30 runs). The root cause is **unknown**. An earlier note blamed CPU load; that was not shown and has been withdrawn. The two recorded runs above passed in full. This is not hidden with retries: local runs use `retries: 0`. CI is configured with `retries: 1`, which could mask it there. It's carried into Batch 6 (FE-21) for investigation.

### Remaining defects after Batch 3

| Severity | Open |
|---|---|
| Critical | — |
| High | DEF-007 (Batch 4), DEF-008 (partly addressed; Batch 6) |
| Medium | DEF-011, DEF-013, DEF-014 (Batch 5); DEF-015 (production storage decision) |
| Low | DEF-012 (backend rule only), DEF-018, DEF-020 (Batch 5), DEF-026 |
| Fixed in Batch 3 | DEF-006 |

---

## Batch 3 review follow-up (7 Dec 2026)

Requested after the Batch 3 review: dedicated regression tests for two Batch 3 fixes, an investigation of the intermittent E2E failure, and a full re-run. **No application code changed in this follow-up.** Only tests, the E2E readiness helper's diagnostics and documents changed. Batch 4 hasn't started. Evidence is in `remediation-evidence/batch-3-followup/`.

### 1. Push-state read no longer waits for the service worker: regression tests

| Test | Level | What it does | Before the fix | After |
|---|---|---|---|---|
| **AUD-PUSH-12** | Unit, real browser adapter | Browser globals stubbed so that `navigator.serviceWorker.ready` never settles and there is no registration yet (first visit, worker installing). Reading the state must finish within 1 s and give "off" | ❌ timed out | ✅ |
| **AUD-PUSH-12b** | Unit, real browser adapter | A registration exists but `ready` is still pending; an existing subscription must still be read at once | ❌ timed out | ✅ |
| **E2E "service worker not installed yet"** (`alerts.demo.spec.ts`) | Browser | The context blocks service workers (Playwright `serviceWorkers: 'block'`), so none ever installs. The card must show "off" and the explanation; the test also checks there really is no registration | ❌ card never rendered (`element(s) not found`) | ✅ |

### 2. Settings card applies only the latest read: regression test

| Test | Level | What it does | Before the fix | After |
|---|---|---|---|---|
| **E2E "a slow state read that started before turning on cannot land afterwards"** (`alerts.demo.spec.ts`) | Browser | The push stub can delay a state read and returns what the phone had when the read **started**. A tap that's dismissed starts a slow (15 s) read of "not subscribed"; a second tap turns notifications on. The test checks that the slow read was still in flight when "on" appeared, waits for it to land, then checks that the card still says "on" | ❌ `Expected "on", Received "off"` at the final check, after the stale read landed | ✅ |

**About the before-fix runs.** Neither old version was ever committed, so each was **reconstructed** from the fix it replaced, on top of `205df0a`, one fix at a time:
- push read: `getSubscription` awaits `navigator.serviceWorker.ready`;
- settings card: every read is applied, whatever order it finishes in.

The exact diffs are at the top of `before-fix-push-read.txt` and `before-fix-latest-read.txt`. The E2E before-fix runs used demo builds of the reconstructed code (`E2E_DEMO_DIR`). The stub change behind the slow-read test (an optional delay) defaults to off, so the other tests are unaffected.

### 3. Intermittent E2E failure: investigation

**Logs available from Batch 3.** Only two earlier runs with failures survive, as summary lines; their full logs and traces were overwritten:
- **6 Dec 23:27:** one failure, "explains first and never asks the browser on page load", where `toHaveAttribute` failed after 44.9 s.
- **7 Dec 09:32:** 8 failures over 14.7 minutes. That's the run that overlapped another E2E run and was invalidated, so it isn't counted.

No other failing run was preserved. The Batch 3 statement "about one test per full run, a different test each time" therefore can't be checked against logs.

**Reproduction.** Twelve complete suite runs, one after the other, with retries off (`--retries=0`), each keeping its own traces:

| Runs | Helper | Result |
|---|---|---|
| `e2e-run1…8` | Unchanged | 4 of 8 runs had **one** failure each, all different tests: `offline-navigation` ×2, `alerts` ×2. Runs 3–6 passed 38/38 |
| `diag-run1…4` | Reports the worker's exact state | 2 of 4 runs had one failure each (`offline-navigation` ×2); runs 3–4 passed 38/38 |

**All six failures are the same failure.** Every one is the readiness helper (`waitOfflineReady`) timing out after 30 s, in different tests. The diagnostic runs show the state precisely: `registration yes; installing -; waiting -; active activated; page controlled no`. The worker is installed and **activated**, but the page isn't **controlled** by it. The trace of run 1 shows that all 91 precache files downloaded with status 200 within 2 s, so the install did not stall.

**Root cause, reproduced deterministically** (`race-experiment.txt`). The failing tests sign in and then load `/` while the worker is still installing. If that page load starts before the worker activates but its document is created after the worker's `clients.claim()`, the claim misses it. The page then stays **uncontrolled for its whole life**, and nothing claims it again. A throwaway spec delayed the `/` response by 6 s so the load spans activation: **3/3 uncontrolled**. A control that loads `/` after activation: **3/3 controlled**. The throwaway spec was not kept in `e2e/`; its source is in the evidence file.

**It's in the app, not only the tests.** Any tab whose page load overlaps the first activation stays uncontrolled until the next full page load. In that tab, requests (including in-app navigation data) aren't served from the worker's cache. Whether offline use in such a tab still recovers through Next.js's fallback to a full navigation **hasn't been tested**. Recorded as a new open defect:

| Defect | Severity (proposed) | Task | Status |
|---|---|---|---|
| **DEF-027**: a page loaded while the service worker is first activating can stay uncontrolled until the next full load (`clients.claim()` race). Causes about one E2E failure in every two full runs | **Medium (proposed; for your decision).** If you rate it High, FE-03 and FE-09 go back to IMPLEMENTED under the status rules | FE-03 (service worker); affects FE-21 reliability | **Open, not fixed.** Out of scope for this follow-up |

**Proposed fix (not implemented; needs approval):**
- When the app loads and finds an active worker but no controller, it asks the worker to claim it (a `postMessage` to the worker, which calls `clients.claim()`).
- The experiment above becomes the regression test: it fails now and should pass after the fix.
- The E2E helper should **not** be changed to reload or retry around this, because that would hide the defect.

**The 6 Dec 23:27 failure is not explained by DEF-027.** In the DEF-027 state the worker is active, so `ready` settles and the old push read would not have hung. That failure's symptom, a settings card that never rendered, matches the push-read bug that the new tests above now cover. Without the original log, its cause can't be established further.

### 4. Retries

Every run above used `--retries=0`; **no retry results exist and none are counted**. A failed run is reported as failed. CI's configured `retries: 1` would likely turn most DEF-027 failures into passes, so CI retries must not be read as evidence that this is resolved.

### 5. Full re-run (final code)

| Check | Result |
|---|---|
| Lint / typecheck | 0 / 0 |
| Unit and integration | **211 passed + 1 expected failure** (DEF-011; was 209 + 1; +AUD-PUSH-12, 12b) |
| Production build | 1.500 MB, guard passing; bundle inspection identical to Batch 3 |
| Demo build | 1.543 MB; control markers present |
| Browser suite (38 tests: 36 + 2 new) | **Retries off: 6 of 12 complete runs passed 38/38; 6 runs had exactly one failure each, all DEF-027.** No other test failed in any run. The two new browser regression tests passed in all 12 runs |

Two consecutive clean runs, as reported for earlier batches, would not be meaningful evidence here: with DEF-027 open, about half of all full runs fail on the readiness wait.

### Files changed

| File | Change |
|---|---|
| `tests/audit/push.test.ts` | AUD-PUSH-12, 12b |
| `e2e/alerts.demo.spec.ts` | Push stub: optional delayed reads (off by default). Two new tests (above) |
| `e2e/helpers.ts` | `waitOfflineReady` reports *which* part is missing (registration, installing, waiting, active, page controlled). Same condition and timeout; diagnostic text only |
| Docs | This section; the tracker (`FRONTEND_PLAN.md`); plan §9 |

### Remaining defects after the follow-up

As after Batch 3, plus **DEF-027** (Medium, proposed; open).

---

## Merge with `origin/main` (7 Dec 2026)

A `git pull` (with `pull.rebase=true`) began rebasing the 8 local commits (audit record, Batches 0–3 and the follow-up) onto two commits from Chris on `origin/main`. It stopped with conflicts on commit 2 of 8. With the owner's agreement, the rebase was **aborted**, so no work was lost and all commit IDs cited in this report stay valid, and `origin/main` was **merged once**.

### What came in

| Commit | Content |
|---|---|
| `e310c82` | First connection to the **real Nest.js backend**: login / register (operator registration code) / accept-invite, then `GET /me` with permissions; single-use refresh; phone numbers normalised to E.164; AuthScreen (sign in, join, new business, password reset); Staff & invites screen (deactivate, role change, reset codes); permissions from the backend **D-012** matrix; **desktop layout** (sidebar, desktop top bar, redesigned Home, Products, Reports, Attention); an opt-in real-backend test |
| `1b2b670` | Production builds use the real API unless `NEXT_PUBLIC_API_MODE=mock`; a production build without `NEXT_PUBLIC_API_URL` shows "not connected"; a demo session left in the browser is discarded on start |

### Owner's decisions and how each was applied

| Decision | Applied as |
|---|---|
| Abort the rebase, merge once | `git rebase --abort`, then `git merge --no-ff origin/main` |
| Where the two sides conflict, **ours for safety, Chris's for the API** | Kept: memory-only access token and the refresh-store adapter; bounded single-flight renewal; shared-phone isolation (unsent changes are **never** wiped; Chris's `startSession`, which deleted the whole local database, including the outbox, on a change of shop, was not taken); mock isolation and the build guard; the sign-out sheet instead of `confirm()`. Taken from Chris: the real endpoint shapes (`RegisterInput`, `AcceptInviteInput`, `StaffMember`, `StaffInvite`, tokens + `/me`), the D-012 permissions (kept in the saved profile, which holds no secrets), phone normalisation, 429 handling, error details, the "not connected" screen and his API-mode rule (written inline so the mock still can't reach production), the desktop layout |
| Sign-in UI: **Chris's AuthScreen** | AuthScreen renders on the existing public routes (`/welcome/` and `/login/` open "Sign in", `/join/`, `/signup/` "New business"), so the route guard, offline precache and demo-only sign-in buttons keep working. It now calls `api()` (mock or real) and signs in through `signIn()`, so the shared-phone rules apply. The Batch 2 sign-up/sign-in/join forms were removed |

Also decided during the merge, under "ours for safety, his for the API":
- **Staff screen:** Chris's (deactivate, role change, reset codes), connected to `api()` so it also works on the mock.
- **Mock backend:** now uses the **real API shapes**:
  - login with email or phone;
  - register with a registration code (the mock accepts any non-empty code and says so);
  - accept-invite by code plus email or phone (invites are no longer tied to a phone number);
  - reset codes, deactivate/reactivate, and role changes (owner only);
  - D-012: it refuses attendant deliveries and count confirmations.

### Found during the merge (not fixed; for decision)

| Defect | Severity | Detail |
|---|---|---|
| **DEF-028** | **High (proposed)** | An attendant's stock count can never be confirmed. Under D-012 only owners and managers confirm counts, and Chris's count screen tells the attendant to ask one to "sign in here and confirm it". But since Batch 2 counts are kept **per person**, so the owner or manager who signs in on that phone doesn't see the attendant's count. Each rule is reasonable on its own; together they block attendant counts. A product decision is needed on who may see and confirm another person's count |
| Role changes apply at the next sign-in | Note (readiness report §3) | `POST /auth/refresh` returns tokens only, so after the owner changes someone's role, the phone keeps the old role and permissions until that person signs in again. The server still enforces the new role. Same behaviour in Chris's client |

### Tests changed (assertions kept or made stricter; none removed without replacement)

- **Accounts (unit):** AUD-ACCT-01…05 and AUD-ROLE-01…03 rewritten for the real shapes. Two are new:
  - **AUD-ACCT-06:** a reset code sets a new password, once.
  - **AUD-ROLE-04:** D-012 on the phone and the mock server.
- **Form rules (unit):** reduced to the phone rules; Chris's `toInternationalPhone` moved to `src/lib/domain/auth.ts` and is now tested.
- **Renewal tests:** the refresh stubs return the backend's token pair instead of a whole Session; assertions unchanged.
- **Pending endpoints:** auth and staff endpoints are no longer pending, and the readiness report marks them "Built against the backend" (rows 1–8, 28, 29), never "Confirmed".
- **E2E account suite:** rewritten for AuthScreen and the new staff screen, plus a new "deactivated person can't sign in" test. The production smoke test now checks AuthScreen.
- **E2E locators** adjusted for the desktop redesign: Home's spoilage link is now "Throw away"; product rows are buttons; Products is reached through More on mobile; shop names are matched on visible text. The desktop copies of the sync pill and alerts bell got their own test ids.
- **Chris's opt-in backend test** (`tests/http-backend.test.ts`) was adapted to the memory-only token model. It is **skipped** unless `E2E_API_URL` and `E2E_REGISTRATION_CODE` are set, and **was not run**: there is no backend here.

### Results

Evidence: `remediation-evidence/merge-origin-main/`.

| Check | Result |
|---|---|
| Lint / typecheck | 0 / 0 |
| Unit and integration | **209 passed + 1 expected failure** (DEF-011) **+ 1 skipped** (the opt-in real-backend test) |
| Production build | Built with a placeholder `NEXT_PUBLIC_API_URL` on the reserved `.invalid` domain (otherwise it shows "not connected"). Guard passes: no mock code or demo data |
| Demo build | Guard control markers present |
| Browser suite | **39 tests**; see `e2e-run1.txt`. The **12-run requirement belongs to the DEF-027 fix** that follows this merge, not to the merge itself |

### Not verified

- Any call against the real backend. The shapes come from Chris's working connection, but this repository has not run them against a server.
- The "not connected" screen in a browser (it would need a production build without an API address).
- The desktop layout at desktop widths. The E2E suite uses a phone viewport (Pixel 5).

---

## DEF-027 fix: service-worker control recovery (complete, 7 Dec 2026)

Approved as a separate change before Batch 4. The owner rated DEF-027 **High** (first-visit service-worker control, and possibly offline use). Evidence: `remediation-evidence/def-027/`.

### The defect

A page whose load starts before the app's service worker activates, but whose document is created after the worker's `clients.claim()`, is missed by that claim. It stays **uncontrolled for its whole life**: no offline cache in that tab until it is reloaded. This was the single cause of the intermittent E2E failures (see the Batch 3 review follow-up).

### The fix (your conditions)

| # | Condition | How it is met |
|---|---|---|
| 1 | Detect an active worker with an uncontrolled page | `ensureControlled()` (`src/lib/sw/control.ts`), called by the app shell after registration: does nothing if the page is controlled or service workers aren't supported |
| 2 | Ask the active worker to claim the page | It posts `{ type: 'claim' }` to the activated worker; `public/sw.js` answers with `clients.claim()` (idempotent) |
| 3 | Handle activation and registration races safely | Waits for `ready` (at most 30 s) and then for the worker's `'activated'` state (at most 10 s). If the page became controlled meanwhile, no request is sent. If `ready` times out, that is safe: the page then exists before activation, so the worker's own claim covers it |
| 4 | No infinite attempts, reload loops or duplicate recovery | Single flight per page; at most **3** claim requests, each waiting at most 3 s for `controllerchange`; the outcome is final for the page; **no code path reloads** |
| 5 | Don't change the E2E helper to retry, reload or hide the defect | `e2e/helpers.ts` is unchanged by this fix (its only change, in the follow-up, was diagnostic text). It still fails if a page is not controlled |

### Regression tests

| Test | What it shows | Before the fix | After |
|---|---|---|---|
| **E2E "a page load that spans the first activation…"** | The original reproduction: the `/` load is delayed 6 s so it spans activation. The page becomes controlled **without a reload** (same document, no extra load event), with **one** claim request. Then, in that same tab, cached assets are served offline and in-app navigation to screens never opened in that tab works offline | ❌ `controlled: false` (`before-fix-e2e.txt`, against a demo build of `c70ec82`) | ✅ |
| E2E "first installation without the race" | The worker's own claim covers the page; **no** claim request | — | ✅ |
| E2E "later visits and already-controlled tabs" | Reload and a second tab are controlled at once; **no** claim request | — | ✅ |
| Interrupted installation | The existing "interrupted first install heals itself" test (offline-navigation) still passes; it needs a controlled page | — | ✅ |
| **AUD-CTRL-01…08** (unit) | Unsupported; already controlled; claimed once; simultaneous calls → one recovery; activation race (covered by the worker's own claim, or asks once activated); never answered → exactly 3 requests then give up, no listeners left; no worker → bounded give-up; the worker answers only `claim` messages | (new module) | ✅ |

### Results

| Check | Result |
|---|---|
| Lint / typecheck | 0 / 0 |
| Unit and integration | **219 passed + 1 expected failure** (DEF-011) **+ 1 skipped** (opt-in real-backend test) |
| Production build | 1.510 MB, guard passing (placeholder API address on `.invalid`) |
| Demo build | 1.552 MB, control markers present |
| Browser suite, **12 consecutive complete runs, retries off** | **12/12 runs passed, 42/42 tests each** (`e2e-run1…12.txt`). No failure in any run, so there are no retry results |

FE-03 and FE-09 return to **VERIFIED (LOCAL)**.

### Not verified

- Real devices and real slow networks (first install over 3G).
- Other browsers: all runs used the installed Microsoft Edge 158 (Chromium).

---

## Decisions before Batch 4: DEF-028 and role changes (documented, not built; 7 Dec 2026)

The owner approved the decisions on DEF-028 (now **High**) and on role changes. As agreed, this step **documents** them and adds the acceptance tests; **nothing is implemented yet**. The review of FRONTEND_REMEDIATION_PLAN.md **§10** comes first, then the implementation, then Batch 4.

| Item | Where |
|---|---|
| Decisions, approach, enforcement layers, states, acceptance criteria A1–A11 | FRONTEND_REMEDIATION_PLAN.md §10 |
| API contract (`@pending`): `CountReviewRequest`, `CountReview`, `CountConfirmRequest`, `CountReturnRequest`, the `count.submit_for_review` mutation, `countedByUserId` on count events | `src/lib/api/contract.ts`; readiness report rows 30–33 |
| Requests to the backend team (role and permissions on renewal; count review; `countedByUserId`; reviews only from the counter) | Readiness report §4.3 (R1–R4); integration tests IT-24, IT-25 |
| Service-layer interface (stub) and explicit states (`draft`, `waiting_to_send`, `held`, `awaiting_confirmation`, `confirmed`, `returned`) | `src/lib/counts/review.ts` |
| Acceptance tests, written now as **expected failures** | `tests/audit/count-review.test.ts` (AUD-COUNT-01…05, 06a–06e, 07, 08; 04 and 06c run for both manager and owner: 14 tests), `tests/auth.test.ts` (AUD-ROLE-05) |

What the tests cover, as asked:
- **Permissions:** attendant (A1–A3), manager and owner (A4, A5).
- **Same shop, across users:** A4–A6.
- **Shop isolation:** A8.
- **Identity and held counts on a shared phone** (owner's correction, 7 Dec 2026): A6.1–A6.5. The counter sees and sends their own held count under their own identity; another attendant can't see it; an owner or manager sees that it is held but can't send or confirm it; another shop can't see it; authorship is never transferred. A7: the server refuses a review sent by anyone but the counter.
- **Role change at renewal:** A9.

How the expected failures fail today:
- **AUD-ROLE-05** fails for the reason it should: after a renewal reporting "attendant", the phone still says "owner" (checked by running it once as a normal test).
- **The AUD-COUNT tests** fail at the stubs ("not built yet"); they can only prove their assertions once the code exists.
- **Stub behaviour:** the mock's count-review endpoints answer 501 `not_implemented`; the HTTP client already calls the proposed paths.

### Update: API decisions after the backend readiness audit (7 Dec 2026)

The owner approved the backend audit's approach. Still **documented, not built**:
- **Frontend contract** (`contract.ts`, `http-client.ts`, `@pending`):
  - paths moved to `/stock/counts`;
  - count-review quantities are decimal strings (`DecimalString`, backend D-055);
  - the counter is derived by the server from the token (a mismatch → 403 `user_mismatch`);
  - the confirm request's device and time are informational.
- **Readiness report:** rows 30–33 updated and row 34 added (the existing variance read, to be restricted). §4.3 now records the agreed requests R1–R7.
- **Backend plan:** new [DEF028_BACKEND_IMPLEMENTATION_PLAN.md](DEF028_BACKEND_IMPLEMENTATION_PLAN.md), batches B1–B5. Starting point: backend `origin/staging` at `885353b`, re-checked as still the head and CI green.
- **Acceptance criteria:** A1 and A7 reworded; **A12** (decimal strings) and **A13** (`count.request_review`, attendant permissions matching the real backend) added. New expected-failure tests **AUD-COUNT-09** and **AUD-ROLE-06**; AUD-ROLE-06 was run once as a normal test and fails for the expected reason: the demo backend gives attendants `[]`.

### Update: remaining DEF-028 decisions resolved (7 Dec 2026)

Still **documented, not built**:
- **The four decisions:**
  - the OpenAPI spec and client are regenerated in backend B1 and B4;
  - confirmation event ids are deterministic, with a database-level uniqueness guard;
  - old counts can be confirmed, with the counting date, the changes since the count, a stale warning and explicit server-enforced acknowledgement (409 `stale_count_unacknowledged`), and counting and confirmation times kept apart;
  - a pending review is visible only to its counter and to owners and managers of the shop.
- **Where they're recorded:** in the backend plan (B1, B3, B4), the frontend contract (`changesSinceCount`, `stale`, `staleReasons`, `acknowledgeChangesSinceCount`) and the readiness report (R8–R11).
- **New acceptance criteria:** A14–A16; new expected-failure test **AUD-COUNT-10**.
- **A separate compatibility task** for backend `main` vs `staging` (C1–C7) is in [COMPATIBILITY_BACKEND_MAIN_VS_STAGING.md](COMPATIBILITY_BACKEND_MAIN_VS_STAGING.md). It is not part of DEF-028, and the frontend's integration target stays as it is.

### Update: stale-count policy, staging testing and the completion definition (7 Dec 2026)

Still **documented, not built**:
- **Stale-count policy.** Stale when more than 24 hours have passed since counting OR relevant stock movement happened since counting.
  - The reasons are reported separately: `age_threshold_exceeded` and `stock_movement_detected`. They replace the earlier draft names.
  - The 24 hours is one central backend setting, returned as `staleThresholdHours`; the phone has no copy.
  - Explicit owner/manager acknowledgement and separate times are kept.
  - Recorded in the contract, the backend plan (decision 13, B4), the readiness report (R10a) and A14. The new expected-failure test **AUD-COUNT-10b** covers the age path.
- **Real-backend testing.** A new opt-in suite, `tests/staging/def028.staging.test.ts` (7 tests, **skipped unless explicitly configured**), with [DEF028_STAGING_TEST_SUITE.md](DEF028_STAGING_TEST_SUITE.md).
  - **Safety:** it aborts unless both test shops carry the `DEF028 TEST` marker; writes go only to test shop A; nothing is deleted.
  - **Coverage:** authorization failures as well as successful flows.
  - The frontend's default integration target and normal tests are unchanged. Backend batch B5 provisions the test shops (R12).
- **Correction to the earlier counts.** Before this update the expected failures were **16** count tests (not 17, as previously reported: AUD-ROLE-06 had been counted as a count test), 2 role tests and DEF-011, so 19 in all. With AUD-COUNT-10b there are now **17 count tests + 2 role tests = 19 DEF-028 tests**, plus DEF-011, so **20** in the full run. DEF-011 is unrelated and tracked separately.
- **Completion definition** (plan §10.3), all of these:
  - the 19 DEF-028 tests pass as normal tests, with their bodies unchanged;
  - A10 is written and passes;
  - 12 consecutive clean browser-suite runs;
  - the staging suite passes (A17, 7 passed, 0 skipped);
  - the cross-user, cross-role, cross-business and no-duplicate-posting requirements still hold.

### Update: DEF-028 implemented against the demo backend; backend PR open (11–12 Dec 2026)

**Not complete and not verified against a real backend.** Full status, deviations and next steps: [plan §10.5](FRONTEND_REMEDIATION_PLAN.md#105-current-status-12-dec-2026).
- **Frontend:** built against the demo backend. **19/19 DEF-028 acceptance tests pass**; AUD-COUNT-10b's set-up (not its assertions) was changed with the owner's approval. Full unit suite 245 passed, 0 failed, 1 expected failure (DEF-011, unrelated), 8 skipped. Lint, typecheck and both builds pass. A10 browser test written and passing. FE-13 stays **IMPLEMENTED**.
- **Browser stability:** 12 consecutive clean full runs **not achieved** (1 of the last 4 clean; the failures were outside DEF-028, one of them also failing on the unchanged code).
- **Backend:** B1 merged on `main`; B2–B4 committed (`bd08447`) in **PR #5 to `main`, open and not merged**, CI `verify` passed; 467 unit and 727 integration tests pass on throwaway PostgreSQL. No deployed backend tested; staging reconciliation deferred.

### Update: DEF-028 real-backend acceptance (A17) in a local controlled environment (12 Dec 2026)

- Backend PR #5 is **merged** into `main` (merge commit `404a45b`).
- Against that commit, run locally with an isolated database, the backend's own migrations and two provisioned test shops: the committed real-backend suite **7 passed, 0 skipped**, and the new outbox test (a held count through the real outbox and sync) **1 passed**. The suite's session switching was fixed first (it restored a spent refresh token, which the backend correctly refused).
- **Local and controlled only**: not staging, not production. Evidence: [`remediation-evidence/def-028/`](remediation-evidence/def-028/staging-suite.txt).
- DEF-028 is still **not complete**: 12 consecutive clean browser runs are outstanding ([plan §10.5](FRONTEND_REMEDIATION_PLAN.md#105-current-status-12-dec-2026)).

### Update: browser stability (12 Dec 2026)

- The 12-consecutive-run item is **still outstanding**. With **1 worker**, 5 consecutive complete runs were clean (44/44); with **4 workers**, 2 of 10 valid runs were clean, with intermittent failures outside DEF-028. A date-dependent seed makes one older failure invisible on 12 Dec. Details: [`browser-stability.txt`](remediation-evidence/def-028/browser-stability.txt).

## Batches 4–6 (13–14 Dec 2026)

> This section records the state on 14 Dec 2026. Batch 6 was completed and merged later: see [Batch 6 completion](#batch-6-completion-merged-25-dec-2026).

### Pull requests
| PR | Content | Target | State | Merge commit / CI |
|---|---|---|---|---|
| #3 | FE-18.2 activity contract and demo backend | `main` | **Merged** | `9f4a0cb` (CI: the known sale tests failed; the same failures reproduced on `main` `1f1c1ee`) |
| #4 | FE-18.1 activity screen | `main` (retargeted from #3) | **Merged** | `81e7374` (CI 49111691167: 49/49 on the merge with `9f4a0cb`) |
| #5 | FE-18.3 this phone's unsent changes and discard records; Batch 4 every-kind test; FE-18.1 paging-test fix | `main` | **Merged** | `232f0ff` (CI 49113045867 green) |
| #6 | Batch 5 (with the approved sale-test fix, `fbc17bd`) | `main` (retargeted after #5) | **Merged** | `6fad9e2` (CI 49246114302: 523 unit, 57/57 browser, none flaky) |
| #7 | Batch 6 (sale-test fix `af5ec50`; `main` merged in at `fbed69d`) | `main` (retargeted after #6) | **Open, not merged** (criteria unresolved) | CI 49250200437 on head `fbed69d`: `build` job success (528 unit, 66/66 browser); `lighthouse` report job fails as designed on TTI (LCP ~1.5 s; TTI 3862 / 4080 / 4022 ms) |

### Batch 4 (FE-18, DEF-007): criteria met; FE-18.3 not merged
- All activity tests pass: `tests/activity.test.ts` (18), `tests/activity-screen.test.ts` (22), `tests/activity-local.test.ts` (12), `tests/activity-every-kind.test.ts` (18), `e2e/activity.demo.spec.ts` (8).
- The plan's E2E: sell, deliver and edit a product → all three appear with the person's name and time; a discard record appears (shared phone).
- "Every change shows user and time" for every event and mutation type: one entry per `ActivityKind` (a `Record`, so a new kind fails the typecheck), in the shop's list and this phone's list.
- Attribution: the actor is always the change's own person; financial values only with the effective `cost.view`; attendants never see them; no other shop's entries; shared-phone held changes show their kind only to readers without `deleteRecords`.
- Found and fixed: the FE-18.1 paging test stopped after 100 pages, which the date-dependent demo seed exceeded in CI (fix in #5).
- External: `GET /activity` and `POST /audit/device-records` do not exist on the real backend.

### Batch 5 (catalogue, contrast, wording, tips, dialogs): implemented
- FE-07.1–07.3 (DEF-011): proposed 34-item catalogue (`PROPOSED_CATALOGUE.md`, pending product-owner approval); one `products.createMany` change per ≤ 100 products (**pending** `POST /products/bulk`); "Start from an empty shop" in the demo tools. AUD-ACC-FE07 now passes; the E2E "empty shop → pick 30 → prices → 30 products in one change" passes.
- FE-02.1 (DEF-013), FE-19.1 (DEF-018), FE-19.2 (DEF-014), FE-06.2/FE-13.2 (DEF-020): contrast test (36 pairs), jargon scan, first-run tips (unit + E2E), in-app `ConfirmSheet` (E2E fails on any native dialog; a static scan found and replaced a third, unlisted `alert()` on the Staff screen).
- Not claimed: product-owner approval of the catalogue; the bulk endpoint; the timed "30 products in < 20 min".

### Batch 6 (full suite, audit, performance, CI, reports): criteria NOT met
| Criterion (plan, Batch 6) | Result |
|---|---|
| 1. Everything green in CI | **Build job green** (CI 49250200437: lint, typecheck, 528 unit tests, both builds, 66/66 browser). The four date-dependent sale tests (`account:153`, `sync:46`, `sync:74`, `offline-navigation:79`) now select a stocked product (approved; `af5ec50`, product selection only, no assertion changed). The Lighthouse report job fails on criterion 2. Locally, 12 consecutive clean runs at 4 workers are **not** reached (below). |
| 2. Lighthouse < 3 s under simulation | **Not met for time to interactive.** Simulated 3G (300 ms, 700 Kbps, 4x CPU), production build: LCP ~1.5 s on every page; TTI ~3.9–4.6 s locally, ~4.0 s in CI (was ~4.7 s before this batch's code-splitting). What remains is React DOM and the Next.js runtime. Under Lighthouse's default slow 4G every page is under 3 s ([evidence](remediation-evidence/batch-6/lighthouse.md)). |
| 3. Completion report and readiness report published | Updated in this change (this section; readiness rows 13 and 23). |

- FE-21.3: `e2e/full-suite.demo.spec.ts` (7 flows); FE-10.3: `e2e/attendant-audit.demo.spec.ts`; FE-21.4: CI Lighthouse report job; FE-21.5: `DEVICE_TEST_SCRIPT.md` (not run).
- Full browser suite locally: 66/66 (Edge, retries off, default workers). Production bundle guard: no mock code or demo data in the production build (the build fails otherwise); production 1.56 MB (0.50 MB gzip), demo 1.63 MB, both under the 5 MB budget.
- **Stability:** first check at 4 workers on `dc2443d`: 4 clean of 11 valid runs. Second check (approved rules: 4 workers, retries off, any failure or interruption resets) on `fbed69d`, 14 Dec 2026: **18 clean of 29 completed runs, longest streak 7 (runs 23–29); run 16 interrupted; criterion NOT met.** Open finding: in `catalogue:9` (twice) and `activity:165`, a synced change's activity entry was not returned in time; cause not established. Details: [browser-stability.md](remediation-evidence/batch-6/browser-stability.md).

### Still outstanding
1. **Merge:** PR #7 stays open until the Batch 6 criteria are resolved.
2. **Lighthouse TTI < 3 s on simulated 3G:** not reachable by code-splitting alone; left for the product owner (a lighter framework runtime, or agreeing the metric/preset). No speculative architecture change made.
3. **12 consecutive clean full runs at 4 workers, retries off** (DEF-028, and to move FE-21 on): not reached (longest streak 7).
4. **Open finding:** missing activity entries after a synced change (`catalogue:9`, `activity:165`); possible demo-backend race, not established. `account:125` also sells the first tile (outside the approved fix).
6. **External, never claimed:** real backend for activity, bulk products, device audit records and push; product-owner approval of the catalogue; device tests (`DEVICE_TEST_SCRIPT.md`); real 3G timing; timed user tests; the backend `staging` migration reconciliation.

---

## Batch 6 completion (merged 25 Dec 2026)

### Merge
| | |
|---|---|
| Pull request | #7, `feat/batch-6-full-suite-ci` → `main` |
| Merge commit | `76c46bf11269065e3b3ac5e57728be33d85a12a2` |
| PR head merged | `093ec53` (the stability gate ran on `b2d21c4`; later commits change only CI, the Lighthouse script and docs) |
| Strategy | Normal merge commit: no squash, no rebase, no force-push. `main`'s files are identical to the PR head |
| Date | 25 Dec 2026 |

### Completion criteria (plan, Batch 6)
| Criterion | Result |
|---|---|
| 1. Everything green in CI | **Met.** On `093ec53`: `build` (lint, typecheck, unit tests, both builds with the bundle guard, browser suite), `lighthouse` and Vercel checks all passed |
| 2. Lighthouse < 3 s under simulation | **Formally replaced, and the replacement is met.** See below. The original TTI < 3 s was **not** met |
| 3. Completion report and readiness report published | **Met.** This report, [`browser-stability.md`](remediation-evidence/batch-6/browser-stability.md) and [`lighthouse.md`](remediation-evidence/batch-6/lighthouse.md) |

### Browser stability: 12 consecutive clean full runs
Gate attempt 3, 25 Dec 2026, on `b2d21c4`:
- `npx playwright test --project=demo --workers=4 --retries=0`, Playwright 1.65.2, bundled Chromium 159.0.8154.6, service
  workers active.
- **12 of 12 consecutive runs passed, each 68/68.** No flaky tests and no retries.
- **0 real chunk-load recoveries, 0 failed recoveries and 0 unresolved blank pages.** The chunk-recovery spec's 3
  deliberately injected events per run are excluded.
- Runs took 3.5–5.2 min.

Earlier attempts:
- Attempt 1 (24 Dec, on `0a8e636`) stopped at run 1. Cause: the demo backend wrote its shop in the first sync after
  sign-in.
- Attempt 2 (25 Dec, on `c686c9d`) passed runs 1–11 and stopped at run 12 on a test synchronisation defect in
  `sellOneWithEnoughStock`.

Both causes were fixed before attempt 3. Details: [`browser-stability.md`](remediation-evidence/batch-6/browser-stability.md).

Changes in PR #7 after the 14 Dec state, for stability:

| Area | Commits |
|---|---|
| Demo backend | read lock `ef4b208`; empty shop in one transaction `ec97f25`; shop stored before sign-in completes `e82984f`; concurrent reads shared `fb8dfdd` |
| Start-up recovery | one-reload chunk-load recovery with a "Try again" message, `2e8e5b5` |
| Test synchronisation | `520c75a`, `125aa7f`, `3285e71`, `9e52d6d`, `b2d21c4` (no assertion weakened, no timeout raised) |
| Unit-test timing and portability | `0853031`, `c686c9d` |
| Merge with `main` (PRs #8–#13) | `0a8e636` |

### Lighthouse acceptance (revised, approved 25 Dec 2026)
| Metric (simulated regular 3G: 300 ms RTT, 700 Kbps, 4x CPU; settings unchanged) | Criterion | CI on `093ec53` (/welcome/, /login/, /) |
|---|---|---|
| Largest Contentful Paint | < 2.5 s (blocking) | 1,513 / 1,523 / 1,519 ms |
| Total Blocking Time | < 200 ms (blocking) | 109 / 148 / 142 ms |
| Time to Interactive | diagnostic only, not blocking | 3,917 / 4,131 / 4,097 ms |

- **The plan's original requirement, TTI < 3 s on simulated 3G, was not met and was formally replaced**, because TTI there
  is bounded by downloading the framework runtime itself ([diagnosis](remediation-evidence/batch-6/lighthouse.md)).
- Across four CI runs on the same application code, TBT ranged 73–163 ms. Its margin is the one to watch.
- The CI Lighthouse job enforces the new criteria and is blocking since `05f5996`.

### Evidence
- Gate attempt 3: `C:\Users\joelo\Neo-lab-evidence\batch-6-gate3-2026-12-25` (outside the repository). It holds every
  run's log and recovery-observer data, verified by hash after copying. With the gate's command Playwright keeps traces
  only for failed tests, and no test failed, so there are no failed-test traces.
- Earlier attempts and investigations: `batch-6-gate-2026-12-24`, `batch-6-gate2-2026-12-25`,
  `batch-6-investigation-2026-12-25` and `batch-6-diagnostic3-2026-12-25` in the same folder.

### Still open after Batch 6
Batch 6 being complete does not make the frontend complete. Open items:

1. **Task status re-assessment** (FE-01 to FE-21) after Batch 6: pending. The statuses in [Current status](#current-status-task-statuses-as-assessed-on-14-dec-2026-re-assessment-after-the-batch-6-merge-pending) are from 14 Dec 2026.
2. **Design:**
   - FE-01 is BLOCKED (wireframes and approval);
   - FE-02's tokens are placeholders until the UI kit.
3. **Backend endpoints pending on the real backend** (the demo backend implements them; mock results are not server
   results):
   - `GET /activity` (readiness row 23);
   - `POST /audit/device-records` (row 27);
   - `POST /products/bulk` (row 13);
   - the push subscription endpoints and VAPID key (rows 20–22).
4. **Real-backend integration:** IT-01 to IT-20 in the [readiness report](BACKEND_INTEGRATION_READINESS_REPORT.md), and
   the reconciliation of the backend `staging` migrations.
5. **Defects:**
   - DEF-028 stays as recorded in [remediation plan §10.5](FRONTEND_REMEDIATION_PLAN.md#105-current-status-12-dec-2026);
     it was not re-assessed in this update;
   - DEF-008 (High): the frontend part is addressed.
6. **External verification, never claimed from local runs:**
   - device testing on two low-end Androids ([`DEVICE_TEST_SCRIPT.md`](DEVICE_TEST_SCRIPT.md), not run);
   - staging and production verification;
   - real-network 3G timing;
   - push delivery;
   - timed user tests.
7. **Product-owner approval** of the proposed catalogue ([`PROPOSED_CATALOGUE.md`](PROPOSED_CATALOGUE.md)).
