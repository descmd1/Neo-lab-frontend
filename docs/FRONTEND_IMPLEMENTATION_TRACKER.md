# Afro Food Inventory — Frontend Implementation Tracker

| Field | Value |
|---|---|
| Repository | `descmd1/Neo-lab-frontend` |
| Audit date | 2026-12-06 |
| Audited commit | `ae04a58` (Initial commit) on `main` |
| Current phase | **Phase 0 — Repository audit (complete, awaiting approval)** |
| Source of truth | `PRD_Inventory_Management_Tool_for_Small_Afro_Food_Businesses.docx` (PRD, Nov 30 2026) and `Afro_Food_Inventory_MVP_Task_Plan.docx` (Task Plan). Both sit in the repo root and are not yet committed. |

> **Status vocabulary:** NOT STARTED · IN PROGRESS · BLOCKED · IMPLEMENTED (code exists) · VERIFIED (the task's "Done when" criterion passed testing, with evidence) · DEFERRED.
> No task is marked VERIFIED without recorded tests, actual results and evidence.
> "Done when" text below is quoted verbatim from the Task Plan. It is the acceptance criterion for each task.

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
| 7 | API integration and OpenAPI/TS client | **None.** There is no OpenAPI spec or generated client. The Task Plan makes BE-03 the source of both. |
| 8 | Offline persistence and service worker | **None.** There is no Dexie, IndexedDB, service worker or web manifest. |
| 9 | Product, sales and inventory functionality | **None.** |
| 10 | Automated tests and CI | **None.** There is no test runner, Playwright, `.github/workflows` or lint config. |
| 11 | Broken, incomplete or duplicated implementations | **None found**, because no implementation exists. |

**Full file inventory:** `README.md`, which contains a single line: `# Neo-lab-frontend`. The two requirement documents are untracked.
**Branches:** only `main` exists on the remote, at `ae04a58`.

### Conclusion
This is a **greenfield** project. There is no existing architecture or convention to preserve. The stack follows the PRD architecture diagram:

- **Shop device (PWA):** Next.js, TypeScript and Tailwind.
- **Offline storage:** an IndexedDB event queue that works with no internet.
- **Service worker:** caches the app and provides background sync.
- **Server:** syncs with a single Nest.js REST API ("Sync endpoint merges device event logs").
- **Push:** via FCM.

---

## 2. What the source documents establish for the frontend

These facts come from the PRD or the Task Plan. The frontend builds against them and does not reinterpret them.

| Topic | Established fact | Source |
|---|---|---|
| API contract | The backend publishes an OpenAPI spec and a **generated TypeScript client**. The frontend imports the typed client. The contract is frozen at the end of week 1. | Plan summary, BE-03 |
| Sync write | `POST /sync/events`, idempotent by client UUID, with device, user and timestamp; append-only. | BE-10 |
| Sync read | Deltas since a cursor, covering catalogue, units and a stock snapshot. | BE-12 |
| Conflicts | Out-of-order events, negative stock and deleted products are **flagged, never overwritten**. | BE-13, PRD NFR |
| Stock authority | The server rebuilds stock from events. FEFO happens on the server. | PRD architecture, BE-11, BE-16 |
| Money | Stored as integer minor units. | BE-02 |
| Auth | JWT plus refresh. An owner can log in from 2 devices. | BE-04 |
| Roles | Owner, manager and attendant. **The server strips cost and margin fields and blocks deletes for attendants.** | BE-05, PRD |
| Staff | The owner invites managers and attendants. | BE-06 |
| Products | Name, category, photo, **optional** SKU/barcode, search. | PRD, BE-07 |
| Barcode | The plan assumes **no counter barcode scanning in v1**, only an optional SKU field. This decision is due by the end of week 1. | Plan "Decide before end of week 1" |
| Catalogue | Seeded on the server, with a bulk "add from catalogue" endpoint. | BE-08 |
| Units | One base unit, many selling units with factors, fractional quantities. Example: 50 kg bag → kg → cup. | PRD, BE-09 |
| Stock-in | Cost price, quantity and expiry create a batch. | BE-14 |
| Write-offs | Reason codes. Each record carries the reason, user and value. | BE-15 |
| Stock count | Full or partial session. Variance is calculated by the server (quantity and value), which then posts adjustment events. | BE-17 |
| Alerts | Low stock (below the reorder level) and 3-day near-expiry, checked by a cron job. Web push via FCM, with duplicates removed: one push per item per day. | BE-18 |
| Reports | Stock value, sales, gross margin, top/slow movers, waste by reason, and a weekly summary. **CSV is generated on the server** (BE-20). | BE-19, BE-20 |
| Payments | Out of scope for the MVP. | PRD architecture note, Plan |

---

## 3. Existing implementation inventory

There is nothing to inventory. No screen, component, data layer, test or CI pipeline exists (see §1).

---

## 4. FE task-to-code mapping and status

Every row has existing code: **none**. Owners and weeks follow the Task Plan.

| ID | Task (Task Plan wording) | Owner · Wk · Days | Depends on (Plan) | "Done when" (Plan, verbatim) | Status | Blocker / note |
|---|---|---|---|---|---|---|
| FE-01 | Wireframes for core flows: onboarding, add product, 3-tap sale, stock-in, count, alerts, reports | Waarith · 1 · 3 | — | Flows approved by Chris by mid-W1 | NOT STARTED | A **design** deliverable. Its format and where it lives are undecided (Q1). |
| FE-02 | UI kit as Tailwind tokens + hi-fi screens (sale & stock-in first) | Waarith · 1 · 4 | FE-01 | Sale + stock-in screens ready end W1; rest by W2 | NOT STARTED | The hi-fi screens come from design. Engineering turns the tokens into Tailwind config and components. |
| FE-03 | Next.js PWA scaffold: TS, Tailwind, manifest, service worker, installable, bundle budget <5 MB, CI | Chris · 1 · 1.5 | — | Installs on Android 9; CI fails if bundle >5 MB | NOT STARTED | **Unblocked. Recommended first.** |
| FE-04 | Offline data layer: IndexedDB (Dexie), local event outbox, sync engine (push/pull, retry, backoff) | Chris · 1 · 4 | FE-03, BE-03 | Events created offline reach server once online, no duplicates | **BLOCKED** | Needs BE-03 (typed client), BE-10 and BE-12. The Dexie schema, outbox and retry/backoff can be built first behind a transport interface. |
| FE-05 | Auth & onboarding: sign-up, business setup, currency, invite staff | Pascal · 2 · 2 | BE-04 | New owner set up in <2 min | **BLOCKED** | BE-04 and BE-06 |
| FE-06 | Product list, search, add/edit product with photo (compressed client-side) | Pascal · 2 · 2 | BE-07 | Works offline from local DB | **BLOCKED** | BE-07, plus FE-04 for the local DB |
| FE-07 | Catalogue picker: bulk add from preloaded afro food catalogue | Pascal · 3 · 1.5 | BE-08 | 30 products added in <20 min (PRD target) | **BLOCKED** | BE-08 |
| FE-08 | Units editor: base unit + selling units with factors, fractional qty input | Chris · 3 · 1.5 | BE-09 | Owner sets bag → kg → cup without help | **BLOCKED** | BE-09 |
| FE-09 | Quick Sale screen: favourites grid, unit picker, works offline | Chris · 3 · 2.5 | FE-04 | Sale in 3 taps / <5 s on a 2 GB Android | NOT STARTED | Indirectly blocked through FE-04. The unit picker also needs FE-08 / BE-09. The Plan does not list that dependency (D3). |
| FE-10 | Role-aware UI: hide cost, margin and delete for attendants | Pascal · 3 · 1 | BE-05 | Attendant view shows no cost anywhere | **BLOCKED** | BE-05 |
| FE-11 | Stock-in (delivery): supplier, qty, cost, expiry → batch | Pascal · 4 · 1.5 | BE-14 | Delivery logged in <30 s | **BLOCKED** | BE-14. The supplier field's shape is unclear, because supplier management is P1 (Q4). |
| FE-12 | Spoilage / damage / adjustment with reasons | Pascal · 4 · 1 | BE-15 | Reason required; value shown to owner | **BLOCKED** | BE-15. The reason-code list and whether managers see the value are open (Q6). |
| FE-13 | Stock count flow: full/partial, counting UI, variance review & confirm | Chris · 4 · 2.5 | BE-17 | Count of 50 items works fully offline | **BLOCKED** | BE-17. How offline counting fits a server-computed variance is open (Q7). |
| FE-14 | Near-expiry and low-stock lists | Pascal · 4 · 1 | BE-16 | Lists match server alerts | **BLOCKED** | BE-16 and BE-18 |
| FE-15 | Push subscription + in-app alerts centre | Pascal · 5 · 1.5 | BE-18 | Push arrives on Android Chrome | **BLOCKED** | BE-18. The FCM web config or VAPID key is needed (R3). |
| FE-16 | Reports & weekly summary dashboard + CSV download | Chris · 5 · 2.5 | BE-19 | Owner sees sales, margin, top sellers, waste, reorder list | **BLOCKED** | BE-19 and BE-20 |
| FE-17 | Sync status indicator + conflict review screen | Chris · 5 · 1 | BE-13 | Pending count visible; flagged conflicts resolvable | **BLOCKED** | BE-13. The pending count can be built after FE-04. The resolution actions must come from the BE-13 contract. |
| FE-18 | Activity log (who changed what, when) | Pascal · 5 · 1 | BE-10 | Every change shows user and time | **BLOCKED** | BE-10, plus a read endpoint for the activity feed (not specified, B7) |
| FE-19 | Empty states, plain-word copy, first-run tips | Waarith · 5 · 1.5 | FE-02 | No accounting jargon anywhere | NOT STARTED | Copy and design come from Waarith. Engineering applies them in each feature batch. |
| FE-20 | Performance pass: code-split, image compression, 3G first load <3 s | Chris · 6 · 1.5 | FE-16 | Lighthouse on throttled 3G: load <3 s | NOT STARTED | Budgets are enforced from FE-03 onward. The final pass comes after FE-16. |
| FE-21 | E2E tests (Playwright) for offline sale, stock-in, count, sync; device testing | Pascal · 6 · 2 | FE-17 | Green on CI + tested on 2 low-end Androids | NOT STARTED | The harness is set up in FE-03. Needs a staging backend (BE-01) and 2 physical devices (Q9). |
| FE-22 | Recipes UI (menu items, ingredients, cost per portion) | Pascal · Pilot · 2.5 | BE-26 | — | **DEFERRED** | P1 |
| FE-23 | Suppliers & purchase orders UI | Chris · Pilot · 2 | BE-25 | — | **DEFERRED** | P1 |
| FE-24 | Location switcher + transfers | Pascal · Pilot · 2 | BE-27 | — | **DEFERRED** | P1 |

**Summary:** 0 VERIFIED · 0 IMPLEMENTED · 0 IN PROGRESS · 14 BLOCKED · 7 NOT STARTED · 3 DEFERRED.
**The critical external blocker is BE-03, the OpenAPI spec and generated TypeScript client.** Every BLOCKED task depends on it, in addition to its own BE task.

---

## 5. Missing backend contracts and dependencies

No backend contract is available to the frontend yet. Per the engineering rules, no endpoint or schema will be invented beyond `POST /sync/events`, which BE-10 names. Each item below is expected to be answered by the BE-03 OpenAPI spec.

| ID | Contract needed from the backend | BE task | Blocks |
|---|---|---|---|
| B0 | **Location of the backend repo, OpenAPI spec and generated TS client; staging URL** | BE-01, BE-03 | All API work |
| B1 | Event envelope and payload schema for each event type: sale, stock-in, adjustment, spoilage, count, product and unit changes. Client UUID version. | BE-02, BE-10 | FE-04, 06, 08, 09, 11, 12, 13 |
| B2 | `POST /sync/events` request and response: per-event acknowledgement or rejection, batch limits, retryable vs permanent errors. Pull endpoint: cursor format and delta payload. | BE-10, BE-12 | FE-04 |
| B3 | How conflict flags are represented, how the client fetches them, and **which resolution actions are allowed** | BE-13 | FE-17 |
| B4 | Auth endpoints, token storage (cookie or bearer), refresh behaviour, and **token expiry while a device is offline** | BE-04 | FE-05, FE-04 |
| B5 | Business onboarding fields; invite mechanism (email, phone or link) and how an invite is accepted | BE-04, BE-06 | FE-05 |
| B6 | Photo upload mechanism and size limits; search endpoint | BE-07 | FE-06 |
| B7 | **Activity log read endpoint.** No BE task defines one. BE-10 only covers ingestion. | — (gap) | FE-18 |
| B8 | **Alerts read endpoint for the in-app alerts centre** and read/unread state. BE-18 covers only the push engine. | BE-18 (partial gap) | FE-14, FE-15 |
| B9 | Reorder level field: per product, and in which unit | BE-07, BE-18 | FE-06, FE-14 |
| B10 | Weekly summary definition: week start and timezone. CSV endpoints. | BE-19, BE-20 | FE-16 |
| B11 | Price model: selling price per selling unit? | BE-07, BE-09 | FE-08, FE-09 |

---

## 6. Inconsistencies found between the documents

| # | Inconsistency | Impact | Proposed handling |
|---|---|---|---|
| D1 | The PRD says the MVP takes about 10 weeks; the Task Plan says 6 weeks (P0 in weeks 1–6). | Schedule only | Follow the Task Plan for sequencing. |
| D2 | **FE-11 "supplier" vs P1 suppliers.** Stock-in records a supplier, but the supplier list and management are P1 (BE-25, FE-23). BE-02 does include a `supplier` table. | Scope creep risk | Show supplier only as the BE-14 contract defines it (probably a free-text name). Build no supplier management until P1. (Q4) |
| D3 | FE-09 lists only FE-04 as a dependency, but its "unit picker" needs units (FE-08 / BE-09). | Sequencing | Build FE-08 before FE-09, as Week 3 of the plan already does. |
| D4 | FE-14 depends on BE-16 (FEFO), but its criterion "Lists match server alerts" needs BE-18 (alerts engine). | Sequencing | Treat BE-18 as an additional dependency. |
| D5 | The PRD user story describes recipes (P1), and the PRD persona "Food vendor" needs recipe deduction. | Scope | Recipes stay DEFERRED (FE-22). |
| D6 | The PRD diagram shows the service worker doing "background sync". The Background Sync API exists only in Chromium browsers. | Fine on Android Chrome; not on iOS Safari | Use Background Sync when available, and always fall back to syncing on app open and when the device comes back online. |

---

## 7. Technical risks

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | **BE-03 is late or not frozen in week 1.** | FE-04 and everything after it stall or need rework | Build the Dexie outbox and engine behind a transport interface. Wire the generated client as soon as it lands. |
| R2 | **Next.js App Router has no built-in service worker.** `next-pwa` is poorly maintained; Serwist is the maintained successor. | Broken offline shell or stale caches | Choose in FE-03 and prove an offline cold start in Playwright. |
| R3 | **The FCM web SDK is large** (Firebase JS adds a lot of bundle weight). | Puts the 5 MB and 3 s-on-3G budgets at risk | Prefer the standard Push API with FCM's VAPID key. Load Firebase only if the backend requires it, and lazy-load it. Agree with the BE-18 owner. |
| R4 | **5 MB bundle and under 3 s on 3G** on 2 GB Android 9. | Fails the NFRs | Bundle-size CI gate from FE-03. Minimal dependencies: no heavy UI or chart libraries. Lighthouse CI on throttled 3G. |
| R5 | **IndexedDB eviction** under storage pressure on low-RAM devices. | Loses unsynced events, which breaks the "never discard" rule | Request `navigator.storage.persist()`, always show the pending count (FE-17), and warn before logout while events are unsynced. |
| R6 | **Token expiry while offline** (JWT + refresh). | An attendant is locked out mid-shift, or events can't be attributed | Needs a decision with the backend (B4). Queued events keep the original user and device. |
| R7 | **Cost and margin leaking to attendants.** | Breaks the PRD role rule | BE-05 strips fields on the server. The client also never stores or renders those fields for attendant sessions. FE-10 is tested against a real attendant token. |
| R8 | **Errors in fractional quantities and money.** | Wrong stock or totals | Integer minor units for money (BE-02). Use the backend's decimal representation for quantities and avoid float arithmetic for display conversions. |
| R9 | **Offline stock count of 50 items** when the server computes the variance (BE-17). | FE-13's criterion is hard to meet | Capture counts offline against the last stock snapshot (BE-12), then show the server's variance after sync. (Q7) |
| R10 | **Device testing needs physical hardware.** | FE-09, FE-20 and FE-21 can't reach VERIFIED | Arrange 2 low-end Androids (Q9). Emulator results are recorded as such. |
| R11 | **Holidays.** A Dec 7 start puts Christmas and New Year in weeks 3–4, which the Task Plan itself flags. | Schedule | A planning decision, recorded here only. |

---

## 8. Proposed implementation sequence

Each batch gets its own branch and focused commits. Each is pushed separately for review.

| Batch | Phase | Tasks | Depends on | Notes |
|---|---|---|---|---|
| 0 | 0 | Audit (this document) | — | Awaiting approval |
| 1a | 1 | FE-03: Next.js + TS + Tailwind scaffold, lint, typecheck, unit-test runner, GitHub Actions CI | — | |
| 1b | 1 | FE-03: manifest, service worker, install prompt, offline app shell, **CI bundle gate (5 MB)**, Playwright harness | 1a | Criterion: installs on Android 9; CI fails if the bundle is over 5 MB |
| 1c | 1 | FE-02: Tailwind tokens and base components (buttons, inputs, list rows, sheets, number keypad, currency display) | FE-01 inputs | Uses Waarith's tokens when available. Neutral placeholders are marked as such until then. |
| 1d | 1 | FE-01 app shell: mobile navigation and route skeleton for the core flows | FE-01 | No business data; empty screens only |
| 2a | 2 | FE-04: Dexie schema, durable outbox, client UUIDs, retry/backoff, sync state machine behind a transport interface, unit tests | 1a | Testable without the backend |
| 2b | 2 | FE-04: real push/pull via the generated client; FE-17 pending-count indicator | **BE-03, BE-10, BE-12** | |
| 3 | 3 | FE-05 → FE-10 → FE-06 → FE-07 | BE-04–BE-08 | |
| 4 | 4 | FE-08 → FE-09 | BE-09, FE-04 | Time the 3-tap / <5 s criterion on a device |
| 5 | 5 | FE-11 → FE-12 → FE-13 → FE-14 → FE-18 | BE-14–BE-18, B7 | |
| 6 | 6 | FE-17 conflict review → FE-15 → FE-16 | BE-13, BE-18–BE-20, B3, B8 | |
| 7 | 7 | FE-19 final sweep, FE-20, FE-21 | All | |

---

## 9. Unresolved product decisions

| # | Question | Affects |
|---|---|---|
| Q1 | FE-01 and FE-02 are owned by Waarith (design). Where do the wireframes, hi-fi screens and tokens live (Figma link?), and should engineering wait for them or build with neutral placeholders? | FE-01, FE-02, FE-19 |
| Q2 | Product name and branding. The PRD says "Working name: TBD" and the repo is "Neo-lab". What name, icon and colours go in the manifest? | FE-03 |
| Q3 | Package manager (npm or pnpm) and hosting target for the PWA (Vercel or self-hosted). | FE-03 |
| Q4 | What does "supplier" in stock-in (FE-11) mean in P0: a free-text name on the batch, or a pick from a supplier list (P1)? | FE-11 |
| Q5 | Launch market: Nigeria or diaspora (UK/US)? An open PRD question, due by the end of week 1. It affects the default currency, phone/email login and copy. | FE-05, FE-19 |
| Q6 | Can managers see cost, margin and write-off value? The PRD restricts only attendants. FE-12 says "value shown to owner". | FE-10, FE-12, FE-16 |
| Q7 | Stock count offline: is it acceptable to capture counts offline and review the variance after sync (server-computed per BE-17), or must the variance be previewed offline? | FE-13 |
| Q8 | Quick Sale favourites: set per business or per user, and how many? One item per sale, or a basket? | FE-09 |
| Q9 | Which two physical low-end Android devices are used for FE-21 and FE-09 timing? | FE-09, FE-20, FE-21 |
| Q10 | Should the two requirement `.docx` files be committed to the repo (for example `docs/requirements/`)? | Traceability |

---

## 10. Batch log

### Batch 0 — Phase 0 audit (2026-12-06)
- **Work:** Inspected the full repository and read both source documents, including the PRD's architecture and release-plan diagrams. Created this tracker with FE IDs, owners, dependencies and verbatim "Done when" criteria from the Task Plan.
- **Files changed:** `docs/FRONTEND_IMPLEMENTATION_TRACKER.md` (new, then revised after the source documents arrived).
- **Tests run:** None. Documentation only; no test tooling exists yet.
- **Blockers:** BE-03 (OpenAPI spec and typed client) and the other BE tasks listed in §4; contract gaps B7 (activity feed) and B8 (alerts read endpoint).
- **Next recommended task:** FE-03 batch 1a. It has no dependencies, and FE-04 (the critical path) depends on it.
