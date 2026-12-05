# Afro Food Inventory — Frontend Implementation Tracker

| Field | Value |
|---|---|
| Repository | `descmd1/Neo-lab-frontend` |
| Audit date | 2026-12-06 |
| Audited commit | `ae04a58` (Initial commit) on `main` |
| Current phase | **Phase 0 — Repository audit (complete, awaiting approval)** |
| Source of truth | PRD: *Inventory Management Tool for Small Afro Food Businesses*; *Afro Food Inventory — MVP Task Plan* |

> **Status vocabulary:** NOT STARTED · IN PROGRESS · BLOCKED · IMPLEMENTED (code exists) · VERIFIED (acceptance criteria passed testing, with evidence) · DEFERRED.
> No task is marked VERIFIED without recorded tests, actual results and evidence.

---

## 1. Repository audit

The repository was inspected in full: all tracked files, the working tree, local branches and every ref on `origin`.

| # | Area | Finding |
|---|---|---|
| 1 | Framework, dependencies, versions | **None.** There is no `package.json`, lockfile, Next.js, TypeScript, Tailwind or any other dependency. |
| 2 | Project structure and routing | **None.** There is no `app/`, `pages/` or `src/` directory. |
| 3 | Pages, layouts, reusable components | **None.** |
| 4 | Styling and design system | **None.** There is no Tailwind config, CSS or design tokens. |
| 5 | State management | **None.** |
| 6 | Authentication and session handling | **None.** |
| 7 | API integration and OpenAPI/TS client | **None.** There is no OpenAPI spec, generated client or API base URL config. |
| 8 | Offline persistence and service worker | **None.** There is no Dexie, IndexedDB, service worker or web manifest. |
| 9 | Product, sales and inventory functionality | **None.** |
| 10 | Automated tests and CI | **None.** There is no test runner, Playwright, `.github/workflows` or lint config. |
| 11 | Broken, incomplete or duplicated implementations | **None found**, because no implementation exists. |

**Full file inventory:** `README.md`, which contains a single line: `# Neo-lab-frontend`.
**Branches:** only `main` exists locally and on the remote. Both point at `ae04a58`.
**Git history:** one commit.

### Conclusion
This is a **greenfield** project. There is no existing architecture or convention to preserve, so the stack in the brief applies: Next.js, TypeScript, Tailwind, a PWA and Dexie. No existing code needs to be rewritten or justified.

### Source documents not present
Neither the PRD nor the MVP Task Plan is in the repository, and neither has been provided to the engineer as a file. In particular, the **per-task acceptance criteria and inter-task dependencies from the MVP Task Plan are not available**. This tracker uses the FE IDs and titles from the implementation brief. The acceptance criteria columns stay empty until the Task Plan is supplied. They will not be written from general inventory-software assumptions. **Recommendation:** commit both documents to `docs/` (for example `docs/PRD.md` and `docs/MVP_TASK_PLAN.md`).

---

## 2. Existing implementation inventory

| Asset | Exists? | Notes |
|---|---|---|
| App shell / navigation | No | — |
| UI kit / design tokens | No | — |
| PWA manifest / service worker / install prompt | No | — |
| Dexie schema / outbox / sync engine | No | — |
| Auth / onboarding screens | No | — |
| Product / catalogue / units screens | No | — |
| Quick Sale | No | — |
| Stock-in / spoilage / adjustments / counts | No | — |
| Alerts / push | No | — |
| Reports / CSV | No | — |
| Sync status / conflict review | No | — |
| Activity log | No | — |
| Unit / E2E tests, CI, bundle-size checks | No | — |

---

## 3. FE task-to-code mapping and status

"Backend dependency" lists what the frontend needs from the Nest.js API before the task can be completed. It does not list what the frontend could build against a stub. Any work done against a stub is marked as such and never counts toward VERIFIED.

