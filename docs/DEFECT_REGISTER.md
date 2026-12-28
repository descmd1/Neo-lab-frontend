# Defect register: Afro Food Inventory PWA (post-build audit)

| | |
|---|---|
| Audit date | 6 Dec 2026 |
| Code audited | `main` at commit `6f0b901` (no uncommitted source changes) |
| Source of truth | *PRD: Inventory Management Tool for Small Afro Food Businesses* (30 Nov 2026) and *Afro Food Inventory — MVP Task Plan* |
| Environment | Windows 11, Node 24.21, Vitest 5.1 with fake IndexedDB, in-browser **mock backend** only. No real backend, browser automation, Lighthouse or Android device was available. |
| Evidence | [`docs/audit-evidence/`](audit-evidence/) holds gate logs and the audit test files. Test IDs (`AUD-…`) refer to [`failure-scenarios.audit.ts`](audit-evidence/failure-scenarios.audit.ts) and [`seed-future.audit.ts`](audit-evidence/seed-future.audit.ts). |

No defects have been fixed. Every fix waits for approval.

## Severity scale

| Severity | Meaning |
|---|---|
| **Critical** | Blocks a pilot: shops cannot use the product, or a P0 requirement cannot be met at all. |
| **High** | Wrong stock or money figures, a role-restriction breach, or a missing P0 capability. |
| **Medium** | A requirement is partly met, or there is a real risk with a workaround. |
| **Low** | Cosmetic issues, demo-only issues, or issues the UI already prevents. |

**Type**: *Defect* means built code behaves wrongly. *Gap* means a P0 requirement has not been built or cannot be verified yet.

## Summary

| ID | Severity | Type | Title | Task | Evidence |
|---|---|---|---|---|---|
| DEF-001 | Critical | Gap | No sign-in, sign-up, business setup or staff invites; the production build cannot be used | FE-05 | Code inspection |
| DEF-002 | Critical | Gap | No real backend: the HTTP client has never run against an API, and the contract is not frozen | FE-04 and all | Code inspection |
| DEF-003 | High | Defect | Undoing a sale while it is being sent leaves the sale on the server | FE-09 / FE-04 | AUD-OFF-05 ✗ |
| DEF-004 | High | Defect | An attendant can resolve stock conflicts (adjust stock, void sales) through the API | FE-10 / FE-17 | AUD-RBAC-05 ✗ |
| DEF-005 | High | Defect | Cost data stays on a shared phone after a user or role change; there is no sign-out or wipe | FE-10 / FE-05 | AUD-RBAC-06 ✗ |
| DEF-006 | High | Gap | No push alerts and no in-app alerts centre | FE-15 | Code inspection |
| DEF-007 | High | Gap | No activity log ("who changed what, when") | FE-18 | Code inspection |
| DEF-008 | High | Gap | No Playwright E2E tests and no real-device testing | FE-21 | Code inspection |
| DEF-009 | Medium | Defect | The lint gate is not configured and cannot run | FE-03 / FE-21 | `lint.txt` |
| DEF-010 | Medium | Defect | An expired login token (401) permanently rejects queued catalogue changes | FE-04 | AUD-ENG-01 ✗ |
| DEF-011 | Medium | Defect | The catalogue has only 18 items, so "30 products from the catalogue" can't be met; there is no bulk-add request | FE-07 | AUD-ACC-FE07 ✗ |
| DEF-012 | Medium | Defect | Events stamped in the future (wrong phone clock) are accepted silently and can override counts | FE-04 / BE-10 | Code inspection + AUD-OFF-06 |
| DEF-013 | Medium | Defect | Text colour contrast below WCAG AA on secondary text and warning badges | FE-02 / FE-19 | Contrast calculation |
| DEF-014 | Medium | Gap | No first-run tips | FE-19 | Code inspection |
| DEF-015 | Medium | Gap (decision) | Data on the phone (IndexedDB, login tokens) is not encrypted at rest | PRD Security | Code inspection |
| DEF-016 | Low | Defect | Demo seed contains deliveries dated later "today" | Mock / demos | AUD-SEED-01 ✗ |
| DEF-017 | Low | Defect | A rejected new product stays visible on the phone until a full re-sync | FE-06 | AUD-ENG-02 ✗ |
| DEF-018 | Low | Defect | Some jargon remains ("Batches", "earliest batch", "Cost of goods sold") | FE-19 | Copy scan |
| DEF-019 | Low | Defect | Sync loop cleanup leaves the `offline` listener attached | FE-04 | Code inspection |
| DEF-020 | Low | Defect | Browser `confirm()` used for destructive actions | FE-06 / FE-13 | Code inspection |

