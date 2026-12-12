# Compatibility task: frontend vs backend `staging` (separate from DEF-028)

| | |
|---|---|
| Status | **Open, not started.** Created 7 Dec 2026 at the owner's request |
| Scope | Behaviour differences between backend **`main`** (`a388ba4`, the version the frontend was connected to in `e310c82`) and backend **`staging`** (`885353b`) that affect the PWA |
| Not in scope | DEF-028. **The frontend's integration target is not switched to `staging` as part of DEF-028.** It stays as it is until this task is done and approved |
| Source | Backend `docs/engineering/DECISION_LOG.md` (D-054, D-055, D-057, D-062) and `HANDOFF.md` ("PWA owner" notes), read during the backend readiness audit of 7 Dec 2026; frontend code as cited |

## Differences

| # | Topic | Backend `staging` | Frontend today | Risk | Proposed frontend change |
|---|---|---|---|---|---|
| C1 | **Six-decimal quantity limit** | Event quantities with more than 6 decimal places are rejected as `bad_payload` (D-062 item 3; binary noise within 1e-9 is tolerated). New routes use decimal strings (D-055) | Quantities are JS numbers from `qty × factor`; no explicit limit before sending | A queued event with 7+ places is refused after the fact (the person has left the screen) | Round to 6 places when an event is created (not when sent); validation message on entry; a regression test with a long fraction |
| C2 | **Unit conversion restriction** | A unit that stock events use keeps its conversion factor and base flag: changing them → **409 `unit_in_use`** (D-054; database trigger as backstop) | `PUT /products/:id/units` sends any factor change; the sync engine treats a 4xx as "failed / needs checking" | An edit made offline is refused later with no clear explanation | Disable factor/base edits for units with stock history (or explain "add a new unit instead"); map 409 `unit_in_use` to a plain message on the Sync screen |
| C3 | **Required adjustment note** | Adjustment with reason `other` needs a note of **at least 3 characters**, else `bad_payload` (D-062 item 4). Spoilage is not affected | `src/lib/domain/writeoff.ts`: reason `other` needs a **non-empty** note (1 character passes) | A 1–2 character note passes the phone and is refused by the server | Require ≥ 3 characters for adjustment reason `other` in `writeoff.ts`; test |
| C4 | **Additional conflict types** | `sync_conflict.kind` adds **`clock_suspect`** and **`unit_mismatch`** (migration 0008, D-057/D-062) to `negative_stock`, `product_deleted`, `out_of_order` | `ConflictKind` in `src/lib/api/contract.ts` has only the three older kinds | Unknown kinds may display badly or break the Sync screen's grouping | Add both kinds to the contract and give each a plain-language explanation and a resolution path on the Sync screen |
| C5 | **Void ordering** | Replay order is `(occurred_at, id)`; a `sale_void` is replayed **after the sale it reverses**, even if its own time is earlier (D-057) | `src/lib/domain/projection.ts` applies a void when seen; a void of an unseen sale is skipped ("server reprojects in order so this resolves") | The phone's local stock can differ from the server's until the next full pull | Mirror the rule in the local projection; a test with a void dated before its sale |
| C6 | **Rounding precision** | Projection arithmetic rounds half-up at **6** places (D-062 item 5) | `round4` (`src/lib/domain/units.ts`): 4 places | Last-digit differences for quantities with 5–6 places | Move the local projection to 6-place half-up rounding (or accept and document the difference); tests at the boundary |
| C7 | Also noted (lower risk) | Optional delta pull (`?since=`, `changeCursor`); new read routes (`GET /stock`, movements, batches, variance); `AUTH_DEMO_REGISTRATION_CODE` removed (registration codes are email-bound) | Full pull only; no use of the new reads; demo code not used against a real API | None immediate | Adopt delta pull later (performance, FE-20) |

## Acceptance

- C1–C6 each have a frontend regression test against the demo backend, and the demo backend mirrors staging's rule.
- After the backend's DEF-028 batches are on `staging`, an opt-in run of `tests/http-backend.test.ts` against a staging-like backend passes.
- **The owner approves** switching the frontend's integration target to `staging`.

Until then, the frontend keeps its current contract. DEF-028 work does not depend on this task. **Update 12 Dec 2026:** the DEF-028 backend was built on and merged into `main` (PR #5, `404a45b`), not `staging`; this reconciliation stays deferred and does not block it. Before `staging` is merged into `main`, its migrations `0009_expired_stock_approval` and `0010_alerts_push` must be ordered or renumbered after `0009_count_review` (the migrator requires contiguous, uniquely numbered migrations).