| ID | Task | Priority | Existing code | Status | Backend dependency | Can start now? |
|---|---|---|---|---|---|---|
| FE-01 | Wireframes / core flows | P0 | None | NOT STARTED | None | Yes. Format to be decided (Q1). |
| FE-02 | UI kit and Tailwind design tokens | P0 | None | NOT STARTED | None | Yes. Brand inputs wanted (Q2). |
| FE-03 | Next.js PWA scaffold | P0 | None | NOT STARTED | API base URL / env convention only | Yes |
| FE-04 | Offline data layer and sync engine | P0 | None | **BLOCKED** | Sync push/pull contract, event schema, idempotency key semantics, cursor format, error codes (B1–B3) | Partially: Dexie schema, outbox and retry/backoff skeleton |
| FE-05 | Authentication and onboarding | P0 | None | **BLOCKED** | Auth endpoints, token/session model, business creation, currency field, staff invitation flow (B4–B5) | UI only |
| FE-06 | Product list, search, add/edit, photos | P0 | None | NOT STARTED | Product CRUD, image upload/storage contract (B6) | After FE-03/04 |
| FE-07 | Preloaded Afro food catalogue picker | P0 | None | NOT STARTED | Catalogue source: API endpoint or bundled seed? (B7, Q5) | After FE-06 |
| FE-08 | Units editor and conversion factors | P0 | None | NOT STARTED | Unit model: base unit, selling units, factor precision (B8) | After FE-06 |
| FE-09 | Quick Sale | P0 | None | NOT STARTED | Sale event schema; FEFO stays server-side (B1, B9) | After FE-04/08 |
| FE-10 | Role-aware UI | P0 | None | NOT STARTED | Role claims in session; server-side field stripping of cost/margin for attendants (B10) | After FE-05 |
| FE-11 | Stock-in / delivery | P0 | None | NOT STARTED | Delivery/batch event schema, expiry date, optional supplier fields (B11) | After FE-04/08 |
| FE-12 | Spoilage, damage and adjustments | P0 | None | NOT STARTED | Reason code list, adjustment event schema, role permissions (B12) | After FE-04 |
| FE-13 | Stock count (full/partial, variance review) | P0 | None | NOT STARTED | Count session/event schema, variance computation ownership (B13) | After FE-04 |
| FE-14 | Near-expiry and low-stock lists | P0 | None | NOT STARTED | Low-stock threshold model, near-expiry (3-day) query endpoint (B14) | After FE-11 |
| FE-15 | Push subscription and in-app alerts | P0 | None | **BLOCKED** | VAPID public key, subscription endpoint, alert feed endpoint (B15) | Permission UX only |
| FE-16 | Reports, weekly summary, CSV export | P0 | None | **BLOCKED** | Report endpoints (stock value, sales, gross margin, top/slow movers, waste by reason); CSV generated server- or client-side? (B16, Q7) | No |
| FE-17 | Sync status and conflict review | P0 | None | **BLOCKED** | Conflict representation and allowed resolution actions (B3) | Status indicator only |
| FE-18 | Activity log | P0 | None | NOT STARTED | Activity feed endpoint and filters (B17) | After FE-04 |
| FE-19 | Empty states, plain-language copy, first-run tips | P0 | None | NOT STARTED | None | Alongside each feature |
| FE-20 | Performance optimisation | P0 | None | NOT STARTED | None | Budgets set in FE-03; tuning later |
| FE-21 | Playwright E2E and device testing | P0 | None | NOT STARTED | Test/staging backend with seed data; two physical Android 9+ / 2 GB devices (Q9) | Harness in FE-03 |
| FE-22 | Recipes | P1 | None | **DEFERRED** | — | Out of MVP scope |
| FE-23 | Suppliers and purchase orders | P1 | None | **DEFERRED** | — | Out of MVP scope. FE-11 uses only the supplier fields the stock-in contract supports. |
| FE-24 | Multi-location and transfers | P1 | None | **DEFERRED** | — | Out of MVP scope |

**Summary:** 0 VERIFIED, 0 IMPLEMENTED, 0 IN PROGRESS, 5 BLOCKED, 16 NOT STARTED, 3 DEFERRED.

---

## 4. Missing backend contracts and dependencies (blockers)

No OpenAPI spec or generated TypeScript client is available. Per the engineering rules, no endpoint or schema will be invented. Each item below needs a contract from the backend team, preferably as an OpenAPI document from Nest.js `@nestjs/swagger` that can generate the client.