Totals: **2 Critical, 6 High, 7 Medium, 5 Low** (20 items: 12 defects, 8 gaps).

---

## Critical

### DEF-001: No sign-in, sign-up, business setup or staff invites
- **Severity / type:** Critical, Gap. **Task:** FE-05 (P0). PRD: Users & roles; multi-currency ("one currency per business").
- **Acceptance criterion:** "New owner set up in < 2 min" (FE-05).
- **Files:** [`src/components/AppShell.tsx`](../src/components/AppShell.tsx) lines 18–21 (mock auto-sign-in) and 39–46 (placeholder); [`src/lib/auth/session.ts`](../src/lib/auth/session.ts).
- **Reproduce:**
  1. Build with `NEXT_PUBLIC_API_MODE=http`.
  2. Open the app.
- **Expected:** a sign-up / login screen, then business name and currency setup, then the ability to invite staff.
- **Actual:** the page shows only "Sign in — Sign-in and onboarding screens are FE-05 (Pascal)…", with no form. In mock mode the shell signs everyone in as the demo **owner** (`setSession(demoSession('owner'))`). There is no way to choose a currency, invite staff, or sign out.
- **Impact:** nobody can use the production build, and the role restrictions can't be exercised with real accounts.
- **Recommended correction:**
  - Build FE-05 against the agreed `POST /auth/signup`, `POST /auth/login`, `POST /staff/invites` and `POST /auth/accept-invite`.
  - Add sign-out, which must also fix DEF-005.
  - Remove the mock auto-sign-in from production builds.

### DEF-002: No real backend; contract not frozen
- **Severity / type:** Critical, Gap. **Tasks:** all tasks that depend on BE-03…BE-21.
- **Criteria affected:**
  - FE-04: "Events created offline reach **server** once online."
  - FE-14: "Lists match server alerts."
  - FE-16 / BE-19: report accuracy.
- **Files:** [`src/lib/api/http-client.ts`](../src/lib/api/http-client.ts); [`src/lib/api/contract.ts`](../src/lib/api/contract.ts).
- **Expected:** the PWA runs against the Nest.js API on staging, with the OpenAPI-generated client (BE-03).
- **Actual:**
  - Every automated test, and every check in this audit, ran against the in-browser mock server.
  - `HttpApiClient` has never been called against a real API.
  - `contract.ts` is still the frontend's proposal.
  - `product.create`, `product.delete` and `POST /products` are marked **PROPOSED**.
  - `POST /uploads/photo`, the auth sign-up and invite endpoints, `POST /push/subscriptions` and `GET /activity` are not agreed.
- **Impact:** no claim about persistence, server-side role enforcement, report accuracy or sync performance can be made for production.
- **Recommended correction:**
  1. Freeze the contract with the backend lead.
  2. Generate the typed client.
  3. Point a staging build at the API.
  4. Re-run the sync, role and report tests against staging (see the test plan in the release readiness report).

---

## High

### DEF-003: Undoing a sale while it is being sent leaves the sale on the server
- **Severity / type:** High, Defect. **Tasks:** FE-09 (undo), FE-04 (outbox).
- **Files:**
  - [`src/lib/sync/actions.ts`](../src/lib/sync/actions.ts) `undoSale()`, lines 58–69.
  - [`src/lib/sync/engine.ts`](../src/lib/sync/engine.ts) `pushOutbox()`, lines 97–137.
- **Reproduce (automated, AUD-OFF-05):**
  1. Record a sale of 4 cups of garri (1 kg).
  2. Set the network latency to 150 ms.
  3. Start `pushOutbox()`.
  4. 30 ms later, call `undoSale()`.
  5. Sync again and read the server stock.
