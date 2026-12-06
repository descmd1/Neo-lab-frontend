# Requirements traceability matrix: Afro Food Inventory PWA (frontend)

| | |
|---|---|
| Audit date | 6 Dec 2026, code at `6f0b901` |
| Sources | *PRD* (30 Nov 2026): user stories, functional requirements, non-functional requirements, success metrics. *MVP Task Plan*: FE task IDs and "Done when" criteria. |
| Statuses | As defined in the [acceptance report](POST_BUILD_ACCEPTANCE_REPORT.md#status-definitions): VERIFIED, IMPLEMENTED, IN PROGRESS, BLOCKED, NOT STARTED, DEFERRED. "N/A (FE)" means the requirement belongs to the backend or the business and has no frontend task. |

**Test references:**
- Repo tests are in [`tests/`](../tests/): `units`, `projection`, `reports`, `sync`, `products`, `catalogue`, `delivery`, `writeoff` and `attention` (`.test.ts`).
- `AUD-…` tests are the audit's failure-scenario tests in [`docs/audit-evidence/`](audit-evidence/).
- ✓ means passed and ✗ means failed. All runs used the **mock backend**.

**Requirement IDs:** US = user story, FR = functional requirement, NFR = non-functional requirement, SM = success metric.

## 1. User stories (PRD "Core user stories")

| ID | Requirement | FE task | Implementation | Tests | Status | Notes / defects |
|---|---|---|---|---|---|---|
| US-1 | Owner adds a product once with its bulk unit (50 kg bag) and retail units (kg, paint bucket), and stock converts automatically | FE-06, FE-08 | `src/app/products/edit/page.tsx`, `src/components/UnitsEditor.tsx`, `src/lib/domain/units.ts` | `units` ✓ (bag→kg→cup both ways), `products` ✓ | IMPLEMENTED | Usability ("without help") not tested |
| US-2 | Attendant records a sale in 3 taps, even with no internet | FE-09, FE-04 | `src/app/sale/page.tsx`, `src/lib/sync/actions.ts` | `sync` ✓ offline sale; AUD-OFF-01 ✓ (survives restart) | IMPLEMENTED | 2 taps by code review; not timed on a device. Undo race: DEF-003 |
| US-3 | Owner records a delivery with supplier, cost price and expiry date, so batches are tracked | FE-11 | `src/app/delivery/page.tsx`, `src/lib/domain/delivery.ts` | `delivery` ✓, `sync` ✓ (batch with cost and expiry), AUD-ACC-FE11 ✓ | IMPLEMENTED | Real BE-14 not available |
| US-4 | Owner is alerted when an item drops below its reorder level or is 3 days from expiry | FE-14, FE-15 | Lists: `src/app/attention/page.tsx`, `src/lib/domain/attention.ts`. Push: only the `public/sw.js` handler | `attention` ✓; AUD-ACC-FE14 ✓ (lists match mock alerts) | IN PROGRESS | Lists done; **push alerts not built** (DEF-006) |
| US-5 | Owner logs spoilage or damage with a reason, so they see where money is lost | FE-12, FE-16 | `src/app/spoilage/page.tsx`, `src/lib/domain/writeoff.ts`; waste by reason in reports | `writeoff` ✓, `reports` ✓ (waste and value) | IMPLEMENTED | — |
| US-6 | Restaurant owner defines a recipe that deducts ingredients | FE-22 (**P1**) | None | — | DEFERRED (P1 by plan) | Correctly not in MVP |
| US-7 | Owner does a quick stock count and sees variance against expected stock | FE-13 | `src/app/count/page.tsx` | `projection` ✓, AUD-OFF-06 ✓ (50 items offline; see DEF-016) | IMPLEMENTED | UI not rendered |
| US-8 | Owner sees a weekly summary: sales, gross margin, top sellers, waste, items to reorder | FE-16 | `src/app/reports/page.tsx`, `src/lib/domain/reports.ts` | `reports` ✓ (hand-calculated shop) | IMPLEMENTED | Real BE-19 not available |

## 2. Functional requirements (PRD "Functional requirements (MVP)")

### 2.1 Products and catalogue (P0)

| ID | Requirement | FE task | Implementation | Tests | Status | Notes / defects |
|---|---|---|---|---|---|---|
| FR-PC-1 | Product name, category | FE-06 | `src/app/products/edit/page.tsx`, `src/lib/domain/products.ts` | `products` ✓ (validation, duplicates) | IMPLEMENTED | — |
| FR-PC-2 | Product photo | FE-06 | `src/lib/photo.ts` (resized on the phone to 480 px JPEG) | `products` ✓ (resize maths only) | IMPLEMENTED | Canvas compression not run in a browser; upload endpoint not agreed (DEF-002) |
| FR-PC-3 | SKU / barcode (optional) | FE-06 | Optional "Barcode / code" field; search matches the exact code | `products` ✓ | IMPLEMENTED | Counter barcode scanning was an open PRD question; the plan assumes none in v1 |
| FR-PC-4 | Preloaded afro food catalogue (garri, egusi, ogbono, crayfish, stockfish, palm oil, yam, plantain…) to speed setup | FE-07 | `src/app/products/catalogue/page.tsx`, `src/lib/catalogue.ts` | `catalogue` ✓; **AUD-ACC-FE07 ✗** | IMPLEMENTED (criterion failed) | All named items present, but only 18 templates; no bulk request (DEF-011) |
| FR-PC-5 | Product list and search | FE-06 | `src/app/products/page.tsx` | `products` ✓ (search) | IMPLEMENTED | — |

### 2.2 Units and conversion (P0)

| ID | Requirement | FE task | Implementation | Tests | Status | Notes |
|---|---|---|---|---|---|---|
| FR-UC-1 | One base unit per product | FE-08 | `resolveFactors()` in `src/lib/domain/units.ts`; base unit locked after creation | `units` ✓ (missing base detected) | IMPLEMENTED | — |
| FR-UC-2 | Multiple selling units with conversion factors (bag → kg → cup) | FE-08 | `UnitsEditor.tsx`, `src/app/units/page.tsx` | `units` ✓ | IMPLEMENTED | — |
| FR-UC-3 | Fractional quantities | FE-08, FE-09 | `parseQuantity()` ("1½", "1/2", "½", "1,5"); per-unit "Can sell ½ or ¼" | `units` ✓ | IMPLEMENTED | — |

### 2.3 Stock movements (P0)

| ID | Requirement | FE task | Implementation | Tests | Status | Notes / defects |
|---|---|---|---|---|---|---|
| FR-SM-1 | Stock in (purchase) | FE-11 | `src/app/delivery/page.tsx` → `recordStockIn()` | `delivery` ✓, `sync` ✓ | IMPLEMENTED | — |
| FR-SM-2 | Stock out (sale) | FE-09 | `src/app/sale/page.tsx` → `recordSale()` | `sync` ✓, AUD-OFF-01…05 | IMPLEMENTED | **DEF-003** (undo race) |
| FR-SM-3 | Adjustment | FE-12 | `src/app/spoilage/page.tsx` → `recordAdjustment()` (owner/manager) | `writeoff` ✓ (attendant rejected by server) | IMPLEMENTED | — |
| FR-SM-4 | Spoilage / damage with reason | FE-12 | `recordSpoilage()`, `SPOILAGE_REASONS` | `writeoff` ✓ (reason required) | IMPLEMENTED | — |
| FR-SM-5 | Transfer | FE-24 (**P1**) | None | — | DEFERRED (P1) | Correctly not in MVP |
| FR-SM-6 | Every change logged with user and timestamp | FE-18 (display); FE-04 (capture) | Captured: every event carries `userId`, `deviceId` and `occurredAt` (`envelope()` in `actions.ts`). Display: **none** | Capture: `sync` ✓ | IN PROGRESS | Logged but not viewable: **activity log not built** (DEF-007) |

### 2.4 Batches and expiry (P0)

| ID | Requirement | FE task | Implementation | Tests | Status | Notes |
|---|---|---|---|---|---|---|
| FR-BE-1 | Expiry date per delivery batch | FE-11 | Expiry field per delivery line; each line is its own batch | `sync` ✓ (batch has expiry) | IMPLEMENTED | — |
| FR-BE-2 | FEFO deduction | FE-09/12 (on the phone); BE-16 | `src/lib/domain/projection.ts` `deduct()` for sales and spoilage | `projection` ✓ (earliest expiry first; costing from the batches drawn on) | IMPLEMENTED | Same code runs in the mock server; real BE-16 not available |
| FR-BE-3 | Near-expiry list | FE-14 | `src/app/attention/page.tsx` (expired / 3 / 7 / 30 days), Home preview | `attention` ✓, AUD-ACC-FE14 ✓ | IMPLEMENTED | Matches mock alerts only |

### 2.5 Alerts (P0)

| ID | Requirement | FE task | Implementation | Tests | Status | Notes |
|---|---|---|---|---|---|---|
| FR-AL-1 | Low-stock alerts via push | FE-15 | Only the service-worker `push` handler | — | NOT STARTED | DEF-006 |
| FR-AL-2 | Near-expiry alerts via push | FE-15 | Same as above | — | NOT STARTED | DEF-006 |
| FR-AL-3 | Daily WhatsApp digest | BE-24 (**P1**) | None | — | DEFERRED (P1) | — |

### 2.6 Stock count (P0)

| ID | Requirement | FE task | Implementation | Tests | Status | Notes |
|---|---|---|---|---|---|---|
| FR-SC-1 | Full or partial count | FE-13 | `src/app/count/page.tsx` (everything / by category / single items; blind count; mixed units) | `projection` ✓ | IMPLEMENTED | UI not rendered |
| FR-SC-2 | Variance report: expected vs counted, and value | FE-13 | Review step with expected, counted and difference; value at cost for `viewCost` | AUD-OFF-06 ✓ (data layer) | IMPLEMENTED | DEF-012 / DEF-016 affect "as of" ordering with future-dated events |

### 2.7 Reports (P0)

| ID | Requirement | FE task | Implementation | Tests | Status | Notes |
|---|---|---|---|---|---|---|
| FR-RP-1 | Stock value | FE-16 | `src/app/reports/page.tsx` | `reports` ✓ | IMPLEMENTED | Owner/manager only |
| FR-RP-2 | Sales | FE-16 | Same | `reports` ✓ | IMPLEMENTED | — |
| FR-RP-3 | Gross margin | FE-16 | Same (shown as "profit" and %) | `reports` ✓ | IMPLEMENTED | Hidden from attendants; API 403 (AUD-RBAC-02 ✓) |
| FR-RP-4 | Top and slow movers | FE-16 | Same | `reports` ✓ | IMPLEMENTED | — |
| FR-RP-5 | Waste by reason | FE-16 | Same | `reports` ✓ | IMPLEMENTED | — |
| FR-RP-6 | CSV export | FE-16 (download); BE-20 | `api().exportCsv()` | AUD-RBAC-02 ✓ (role); content generated by the mock | IMPLEMENTED | Opening in Excel/Sheets not verified; DEF-018 wording |

### 2.8 Users and roles (P0)

| ID | Requirement | FE task | Implementation | Tests | Status | Notes / defects |
|---|---|---|---|---|---|---|
| FR-UR-1 | Owner, manager and attendant roles | FE-05, FE-10 | Permission matrix in `src/lib/auth/session.ts`; `useCan()` on screens | `sync` ✓ (role stripping) | IN PROGRESS | No real accounts or invites (DEF-001) |
| FR-UR-2 | Attendants can't see cost | FE-10 (BE-05) | UI gating across screens; API stripping | AUD-RBAC-01 ✓, -02 ✓; **AUD-RBAC-06 ✗** | IN PROGRESS | Cost data stays on shared phones (DEF-005) |
| FR-UR-3 | Attendants can't see margin | FE-10 | Reports hidden; API 403 | AUD-RBAC-02 ✓ | IMPLEMENTED | — |
| FR-UR-4 | Attendants can't delete records | FE-10 (BE-05) | Delete hidden; undo limited to their own sale within 10 minutes | AUD-RBAC-03 ✓, -04 ✓; **AUD-RBAC-05 ✗** | IN PROGRESS | Attendant can void or adjust through conflict resolution on the API (DEF-004) |
| FR-UR-5 | Sign-up, business onboarding, invite staff (task plan) | FE-05 | None (placeholder) | — | NOT STARTED | DEF-001 |

### 2.9 P1 modules (should be absent from MVP)

| ID | Requirement | FE task | Status | Notes |
|---|---|---|---|---|
| FR-P1-1 | Suppliers and purchasing (list, cost history, POs, lead time) | FE-23 | DEFERRED (P1) | Types, mock data and actions exist; no screens. Supplier choice on deliveries belongs to FE-11. |
| FR-P1-2 | Recipes | FE-22 | DEFERRED (P1) | None |
| FR-P1-3 | Multi-location | FE-24 | DEFERRED (P1) | None |

## 3. Non-functional requirements (PRD "Non-functional requirements")

| ID | Requirement | FE task | Implementation | Tests / evidence | Status | Notes / defects |
|---|---|---|---|---|---|---|
| NFR-1 | Offline-first: sales, stock-in and counts work with no connection and sync when back online | FE-04, FE-09, FE-11, FE-13 | Dexie IndexedDB, outbox, sync engine, service-worker precache | `sync` ✓; AUD-OFF-01 ✓, -02 ✓, -03 ✓, -04 ✓, -06 ✓; **AUD-OFF-05 ✗**; **AUD-ENG-01 ✗** | IMPLEMENTED | Mock only. DEF-003, DEF-010 |
| NFR-2 | Conflicts resolved by event log, not overwrite | FE-04, FE-17 (BE-11/13) | `projection.ts`; conflicts flagged; Sync screen | `projection` ✓; `sync` ✓ (week-3 gate); AUD-SYNC-01 ✓ (3 devices) | IMPLEMENTED | DEF-012 (future timestamps), DEF-004 (resolve role) |
| NFR-3 | Usable on Android 9+ with 2 GB RAM | FE-03, FE-20, FE-21 | System fonts, no chart library, small bundle | **No device testing** | BLOCKED | No devices available |
| NFR-4 | First load under 3 s on 3G | FE-20 | Static export, code splitting, precache | **Lighthouse not run** | BLOCKED | Tooling unavailable |
| NFR-5 | App bundle under 5 MB (PWA) | FE-03 | `scripts/postbuild.mjs`, `check-bundle.mjs`, CI | `build.txt`: 1.23 MB precache; `bundle.txt`: 1.29 MB | **VERIFIED** | The one requirement checkable without devices or a backend, measured on the production build |
| NFR-6 | Record a sale in 3 taps or under 5 seconds | FE-09 | Product sheet opens with the usual unit and quantity 1 already selected | Code review: 2 taps | IMPLEMENTED | Timing on a device not verified |
| NFR-7 | Multi-currency: NGN, GHS, GBP, USD, EUR; one currency per business | FE-05 (choice), all screens (display) | `src/lib/domain/money.ts` (all 5 symbols); screens read `session.business.currency` | `reports` ✓ (NGN) | IN PROGRESS | Display done; **no way to choose a currency** (DEF-001) |
| NFR-8 | Role-based access | FE-10 (BE-05) | See FR-UR-* | See FR-UR-* | IN PROGRESS | DEF-004, DEF-005 |
| NFR-9 | Data encrypted in transit and at rest; daily backups | BE-21 (server); device storage | HTTPS depends on deployment; IndexedDB and `localStorage` not encrypted | Code review | N/A (FE) / decision needed | DEF-015 |
| NFR-10 | NDPA and GDPR compliance | BE-21 | No frontend export/delete UI | — | N/A (FE) / NOT STARTED | Owner data export/delete is a BE-21 item; a frontend entry point will be needed |
| NFR-11 | English at launch; plain words, no accounting jargon | FE-19 | Plain-word copy on built screens | Copy scan | IN PROGRESS | DEF-018, DEF-014 |
| NFR-12 | Installable PWA (task plan FE-03) | FE-03 | Manifest, service worker, icons | Build ✓ | IMPLEMENTED | Android install not tested |

## 4. Success metrics that depend on the frontend (PRD "Goals and success metrics")

| ID | Metric | FE task | Status | Notes |
|---|---|---|---|---|
| SM-1 | Time to add the first 30 products < 20 minutes | FE-07, FE-06 | IMPLEMENTED (criterion failed) | 18-item catalogue (DEF-011); not timed |
| SM-2 | Daily habit (logging on 5+ days a week) | FE-09, FE-15 | N/A until pilot | Depends on push alerts (DEF-006) and the P1 WhatsApp nudge |
| SM-3 | Cut waste −25% / stockouts −40% | FE-12, FE-14, FE-15, FE-16 | N/A until pilot | Measured during the pilot |

## 5. Coverage summary

Counted directly from the tables above.

| Group | Rows | VERIFIED | IMPLEMENTED | IN PROGRESS | BLOCKED | NOT STARTED | DEFERRED (P1) | N/A (FE) |
|---|---|---|---|---|---|---|---|---|
| User stories (§1) | 8 | 0 | 6 | 1 | 0 | 0 | 1 | 0 |
| Functional requirements in P0 modules (§2.1–2.8) | 33 | 0 | 24 | 4 | 0 | 3 | 2 (FR-SM-5 transfer, FR-AL-3 WhatsApp) | 0 |
| P1 modules (§2.9) | 3 | 0 | 0 | 0 | 0 | 0 | 3 | 0 |
| Non-functional requirements (§3) | 12 | 1 | 4 | 3 | 2 | 0 | 0 | 2 |

- Only **NFR-5 (bundle under 5 MB)** is VERIFIED.
- Of the 31 P0 functional requirements, 24 are IMPLEMENTED (logic tested against the mock backend), 4 are IN PROGRESS and 3 are NOT STARTED.
- The NOT STARTED ones are push alerts (×2) and sign-up/onboarding.
