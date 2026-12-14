# Batch 6 browser-suite stability (12-run check)

**Commit:** `dc2443d` (branch `feat/batch-6-full-suite-ci`), demo and production builds of that commit.
**Command:** `npx playwright test --retries=0` (full suite, 66 tests), installed Edge (`PW_CHANNEL=msedge`),
Playwright's default workers on this 8-core machine (**4**), runs one after another, 13–14 Dec 2026.
The plan's "12 consecutive clean runs" criterion does not state a worker count (open decision, see the remediation plan
§10.5); these are 4-worker runs.

| Run | Passed | Failed | Failing tests |
|---:|---:|---:|---|
| 1 | 65 | 1 | `offline-navigation:79` (known intermittent) |
| 2 | 65 | 1 | `sw-control:24` (known intermittent) |
| 3 | 65 | 1 | `activity:62` (new test; see below) |
| 4 | 64 | 2 | `alerts:110` (known intermittent), `catalogue:9` (new test; see below) |
| 5 | 64 | 2 | `alerts:110` (known), `full-suite:167` (new test; see below) |
| 6 | 64 | 2 | `alerts:82`, `alerts:110` (known) |
| 7 | 65 | 1 | `alerts:110` (known) |
| 8 | 66 | 0 | — |
| 9 | 66 | 0 | — |
| 10 | 66 | 0 | — |
| 11 | 66 | 0 | — |
| 12 | — | — | **Invalid:** the machine slept from 16:15 to 08:42 during the run |

**Result: 4 clean of 11 valid runs; longest streak 4 (runs 8–11). The 12-consecutive-clean criterion is NOT met at 4 workers.**

## The failures in tests added in this work

| Test | Run | What happened | Classification | Action |
|---|---|---|---|---|
| `activity:62` (filters) | 3 | The Activity screen was still waiting for its first page after 20 s, while the fresh phone's first sync showed "Syncing…" (snapshot) | Timing under CPU load: the demo backend answered after that sync | `openActivity` now waits for "Synced" first (`0e1f583`); no assertion changed |
| `full-suite:167` (50-item count) | 5 | Timed out at 300 s while still creating its 16 extra products through the form | Timing: set-up cost under 4 workers | Time limit 600 s (`0e1f583`) |
| `catalogue:9` (empty shop → 30 products) | 4 | The bulk change was sent ("Sending 1…" → "Synced just now"), but the shop's activity returned no "Added 30 products" entry for 30 s | **Unexplained.** Not reproduced in 24 further targeted runs at 4 workers (1 failure in a first batch of 8, error not captured; then 0 of 16). Possibly a demo-backend race (its state is one stored object); not established | **Open finding**, not dismissed as known noise |

After `0e1f583`: `activity` + `full-suite` specs at 4 workers: one 2× run had 4 failures whose details were lost (the default output folder was reused by the next run); the next two runs (15 and 30 tests) were clean. Load-sensitive; cause not fully established.

## Known intermittent tests (not investigated again, as instructed)

`alerts:82/110` (push permission), `sw-control:24`, `offline-navigation:79`. In CI on 13 Dec 2026 the sale tests
`account:153`, `sync:46`, `sync:74` (and `offline-navigation:79`) failed even on retry: they sell the first Sell tile,
whose demo stock depends on the date and time (reproduced on `main` at `1f1c1ee`, run 49037771387). The proposed fix
(sell a stocked product, as the new tests do) was approved on 14 Dec 2026 and applied in `af5ec50` (this branch) and
`fbc17bd` (Batch 5): product selection only, no assertion changed.

# Second 12-run check (14 Dec 2026), after the approved sale-test fix

**Commit:** `fbed69d` (branch `feat/batch-6-full-suite-ci`, includes `af5ec50` and `main` at `6fad9e2`).
**Command:** `npx playwright test --workers=4 --retries=0` (full suite, 66 tests), installed Edge (`PW_CHANNEL=msedge`),
runs one after another. Rules (approved): 4 workers, retries off; 1-worker runs do not count; any failure or interrupted
run resets the count; stop after 30 runs.