- **Reproduce (manually):** on a slow connection, sell an item and tap **Undo** on the toast within 1–3 seconds.
- **Expected:** the undone sale has no effect on stock or sales. It is either never stored on the server, or it is stored and then voided.
- **Actual:** `undoSale` returned `'removed'` and deleted the local outbox entry. The server had already received the sale, and no void was ever sent. Server stock was **94 instead of 95**. The phone shows the sale as undone, but the shop's stock and sales figures on every other device include it. Output: `expected { how: 'removed', serverQty: 94 } to deeply equal { how: 'removed', serverQty: 95 }`.
- **Why it happens:** `pushOutbox` reads entries with status `pending` and keeps them `pending` while the request is in flight. `undoSale` treats `pending` as "not yet sent".
- **Recommended correction:** mark entries as `sending` (or track the in-flight IDs) before the request. In `undoSale`, delete only entries that are truly unsent; otherwise send a `sale_void`. Add AUD-OFF-05 to the repo's test suite.

### DEF-004: An attendant can resolve stock conflicts through the API
- **Severity / type:** High, Defect, in the mock server and the contract. **Tasks:** FE-10, FE-17; BE-05 / BE-13.
- **PRD:** "attendants can't see cost or margin or **delete records**". Contract rule 6: attendants "cannot send `adjustment` events or mutations".
- **Files:**
  - [`src/lib/api/mock/server.ts`](../src/lib/api/mock/server.ts) `resolveConflict()`, lines 285–312, which has no role check.
  - [`docs/FRONTEND_PLAN.md`](FRONTEND_PLAN.md) contract rules, which do not mention conflict resolution.
- **Reproduce (automated, AUD-RBAC-05):**
  1. Two devices oversell garri, which creates a `negative_stock` conflict.
  2. Call `resolveConflict(id, { action: 'adjust', qtyBase: 999 })` with an **attendant** session.
- **Expected:** `403 Forbidden`.
- **Actual:** the call succeeds and no error is raised. The server writes a `count` event that sets stock to 999. The `void` action would cancel another user's sale, which is effectively deleting a record.
- **Mitigation present:** the Sync screen hides the resolve buttons from attendants (`useCan('adjustStock')`), but the API doesn't enforce it.
- **Recommended correction:** add to the contract that conflict resolution requires the owner or manager role. Enforce it in the mock server now and in BE-05/BE-13, then add an API-level test.

### DEF-005: Cost data stays on a shared phone after a user or role change
- **Severity / type:** High, Defect. **Tasks:** FE-10 ("attendant view shows no cost anywhere"), FE-05.
- **Files:**
  - [`src/lib/sync/engine.ts`](../src/lib/sync/engine.ts) `applyPull()`.
  - [`src/lib/auth/session.ts`](../src/lib/auth/session.ts).
  - [`src/app/more/page.tsx`](../src/app/more/page.tsx) (the demo role switch resets the sync cursor; nothing else does).
- **Reproduce (automated, AUD-RBAC-06):**
  1. Pull as the owner.
  2. Call `setSession(attendant)`.
  3. Run a normal (delta) pull.
  4. Read the IndexedDB `batches` and `stock` tables.
- **Expected:** no cost fields remain on the device once an attendant is signed in.
- **Actual:** **43 cost values** remain (`costPerBaseMinor`, `valueMinor`, `lastCostPerBaseMinor`). The UI hides them, but anyone with browser dev tools on that phone can read them. Phones are commonly shared between owner and staff.
- **Recommended correction:** on sign-in, sign-out or role change, clear the server-owned tables and the cursor, then do a full pull. Only keep the outbox if it belongs to the same business, and decide what to do with an unsynced outbox from the previous user. Add AUD-RBAC-06 to the suite.

### DEF-006: No push alerts and no in-app alerts centre
- **Severity / type:** High, Gap. **Task:** FE-15 (P0). PRD Alerts (P0): "Low-stock and near-expiry alerts via push." User story: "I get alerted when an item drops below its reorder level or is 3 days from expiry."
- **Acceptance criterion:** "Push arrives on Android Chrome."
- **Files:** [`public/sw.js`](../public/sw.js) has `push` and `notificationclick` handlers. Nothing in `src/app` or `src/components` calls `pushManager.subscribe`, `listAlerts` or `Notification` (confirmed with a code search).
- **Actual:** no subscription flow and no alerts screen. The FE-14 lists exist but only show when someone opens the app.
- **Recommended correction:** agree `POST /push/subscriptions`. Build the opt-in, subscription, and an alerts centre fed by `GET /alerts`. Test on a real Android device with BE-18.

