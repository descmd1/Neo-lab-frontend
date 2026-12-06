# Frontend plan — Afro Food Inventory PWA

Source of truth: *PRD: Inventory Management Tool for Small Afro Food Businesses* (30 Nov 2026) and *Afro Food Inventory MVP Task Plan*. Owner of all frontend tasks: **Joel Iziren**.

## Approach: build against a mock UI/API, swap in the real backend later

The app is built against the **API contract the backend will expose**, not against the backend itself.

```
screens ──► src/lib/sync/actions.ts (writes) ──► IndexedDB outbox ──► sync engine ──► ApiClient
        ◄── src/lib/hooks (live reads)       ◄── IndexedDB snapshot ◄──────────────── ApiClient
                                                                  ApiClient = MockApiClient | HttpApiClient
```

- `src/lib/api/contract.ts` — every request/response type. This is the frontend's proposal for **BE-03**. When Timi publishes the OpenAPI spec + generated client, replace these types with re-exports from it and fix compile errors in `http-client.ts` only.
- `src/lib/api/http-client.ts` — the **only** file that knows endpoint paths (listed at the top of the file).
- `src/lib/api/mock/`: **demo and test only**, never in a production build (loaded by `initApi()` behind a build-time check; enforced by ESLint, `tests/architecture.test.ts` and the bundle guard). An in-browser fake backend implementing BE-05, 10–13, 16, 18–20 and 25: idempotent ingestion, replay projection, cursor pulls, conflict flags, FEFO, alerts, reports, CSV export and attendant field-stripping. It comes with a seeded demo shop ("Mama Ngozi Foods", NGN, 18 products, 4 weeks of history).
- Builds: `npm run build` = **production** (`http`, real API, `NEXT_PUBLIC_API_URL=…`); `npm run build:demo` / `npm run dev` = mock. Session and token storage: [SESSION_SECURITY.md](SESSION_SECURITY.md).
- `src/lib/domain/projection.ts` — the FEFO and event-replay rules. The same code runs on the phone and in the mock server. The backend can port it 1:1 and use `tests/projection.test.ts` and `tests/reports.test.ts` as acceptance tests.

### Contract rules the backend must honour
1. Money is an integer in minor units (`*Minor`). Quantities are decimals in the product's base unit (`*Base`), stored as numeric(14,4).
2. Stock event IDs are generated on the device. `POST /sync/events` must treat a repeated ID as a **duplicate** (return it in `duplicates`), never as an error.
3. Projection order is `(occurredAt, id)`. A `count` event sets stock **as of its time**, so later sales apply on top.
4. Overselling is kept and flagged (`negative_stock` conflict), never overwritten. A later stock-in covers loose negative stock.
5. Responses for attendants omit every cost field (`costPerBaseMinor`, `valueMinor`, `lastCostPerBaseMinor`, `expectedCostPerUnitMinor`, report cost fields).
6. Attendants may `sale_void` only their own sale within 10 minutes. They cannot send `adjustment` events or mutations.
7. Mutations (catalogue/supplier edits) carry an `Idempotency-Key` header.

## Task status

Statuses follow [FRONTEND_REMEDIATION_PLAN.md](FRONTEND_REMEDIATION_PLAN.md) §3. **VERIFIED (LOCAL)** means the local acceptance checks passed (unit or integration tests and a browser E2E test against the mock), with no open Critical or High defect. Mock results are never counted as server results. Device, real-backend and timed checks are listed separately in the [frontend completion report](FRONTEND_COMPLETION_REPORT.md).

Last updated: **after Batch 0** (6 Dec 2026).

| ID | Task (MVP Task Plan) | Status | Open defects | Notes |
|---|---|---|---|---|
| FE-01 | Wireframes | BLOCKED (design) | — | Design deliverable |
| FE-02 | UI kit tokens + hi-fi screens | IN PROGRESS | DEF-013 | Tokens are placeholders |
| FE-03 | PWA scaffold, manifest, SW, installable, < 5 MB budget in CI | **VERIFIED (LOCAL)** | — | Batch 0: production build 1.29 MB, no mock or dev code (guard, plus negative tests); production E2E smoke passes. External: Android 9 install; first CI run |
| FE-04 | Offline data layer and sync engine | IMPLEMENTED | DEF-003 (High), 010, 012, 019 | Batch 0 fixed DEF-022/023 (bounded, single-flight renewal; expiry keeps data) |
| FE-05 | Auth and onboarding | IN PROGRESS | DEF-001 (Critical) | Batch 0: FE-05.1 session/token abstraction done. Screens in Batch 2 |
| FE-06 | Products | IMPLEMENTED | DEF-017, 020 | — |
| FE-07 | Catalogue picker | IMPLEMENTED (criterion not met) | DEF-011 | 18 templates < 30 |
| FE-08 | Units editor | IMPLEMENTED | — | — |
| FE-09 | Quick Sale | IMPLEMENTED | DEF-003 (via FE-04) | Offline sale covered by E2E smoke |
| FE-10 | Role-aware UI | IN PROGRESS | DEF-005 (High), 004 | — |
| FE-11 | Stock-in (delivery) | IMPLEMENTED | — | — |
| FE-12 | Spoilage / adjustment | IMPLEMENTED | DEF-018 | — |
| FE-13 | Stock count | IMPLEMENTED | DEF-016, 020 | — |
| FE-14 | Near-expiry and low-stock lists | IMPLEMENTED | — | — |
| FE-15 | Push subscription + alerts centre | NOT STARTED | DEF-006 (High) | Batch 3 |
| FE-16 | Reports + CSV | IMPLEMENTED | DEF-018 | — |
| FE-17 | Sync status + conflict review | IMPLEMENTED | DEF-004, 012 | Batch 0: "Sign in again" state on the sync pill |
| FE-18 | Activity log | NOT STARTED | DEF-007 (High) | Batch 4 |
| FE-19 | Empty states, plain-word copy, first-run tips | IN PROGRESS | DEF-014, 018 | — |
| FE-20 | Performance pass | IN PROGRESS | — | Batch 0 removed mock code from production builds |
| FE-21 | Playwright E2E + device testing | IN PROGRESS | DEF-008 (High, partly addressed) | Batch 0: ESLint (DEF-009 fixed), Playwright harness, 4 smoke tests. Full suite in Batch 6 |
| FE-22/23/24 | Recipes, suppliers & POs, locations (P1) | Not in MVP | — | — |