| ID | Contract needed | Blocks |
|---|---|---|
| B0 | **OpenAPI spec location and client-generation approach**: the repo URL or spec URL for the Nest.js backend | All API work |
| B1 | Event envelope: client event ID (UUID v4 or v7?), device ID, business ID, actor, client timestamp, event type, payload schema per type | FE-04, 09, 11, 12, 13 |
| B2 | Sync protocol: push endpoint (batch size, per-event ack and reject), pull endpoint (cursor or high-water mark), idempotency guarantees for duplicate event IDs, retryable vs permanent error codes | FE-04 |
| B3 | Conflict model: what the server treats as a conflict (for example a negative stock result or an edit to a deleted product), how it is returned, and which resolution actions the client may offer | FE-04, FE-17 |
| B4 | Auth: register, login, refresh, logout; token type and storage (httpOnly cookie or bearer); session lifetime while offline | FE-05 |
| B5 | Business onboarding (name, currency: NGN/GHS/GBP/USD/EUR) and staff invitation (by phone, email or code?), role assignment | FE-05, FE-10 |
| B6 | Product CRUD and image upload (direct upload, presigned URL, size limits) | FE-06 |
| B7 | Afro food catalogue data: source, fields, and whether it is served by API or bundled | FE-07 |
| B8 | Unit model: base unit, selling units, conversion factor type and precision, allowed fractional quantities | FE-08, 09, 11, 13 |
| B9 | Sale event: price source (per selling unit?), discounts or none, payment method or none; confirmation that FEFO is applied only server-side | FE-09 |
| B10 | Role permissions matrix (owner, manager, attendant) and confirmation that the API strips cost/margin for attendants. Client-side hiding alone is not a security control. | FE-10, 16 |
| B11 | Delivery/batch event: quantity, unit, cost, expiry date, batch reference, supplier fields (if any) | FE-11 |
| B12 | Spoilage/damage reason list (fixed enum or configurable) and adjustment semantics | FE-12, 16 |
| B13 | Stock count: full vs partial scope, how expected quantity is snapshotted offline, who computes variance, approval step | FE-13 |
| B14 | Low-stock threshold (per product? per unit?) and the near-expiry query (3 days, by business timezone?) | FE-14, 15 |
| B15 | Web Push: VAPID public key, subscribe/unsubscribe endpoints, alert types, in-app alert feed and read state | FE-15 |
| B16 | Reports: endpoints, date ranges, weekly summary definition (week start day, timezone), CSV format and generation side | FE-16 |
| B17 | Activity log: event feed, pagination, filters, which actions are logged | FE-18 |

---

## 5. Technical risks

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | **Source documents not in the repo.** Acceptance criteria may drift from the brief. | Mis-scoped work | Commit the PRD and Task Plan to `docs/` before FE-04. |
| R2 | **No backend contract yet.** Offline sync is the core of the product and cannot be finished without B1–B3. | Rework of FE-04 and every feature on top of it | Agree on B1–B3 first. Build the Dexie outbox and retry skeleton with a transport interface, and wire the real API only when the contract exists. |
| R3 | **Next.js and the service worker.** The App Router has no built-in SW. Common plugins (`next-pwa`) are poorly maintained. Serwist is the current maintained option. | Broken offline shell or stale caches | Choose in FE-03 and verify offline cold start in Playwright. |
| R4 | **5 MB bundle and 3 s on 3G** on 2 GB Android 9 (Chrome WebView or Chrome ≥ 69). | Fails NFRs | Set a bundle-size CI gate in FE-03 and keep dependencies minimal (no large UI or chart libraries). Make Lighthouse CI on throttled 3G part of FE-20. |
| R5 | **Browser support on Android 9.** Updated Chrome is fine, but some users may run an outdated WebView or browser. | Runtime errors | Set an explicit browserslist and test on real devices (FE-21). |
| R6 | **IndexedDB eviction** under storage pressure on low-RAM devices could lose unsynced events. | Data loss, which breaks the "never discard events" rule | Call `navigator.storage.persist()`, show the pending-event count in the UI, and warn before logout while events are unsynced. |
| R7 | **Auth while offline.** Sales must work offline, but tokens expire. | Attendant locked out mid-shift | Needs a backend decision (B4). Keep pending events tied to the original actor. |
| R8 | **Financial data leakage.** Hiding cost or margin only in the UI still lets attendants see it in Dexie and network payloads. | Breaks the attendant restriction | The server must strip fields per role (B10). The client must not cache them for attendant sessions. |
| R9 | **Fractional quantities and money.** Floating-point errors in conversions and currency. | Wrong totals | Use integer minor units for money and a decimal-safe representation for quantities. Must match the backend's choice (B8). |
| R10 | **Clock skew between devices** affects event ordering and the 3-day expiry window. | Wrong alerts or ordering | The server is authoritative. The client timestamp is informational only (B1, B14). |
| R11 | **Image upload on 3G.** | Slow, failed uploads | Compress on the client before upload and queue uploads in the outbox (B6). |
| R12 | **Device testing needs physical hardware.** FE-21 requires two low-end Android devices. | Cannot reach VERIFIED for FE-09, 20 and 21 | Arrange devices (Q9). Emulator results are recorded as such, not as device evidence. |