### DEF-007: No activity log
- **Severity / type:** High, Gap. **Task:** FE-18 (P0). PRD Stock movements: "every change logged with user and timestamp".
- **Acceptance criterion:** "Every change shows user and time."
- **Actual:** events carry `userId` and `occurredAt` (see `contract.ts`), so the data exists, but there is no screen showing it. `GET /activity` is still only a proposal in `FRONTEND_PLAN.md`.
- **Recommended correction:** agree `GET /activity`, then build the screen with filters for product, person and type. Hide cost from attendants.

### DEF-008: No E2E tests and no device testing
- **Severity / type:** High, Gap. **Task:** FE-21 (P0).
- **Acceptance criterion:** "Green on CI + tested on 2 low-end Androids."
- **Actual:**
  - `@playwright/test` is not a dependency (it appears in `package-lock.json` only as an optional peer of Next).
  - There is no Playwright config, no E2E specs, and no E2E step in CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)).
  - `data-testid` attributes exist in the screens.
  - No device test records exist.
- **Recommended correction:** add Playwright with E2E specs for offline sale, stock-in, count and two-device sync, plus a CI job. Run them on two physical low-end Android phones and record the results.

---

## Medium

### DEF-009: Lint gate not configured
- **Severity / type:** Medium, Defect. **Tasks:** FE-03 (CI), FE-21.
- **Reproduce:** run `npm run lint`.
- **Expected:** ESLint runs and reports results.
- **Actual:** `next lint` stops at an interactive "How would you like to configure ESLint?" prompt and exits with code 1 (see [`lint.txt`](audit-evidence/lint.txt)). It also reports that `next lint` is deprecated. There is no ESLint config, and CI has no lint step. Source files contain `eslint-disable` comments for rules that never run.
- **Recommended correction:** add an `eslint.config.mjs` with `eslint-config-next` using the ESLint CLI, fix what it finds, and add `npm run lint` to CI.

### DEF-010: An expired token (401) permanently rejects queued catalogue changes
- **Severity / type:** Medium, Defect. **Task:** FE-04.
- **File:** [`src/lib/sync/engine.ts`](../src/lib/sync/engine.ts) lines 105–110. For mutations, any `ApiError` is marked rejected; for events, a 401 is rethrown and retried (line 130).
- **Reproduce (automated, AUD-ENG-01):** make the API client's `applyMutation` throw `ApiError(401)`, queue a product change, then push.
- **Expected:** the change stays `pending` and is retried after the token is refreshed.
- **Actual:** status becomes `rejected`. The edit only lands if someone notices it on the Sync screen and taps "Try again".
- **Recommended correction:** treat 401 on mutations the same as on events (rethrow, so the cycle backs off and retries), and add AUD-ENG-01 to the suite.

### DEF-011: Catalogue too small for the FE-07 target; no bulk request
- **Severity / type:** Medium, Defect. **Task:** FE-07, relying on BE-08.
- **Acceptance criteria:** "30 products added in < 20 min" (FE-07); BE-08: "30 products added in one request". PRD success metric: "Time to add first 30 products < 20 minutes".
- **Files:** [`src/lib/api/mock/seed.ts`](../src/lib/api/mock/seed.ts) `catalogueTemplates()`; [`src/lib/sync/actions.ts`](../src/lib/sync/actions.ts) `createProducts()`.
- **Actual:**
  - The catalogue has **18** templates (AUD-ACC-FE07: `expected 18 to be greater than or equal to 30`). An owner can't reach 30 products from the picker alone.
  - Bulk add queues **one `product.create` mutation per product**, which means 30 HTTP calls, not the single bulk request BE-08 defines.
  - The mock demo shop already owns all 18 templates, so the picker shows everything as "Already added" and can't be demonstrated without resetting to an empty shop.
- **Note:** the 18 items include every catalogue item the PRD names (garri, egusi, ogbono, crayfish, stockfish, palm oil, yam, plantain). The real catalogue seed is backend work (BE-08), so the backend's list may be longer.
- **Recommended correction:** agree a bulk endpoint (`POST /products/bulk` or `product.createMany`) and a catalogue of at least 30 items with the backend lead. Then run a timed usability test of adding 30 products.

