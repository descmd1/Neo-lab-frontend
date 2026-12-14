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
(sell a stocked product, as the new tests do) is not approved.
