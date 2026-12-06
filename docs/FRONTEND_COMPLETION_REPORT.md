# Frontend completion report (FE-01 to FE-21)

| | |
|---|---|
| Scope | Frontend completion only: implemented and tested with local tools and mock services. Server-dependent behaviour is in [`BACKEND_INTEGRATION_READINESS_REPORT.md`](BACKEND_INTEGRATION_READINESS_REPORT.md). **Mock results are not server results.** |
| Plan | [`FRONTEND_REMEDIATION_PLAN.md`](FRONTEND_REMEDIATION_PLAN.md) revision 2 |
| Tracker | [`FRONTEND_PLAN.md`](FRONTEND_PLAN.md) → Task status |
| State | **Interim: after Batch 1 and the separate DEF-024 offline-navigation change.** Batch 2 not started. The final assessment comes after Batch 6. |

## Current status (after the DEF-024 change)

| Status | Count | Tasks |
|---|---|---|
| VERIFIED (LOCAL) | 3 | FE-03, FE-04, FE-09 |
| IMPLEMENTED | 9 | FE-06, 07, 08, 11, 12, 13, 14, 16, 17 |
| IN PROGRESS | 6 | FE-02, 05, 10, 19, 20, 21 |
| NOT STARTED | 2 | FE-15, FE-18 |
| BLOCKED | 1 | FE-01 (design) |

History:
- **After Batch 0:** FE-03 VERIFIED (LOCAL).
- **After Batch 1:** FE-04 → VERIFIED (LOCAL); FE-03 → back to IMPLEMENTED (DEF-024 found).
- **After the DEF-024 change:** FE-03 and FE-09 → VERIFIED (LOCAL).

---|---|---|
| VERIFIED (LOCAL) | 1 | FE-04 |
| IMPLEMENTED | 11 | FE-03, 06, 07, 08, 09, 11, 12, 13, 14, 16, 17 |
| IN PROGRESS | 6 | FE-02, 05, 10, 19, 20, 21 |
| NOT STARTED | 2 | FE-15, FE-18 |
| BLOCKED | 1 | FE-01 (design) |

Changes in Batch 1:
- **FE-04 → VERIFIED (LOCAL):** its High defect DEF-003 is fixed, with unit and E2E evidence.
- **FE-03 → back to IMPLEMENTED:** a new High defect, **DEF-024** (offline in-app navigation), was found during Batch 1 testing. It's open and not yet scheduled.
- **FE-09 stays IMPLEMENTED:** its offline path can hit DEF-024.

---|---|---|
| VERIFIED (LOCAL) | 1 | FE-03 |
| IMPLEMENTED | 11 | FE-04, 06, 07, 08, 09, 11, 12, 13, 14, 16, 17 |
| IN PROGRESS | 6 | FE-02, 05, 10, 19, 20, 21 |
| NOT STARTED | 2 | FE-15, FE-18 |
| BLOCKED | 1 | FE-01 (design) |

Changes since the baseline: FE-05 and FE-21 moved from NOT STARTED to IN PROGRESS. FE-03 was re-checked and stays VERIFIED (LOCAL), now with the mock excluded from production and checked by a guard.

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