### DEF-012: Future-dated events are accepted silently
- **Severity / type:** Medium, Defect (risk). **Tasks:** FE-04 / BE-10 / BE-13.
- **File:** [`src/lib/api/mock/server.ts`](../src/lib/api/mock/server.ts) `validate()` lines 147–160 only checks that the timestamp parses.
- **Scenario:** a phone's clock is set hours or days ahead. Its sales are stamped in the future. Projection orders by `occurredAt` (contract rule 3), so those sales apply *after* a stock count made later in real time. The count is then wrong until the clock is fixed. AUD-OFF-06 showed this behaviour, using seed data dated later today (see DEF-016): six counted products came out higher than counted after sync.
- **Expected:** events stamped well beyond server time are flagged as conflicts, or clamped and flagged. The PRD says conflicts are resolved by the event log, "never overwrite".
- **Recommended correction:** add a contract rule: if `occurredAt` is more than N minutes ahead of server time, flag an `out_of_order` conflict and order the event by receive time. Show the phone's clock skew on the Sync screen.

### DEF-013: Text contrast below WCAG AA
- **Severity / type:** Medium, Defect. **Tasks:** FE-02 (tokens), FE-19.
- **File:** [`tailwind.config.ts`](../tailwind.config.ts).
- **Evidence (computed with the WCAG 2.x formula):**

  | Pair | Ratio | AA normal text (4.5:1) |
  |---|---|---|
  | `ink-faint` #8d857a on white | 3.64 | ✗ |
  | `ink-faint` on `surface` | 3.58 | ✗ |
  | `ink-faint` on `surface-sunk` | 3.23 | ✗ |
  | `warn-600` on `warn-100` (warning badges) | 4.29 | ✗ |
  | `ink-soft`, `danger`, `brand` pairs | 4.83–9.50 | ✓ |

  `text-ink-faint` is used 48 times, mostly for 12–14 px secondary text such as stock left, units and timestamps. Shop phones are often used in bright light.
- **Recommended correction:** darken `ink-faint` to about #6f685e (around 5:1) and `warn-600` to about #8f5300. This is a token-only change, ideally confirmed in Waarith's UI kit.

### DEF-014: No first-run tips
- **Severity / type:** Medium, Gap. **Task:** FE-19 ("Empty states, plain-word copy, first-run tips").
- **Actual:** empty states exist on every built screen, but a code search found no first-run or onboarding tips. This depends on FE-05 and FE-02.
- **Recommended correction:** add short first-run tips (for example on Sell, Count and Delivery) once onboarding exists.

### DEF-015: Data on the phone is not encrypted at rest
- **Severity / type:** Medium, Gap that needs a decision. PRD Security: "encrypted data in transit and at rest". Compliance: NDPA / GDPR.
- **Files:**
  - [`src/lib/db/local-db.ts`](../src/lib/db/local-db.ts): IndexedDB in plain form.
  - [`src/lib/auth/session.ts`](../src/lib/auth/session.ts): access and refresh tokens in `localStorage`.
- **Actual:** stock, sales, supplier phone numbers and (for owners) costs are stored unencrypted in the browser. BE-21 covers server-side encryption, but the PRD statement does not exclude the device.
- **Recommended correction:** the product owner and backend lead should decide whether OS-level device encryption is acceptable for "at rest" on the phone. At minimum:
  - keep the refresh token short-lived;
  - wipe local data on sign-out (DEF-005);
  - record the decision in the compliance notes.

---

## Low

