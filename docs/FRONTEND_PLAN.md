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
- `src/lib/api/mock/` — an in-browser fake backend implementing BE-05, 10–13, 16, 18–20 and 25: idempotent ingestion, replay projection, cursor pulls, conflict flags, FEFO, alerts, reports, CSV export and attendant field-stripping. It comes with a seeded demo shop ("Mama Ngozi Foods", NGN, 18 products, 4 weeks of history).
- Switch backends with **one env var**: `NEXT_PUBLIC_API_MODE=mock|http` and `NEXT_PUBLIC_API_URL=…`.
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

| ID | Task | Status |
|---|---|---|
| FE-03 | PWA scaffold, manifest, SW, installable, <5 MB budget in CI | ✅ done (1.23 MB) |
| FE-04 | Offline data layer: Dexie, outbox, sync engine (push/pull, retry, backoff) | ✅ done + tests |
| FE-09 | Quick Sale: favourites grid, unit picker, fractions, undo, offline | ✅ done |
| FE-13 | Stock count: full/partial, blind count, mixed units, variance review | ✅ done |
| FE-16 | Reports dashboard + CSV (summary / sales / stock), offline cache | ✅ done |
| FE-17 | Sync status pill + conflict/rejection review | ✅ done |
| FE-08 | Units editor | ✅ done (`/units/`, reusable `UnitsEditor`; base unit locked once saved) + tests |
| FE-06 | Product list, search, add/edit, photo (client-side compression) | ✅ done (`/products/`, `/products/edit/`) + tests — uses **proposed** `product.create` / `product.delete` mutations (see below) |
| FE-07 | Catalogue picker (bulk add from preloaded afro catalogue) | ✅ done (`/products/catalogue/`: tick → price → add; templates cached for offline) + tests |
| FE-05 | Sign-up, business setup, currency, invite staff | ⬜ `setSession()` hook ready |
| FE-10 | Role-aware UI audit | 🟡 `can()` / `useCan()` in place, used by built screens |
| FE-11 | Stock-in (delivery) | ✅ done (`/delivery/`: multi-line, supplier, cost per unit or total, expiry; cost hidden for attendants) + tests |
| FE-12 | Spoilage / adjustment with reasons | ✅ done (`/spoilage/`: anyone records spoilage; "Found / fix a mistake" adjustments for owner/manager only) + tests |
| FE-14 | Near-expiry & low-stock lists | ✅ done (`/attention/`: expiring by window + running low, with sell / throw away / delivery actions; Home preview shares the same logic) + tests |
| FE-15 | Push subscription + alerts centre | ⬜ SW `push` handler done |
| FE-18 | Activity log | ⬜ |
| FE-19 | Empty states, plain-word copy, first-run tips | 🟡 built screens follow it |
| FE-20 | Performance pass (Lighthouse 3G <3 s) | 🟡 budget gate + system fonts + no chart lib |
| FE-21 | Playwright E2E + device testing | ⬜ `data-testid`s in place |
| FE-01/02 | Wireframes, UI kit tokens | 🟡 tokens are placeholders in `tailwind.config.ts` |
| FE-22/23/24 | Recipes, suppliers & POs, locations (P1) | ⬜ supplier/PO types + mock data exist |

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