**Counts:** VERIFIED (LOCAL) 1 · IMPLEMENTED 11 · IN PROGRESS 6 · NOT STARTED 2 · BLOCKED 1.

### Remediation subtasks

| Subtask | Parent | Batch | Defect | Status | Evidence |
|---|---|---|---|---|---|
| FE-21.1 ESLint flat config, import restrictions, CI lint step | FE-21 | 0 | DEF-009 | **Done**: lint passes; restriction negative control fails as intended | `remediation-evidence/batch-0/lint.txt` |
| FE-03.1 Mock isolation (dynamic import, dev-tools module, connectivity abstraction, bundle guard) | FE-03 | 0 | DEF-021 | **Done** | `bundle-inspection.txt`, `bundle-guard-negative.txt`, `tests/architecture.test.ts` |
| FE-05.1 Session and token abstraction (memory access token; refresh store: temporary storage / HttpOnly cookie) | FE-05 | 0 | DEF-015 (frontend part) | **Done** (cookie mode unverified until backend support) | `tests/auth.test.ts` AUD-AUTH-05/06; [SESSION_SECURITY.md](SESSION_SECURITY.md) |
| FE-04.1 Single-flight, bounded renewal; session-expired state and re-sign-in | FE-04 | 0 | DEF-022, DEF-023 | **Done** | AUD-AUTH-01…04, 07, 08, 09; `before-fix.txt`; E2E expiry smoke |
| FE-21.2 Playwright harness + smoke tests | FE-21 | 0 | DEF-008 (start) | **Done** | `e2e-smoke.txt` (4/4) |
| FE-04.2–04.4, FE-06.1, FE-17.1, FE-10.1, FE-13.1 | various | 1 | DEF-003, 004, 010, 012, 016, 017, 019 | Not started | — |
| FE-05.2–05.4, FE-04.5, FE-10.2 | FE-05, FE-04, FE-10 | 2 | DEF-001, 005 | Not started | — |
| FE-15.1–15.3 | FE-15 | 3 | DEF-006 | Not started | — |
| FE-18.1–18.3 | FE-18 | 4 | DEF-007 | Not started | — |
| FE-07.1–07.3, FE-02.1, FE-19.1–19.2, FE-06.2/FE-13.2 | various | 5 | DEF-011, 013, 014, 018, 020 | Not started | — |
| FE-21.3–21.5, FE-10.3, FE-20.1 | FE-21, FE-10, FE-20 | 6 | DEF-008 | Not started | — |

## Contract additions needed for the remaining tasks
Agree these with Timi before building:
- **FE-05**: `POST /auth/signup {ownerName, phone, password, businessName, currency}` → Session; `POST /staff/invites {name, phone, role}` → Invite with 6-digit code; `POST /auth/accept-invite`.
- **FE-06/07**: mutations `product.create {productId, product}` → `POST /products` and `product.delete {productId}` → `DELETE /products/:id` (soft delete). *Implemented in the contract, mock server and `http-client.ts` as a proposal — still to confirm with Timi.* `POST /uploads/photo` → URL is not built yet: for now `photoUrl` holds a compressed JPEG data URL (≤480 px, ~20–60 KB) sent in `product.create` / `product.update`. `GET /catalogue/templates`.
- **FE-15**: `POST /push/subscriptions {endpoint, keys}`.
- **FE-18**: `GET /activity?before&limit&productId&userId&type` → `{entries:[{event, userName, productName, valueMinor?}], next}`.
- **FE-22**: `Recipe {id, name, priceMinor, ingredients[{productId, unitId, qty}]}`; a menu sale is recorded as one `sale` event per ingredient, all sharing `recipeSaleId`.
- **FE-24**: optional `locationId` on every event; `pull(cursor, locationId)`; transfer = `adjustment(-, reason 'transfer')` at the source location + `stock_in(transferId)` at the destination.

## Week gates you can demo now
- **Week 3 — offline sale on 2 devices, synced and merged**: open `/` and `/?device=B` in two tabs. Go to More → Network → Offline in both and sell the last items of the same product on each. Switch both back online: both sales are kept and the Sync screen flags "Sold more than we had". This is covered by `tests/sync.test.ts`.
- **Week 4 — delivery → FEFO sale → count variance**: Home → Record delivery (add a batch with an expiry date) → Sell (the earliest-expiring batch goes first) → Count (review shows the variance). FEFO and variance logic are covered by tests.