### DEF-016: Demo seed contains deliveries dated later "today"
- **Severity / type:** Low, Defect (mock and demos only).
- **File:** [`src/lib/api/mock/seed.ts`](../src/lib/api/mock/seed.ts) `buildSeed()` (`at(day, hour)` for today's events).
- **Evidence (AUD-SEED-01, run at 02:34 UTC):** 6 `stock_in` events are dated in the future, the latest at 06:37 UTC.
- **Impact:** early-morning demos show stock that "arrived" later today. A stock count during a demo ends up higher than counted after sync (AUD-OFF-06). Week-4 gate demos could be misleading.
- **Recommended correction:** cap seeded event times at "now".

### DEF-017: A rejected new product stays visible until a full re-sync
- **Severity / type:** Low, Defect. **Task:** FE-06.
- **Reproduce (AUD-ENG-02):** with an attendant session, create a product through the actions API, then push (it is rejected with 403) and do a delta pull.
- **Expected:** the product disappears, or is clearly marked as not saved.
- **Actual:** the product stays in the product list and on the Sell screen.
- **Mitigation:** the UI never lets attendants create products. The same thing would happen on any other server rejection, for example a duplicate name enforced by the backend.
- **Recommended correction:** when a `product.create` is rejected, remove the optimistic product (or mark it) and show the reason on the Sync screen.
- **Revised (Dec 2026):** removing it lost the sales already recorded for it. A refused product now stays on the phone, marked "Not accepted"; everything recorded for it is held until the person renames it, uses the shop's existing product, or throws it all away together. Tests: AUD-ENG-02, `tests/refused-products.test.ts`, `e2e/refused-products.demo.spec.ts`.

### DEF-018: Remaining jargon
- **Severity / type:** Low, Defect. **Task:** FE-19 ("No accounting jargon anywhere").
- **Found:**
  - "Batches" stat label on [`src/app/attention/page.tsx`](../src/app/attention/page.tsx) line 58.
  - "comes off the earliest batch" on [`src/app/spoilage/page.tsx`](../src/app/spoilage/page.tsx) line 130.
  - "Cost of goods sold" in the summary CSV produced by [`src/lib/api/mock/server.ts`](../src/lib/api/mock/server.ts) line 374. The real CSV is BE-20, but the wording should be agreed.
- **Recommended correction:** use "Deliveries" or "Lots", "the oldest stock", and "Cost of what you sold".

### DEF-019: Sync loop cleanup leaves the `offline` listener attached
- **Severity / type:** Low, Defect. **File:** [`src/lib/sync/engine.ts`](../src/lib/sync/engine.ts) `startSyncLoop()`, line 191. The `offline` handler is an inline arrow function and is never removed.
- **Impact:** a small leak when a user signs in and out repeatedly (once FE-05 exists).
- **Recommended correction:** keep a reference to the handler and remove it in the cleanup.

### DEF-020: Browser `confirm()` for destructive actions
- **Severity / type:** Low, Defect. **Files:** [`src/app/products/edit/page.tsx`](../src/app/products/edit/page.tsx) line 125 (delete product) and [`src/app/count/page.tsx`](../src/app/count/page.tsx) line 169 (stop count).
- **Impact:** inconsistent styling, and some installed-PWA WebViews suppress `confirm()`.
- **Recommended correction:** replace it with a confirm dialog from the UI kit (FE-02).

---

## Checked and found working (not defects)

These failure scenarios were specifically tested and passed against the mock backend:

| Test | Scenario | Result |
|---|---|---|
| AUD-OFF-01 | Offline sales survive an app restart (IndexedDB closed and reopened) and sync exactly once | ✓ |
| AUD-OFF-02 | Crash after push but before pull; restart and resend creates no duplicate | ✓ |
| AUD-OFF-03 | Network fails mid-sync; entries stay `pending`, attempts are counted, and they succeed later | ✓ |
| AUD-OFF-04 | Two concurrent pushes of the same outbox do not double-count | ✓ |
| AUD-OFF-06 (main part) | 50-item count submitted fully offline; all 50 local levels correct; synced with no rejections | ✓ (the final assertion failed only because of DEF-016 / DEF-012) |
| AUD-SYNC-01 | Three devices oversell the same item offline; all sales kept, a `negative_stock` conflict flagged, all devices agree on the stock figure | ✓ |
| AUD-RBAC-01 | Attendant pull contains no cost fields | ✓ |
| AUD-RBAC-02 | Attendant gets 403 on reports and all three CSV exports; cost history is empty | ✓ |
| AUD-RBAC-03 | Attendant's product delete is rejected by the server | ✓ |
| AUD-RBAC-04 | Attendant can void only their own sale within 10 minutes (another user's sale and an old sale are both rejected) | ✓ |
| AUD-ACC-FE14 | Expiring and low-stock lists match the server alerts exactly | ✓ |
| AUD-ACC-FE11 | A delivery for a product created offline syncs in the right order | ✓ |