---

## 6. Proposed implementation sequence

Each batch is a separate branch and commit series, pushed and reviewed independently.

| Batch | Phase | Tasks | Notes |
|---|---|---|---|
| 0 | 0 | Audit (this document) | Awaiting approval |
| 1a | 1 | FE-03 scaffold: Next.js + TS + Tailwind, lint, unit-test runner, CI | Foundation for everything else |
| 1b | 1 | FE-03 PWA: manifest, service worker, install prompt, offline shell, bundle-size CI gate | Verify offline cold start |
| 1c | 1 | FE-02 design tokens and UI kit | Mobile-first, plain-English copy conventions |
| 1d | 1 | FE-01 core-flow wireframes and app shell / navigation | Format per Q1 |
| 2a | 2 | FE-04 Dexie schema, durable outbox, client IDs, retry/backoff with a transport interface | Can proceed before B2, transport stubbed |
| 2b | 2 | FE-04 real push/pull and FE-17 sync status and conflict review | **Requires B0–B3** |
| 3 | 3 | FE-05 → FE-10 → FE-06 → FE-07 | Requires B4–B7, B10 |
| 4 | 4 | FE-08 → FE-09 | Requires B8–B9 |
| 5 | 5 | FE-11 → FE-12 → FE-13 → FE-14 → FE-18 | Requires B11–B14, B17 |
| 6 | 6 | FE-15 → FE-16 | Requires B15–B16 |
| 7 | 7 | FE-19 sweep, FE-20, FE-21 | FE-19 copy is applied during every batch; this is the final pass |

---

## 7. Unresolved product decisions

| # | Question | Affects |
|---|---|---|
| Q1 | FE-01 deliverable: design-tool wireframes (Figma), low-fidelity in-repo docs, or a clickable coded prototype of core flows? | FE-01 |
| Q2 | Brand: name shown in the app (the repo is "Neo-lab", the product is "Afro Food Inventory"), logo, primary colours, fonts? | FE-02, FE-03 manifest |
| Q3 | Package manager (npm or pnpm) and hosting target (Vercel, self-hosted Node, static export)? Hosting affects the SW and the API proxy. | FE-03 |
| Q4 | Where is the backend repo or OpenAPI spec, and is there a staging environment? | All API work |
| Q5 | Is the Afro food catalogue fixed (bundled) or managed server-side? Does it ship default units or conversion factors? | FE-07, FE-08 |
| Q6 | Who may delete what? (The PRD forbids attendants from "prohibited" deletes; the exact matrix is needed.) Can a manager see cost or margin? | FE-10, FE-12 |
| Q7 | CSV export: server-generated download or client-generated from report data? | FE-16 |
| Q8 | Quick Sale favourites: set per business or per user? How many? Is a sale one item or a basket? | FE-09 |
| Q9 | Which two physical low-end Android devices will be used for FE-21 and FE-09 timing, and who runs them? | FE-09, FE-20, FE-21 |
| Q10 | Must stock counts and variance review work fully offline, including approval, or only data capture? | FE-13 |
| Q11 | Login identity: phone number or email? This matters for the target market. | FE-05 |
| Q12 | Language: English only for the MVP, with i18n scaffolding now or later? | FE-02, FE-19 |

---

## 8. Batch log

### Batch 0 — Phase 0 audit (2026-12-06)
- **Work:** Inspected the full repository (tracked files, working tree, local branches, remote refs) and created this tracker.
- **Files changed:** `docs/FRONTEND_IMPLEMENTATION_TRACKER.md` (new).
- **Tests run:** None. This batch changes documentation only, and no test tooling exists yet.
- **Blockers:** Source documents missing from the repo (R1); backend contracts B0–B17.
- **Next recommended task:** FE-03 (batch 1a). It has no backend dependency and every other task depends on it.