| Run | Started | Minutes | Passed | Failed | Failing tests | Streak |
|---:|---|---:|---:|---:|---|---:|
| 1 | 10:04 | 8.8 | 65 | 1 | `account:110` | 0 |
| 2 | 10:13 | 10.5 | 62 | 4 | `account:153`, `catalogue:9` (timeout), `full-suite:91` (timeout), `offline-navigation:50` (timeout) | 0 |
| 3 | 10:23 | 9.8 | 65 | 1 | `offline-navigation:69` | 0 |
| 4 | 10:33 | 25.3 | 57 | 9 | `account:80`, `activity:125/141`, `alerts:94/110/130`, `attendant-audit:58`, `count-review:69`, `dialogs:37` (mostly timeouts) | 0 |
| 5–9 | 10:58 | 3.7–5.1 | 66 | 0 | — | 1→5 |
| 10 | 11:20 | 4.5 | 65 | 1 | `alerts:138` | 0 |
| 11 | 11:24 | 5.0 | 65 | 1 | `catalogue:9` (timeout) | 0 |
| 12–15 | 11:29 | 3.3–4.5 | 66 | 0 | — | 1→4 |
| 16 | 11:46 | — | — | — | **Interrupted** (the session ended; no result) | 0 |
| 17 | 14:02 | 6.0 | 65 | 1 | `activity:141` | 0 |
| 18 | 14:08 | 5.8 | 66 | 0 | — | 1 |
| 19 | 14:14 | 12.2 | 55 | 11 | load collapse: 7 timeouts across `account`, `activity`, `alerts`, `attendant-audit`, `full-suite:91`, plus `activity:125`, `alerts:82/110`, `attendant-audit:58`, `count-review:39` | 0 |
| 20 | 14:26 | 5.8 | 65 | 1 | `sw-control:24` | 0 |
| 21 | 14:32 | 3.8 | 66 | 0 | — | 1 |
| 22 | 14:36 | 3.2 | 65 | 1 | `catalogue:9` (no "Added 30 products" activity entry within 30 s) | 0 |
| 23–29 | 14:39 | 2.9–3.3 | 66 | 0 | — | 1→7 |
| 30 | 14:58 | 3.1 | 65 | 1 | `activity:165` (sale and delivery entries present; the product edit entry missing after 45 s) | 0 |

Times are local (CET). Per-run JSON reports, logs and failure artifacts were kept outside the repository (session scratch folder).

**Result: 18 clean of 29 completed runs; longest streak 7 (runs 23–29). The 12-consecutive-clean criterion is NOT met.**

- The four approved sale-test fixes held: `account:153`, `sync:46`, `sync:74` and `offline-navigation:79` did not fail
  in any run after the machine settled. Run 2's `account:153` failure was the Sell grid not appearing within 20 s
  during the overloaded first runs (alongside three timeouts), not the out-of-stock first tile.
- Runs 1–4 and 19 coincided with heavy load on this machine (8.8–25 min instead of ~3–5 min); their failures are mostly timeouts.
- Single failures in otherwise quiet runs: `alerts:138`, `sw-control:24` (known intermittent), `activity:141`
  (the Activity list did not appear within 20 s), `catalogue:9` (twice) and `activity:165`.
- **Pattern worth investigating (open finding, cause not established):** run 22's `catalogue:9` and run 30's `activity:165`
  have the same symptom as the first check's `catalogue:9`: the change was made and synced, but the shop's activity
  list did not return its entry (bulk add; product edit) within 30–45 s. All three tests were added in Batches 4–5. A
  demo-backend race (its state is one stored object) is a possibility, not established. Not investigated or fixed in this check.

## Root cause of the missing activity entries (14 Dec 2026)

**Demo-backend read race (application code of the demo backend, not test timing).** The mock server's reads
(`pull`, `activity`, `alerts`, reports, count reviews, …) reloaded its state from IndexedDB without the write lock.
A read that overlapped a write could read the state from before the write and put it back in memory, marked fresh,
after the write had saved. The write itself was stored (a fresh instance reading IndexedDB saw every change), but the
tab kept serving the older state to reads until the next write. In `catalogue:9` and `activity:165` the missing change
(the bulk add; the product edit) was the last write, so its activity entry never appeared.

- Reproduced without a browser: 30–40 writes, each with reads in flight; 21 of 40 product edits were missing from
  `GET /activity` after their write had resolved (all 40 were in IndexedDB).
- Fix: reads reload under the same Web Lock as writes, in shared mode (`src/lib/api/mock/server.ts`, `loadForRead`); a
  fresh cache needs no lock. Regression test `tests/mock-server-read-race.test.ts` (product edits; a bulk add with its
  products in the next pull) fails before the fix, passes after.
- `account:125` now sells a product with enough stock (`sellOneWithEnoughStock`), as the four tests fixed earlier; no
  assertion changed.
- Verification: unit tests 530 passed; catalogue, activity and account specs ×5 at 4 workers, retries off: 90/90;
  full suite once at 4 workers, retries off: 66/66 (3.6 min). An earlier full run is not counted: the machine slept
  during it ("ERR_NETWORK_IO_SUSPENDED"). No new 12-run sequence has been started.
