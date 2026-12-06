# Frontend completion report (FE-01 to FE-21)

| | |
|---|---|
| Scope | Frontend completion only: implemented and tested with local tools and mock services. Server-dependent behaviour is in [`BACKEND_INTEGRATION_READINESS_REPORT.md`](BACKEND_INTEGRATION_READINESS_REPORT.md). **Mock results are not server results.** |
| Plan | [`FRONTEND_REMEDIATION_PLAN.md`](FRONTEND_REMEDIATION_PLAN.md) revision 2 |
| Tracker | [`FRONTEND_PLAN.md`](FRONTEND_PLAN.md) → Task status |
| State | **Interim: after Batch 0 of 6.** The final assessment comes after Batch 6. |

## Current status (after Batch 0)

| Status | Count | Tasks |
|---|---|---|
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
