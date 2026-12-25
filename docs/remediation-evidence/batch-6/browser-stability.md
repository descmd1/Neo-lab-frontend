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

# Third 12-run check (15 Dec 2026): stopped after 2 failed runs

**Commit:** `294d189` (PR #7 head; includes `ef4b208`, `520c75a`; no application code changed since `ef4b208`). Demo and
production builds rebuilt from this commit before the runs (the first demo build attempt failed with a Next.js
"no direct app page entry found for /_not-found" invariant error; the immediate rebuild passed).
**Command:** `npx playwright test --workers=4 --retries=0` (full suite, 66 tests), installed Edge, machine kept awake,
runs one after another; any failed or interrupted run resets the count. Nothing in the app, tests, seed data or browser
configuration was changed.

| Run | Started | Minutes | Passed | Failed | Failing tests | Streak |
|---:|---|---:|---:|---:|---|---:|
| 1 | 10:30 | 15.6 | 63 | 3 | `smoke:8`, `offline-navigation:142` (sync pill "1 to check", not "Synced"); `full-suite:167` (timeout, 600 s) | 0 |
| 2 | 10:46 | 5.7 | 64 | 2 | `smoke:8`, `offline-navigation:142` (same) | 0 |
| 3 | 10:52 | — | — | — | **Stopped** before any result (sequence ended, see below) | 0 |

**Result: 0 clean of 2 completed runs; criterion NOT met.** The sequence was stopped because `smoke:8` and
`offline-navigation:142` fail deterministically on 15 Dec: further runs could not produce 12 clean ones.

## Failures investigated

**`smoke:8` and `offline-navigation:142`: date-dependent test data (cause established; app behaves correctly).** Both sell
the *first* Sell tile. On 15 Dec that tile is "Crayfish (ground)" with **0.1 kg left**, sold by the cup (trace snapshot of
run 1). Selling one cup takes stock below zero; the demo backend accepts the sale and raises a negative-stock conflict,
so the pill correctly says "1 to check" instead of "Synced". This is the same first-tile weakness fixed in `account:125`,
`account:153`, `sync:46`, `sync:74` and `offline-navigation:79`; these two tests were not part of those fixes. Not changed
here (no test changes during verification). Proposed: select a product with enough stock (`sellOneWithEnoughStock`),
assertions unchanged.

**`full-suite:167` (50-item count): stalled for ~590 s on one click (cause partly established).** Playwright's log shows
the click on the second catalogue item waiting the whole time because the button was **disabled** ("element is not
enabled"). The run's last screencast frame shows the catalogue with **"Already added"** badges, the alerts bell at 5 and
the sync pill stuck on "Syncing…": after the demo tool "Start from an empty shop", the phone again showed the old demo
shop's products, so those catalogue items stayed disabled. Run 2 passed this test; the machine was at 100% CPU in run 1.
- Ruled out: the demo backend re-seeding itself during `startEmpty()` with reads in flight (scratch unit test, 20 cycles,
  0 re-seeded, on both the current server code and the code before `ef4b208`; the lock change is not implicated).
- Remaining candidate, **not established**: on the phone, a sync pull already in flight when the tool deletes the local
  database writes the old shop's products back (the local database reopens on the next write); after the reload, pulls
  from the emptied backend return nothing newer, so the old products stay. Needs a focused investigation of the demo
  tool (`src/lib/api/mock/dev-tools.tsx`, demo builds only) before any fix.

## Fixes after the third check (15 Dec 2026)

**`smoke:8`, `offline-navigation:142`:** both now sell a product with enough stock (`sellOneWithEnoughStock`) instead of
the first Sell tile; product selection only, every assertion unchanged.

**`full-suite:167` / "Start from an empty shop": root cause established, demo backend (not the phone).**
- Reproduced in a real browser (scratch script against the demo build: sign in, More, start an in-flight sync, press
  "Start from an empty shop" 0–2000 ms later, open the catalogue): **1 of 12 at 4x CPU slowdown** (click 300 ms after the
  sync started). The catalogue showed 18 "Already added" items, and the demo backend's own IndexedDB held **18 products at
  sequence 1, which is exactly a fresh demo seed** (`buildSeed()` has 18 products; the seed path writes `seq: 1`). At normal
  speed: 0 of 19. Dexie also warned "delete('afroinv-mock-server') was blocked" whenever the click overlapped a sync.
- Cause: `startEmpty()` deleted the backend's database, reopened it, and only then wrote the empty shop, outside the
  write lock. A `load()` that read the database in that gap found no shop state and took its first-visit path: it built
  and saved the full demo shop. The page then reloaded into the old shop.
- Not the cause: the suspected phone-side race (a pull writing old products into the phone's emptied database). In the
  reproduction the phone's data matched the backend's; after the fix, deleting the phone's database was sometimes
  briefly blocked by an in-flight sync, and the phone still ended empty and "Synced" every time. The stuck "Syncing…"
  seen in stability run 1 was not reproduced.
- Fix (`src/lib/api/mock/server.ts`, demo builds only; the production bundle guard confirms no mock code): `startEmpty()`
  is now one transaction (clear the events, write the empty shop) under the backend's write lock: there is no moment
  without shop state, and reads wait for it.
- Regression test `tests/mock-server-empty-shop-race.test.ts`: a reader with nothing cached reads the database at a
  different moment of the reset in each of 24 rounds; **fails before the fix** (rounds 0 and 1 re-seeded), passes after.
- After the fix, the same browser sweep at 4x CPU: **0 of 24** (the old shop never came back).
- `tests/mock-server-read-race.test.ts` (from `ef4b208`) timed out in the full unit suite at Vitest's 5 s default with no
  assertion failing (~4.7–5.0 s alone, with or without this fix); it now has an explicit 60 s limit. No assertion changed.

**Verification** (demo and production builds rebuilt; retries off, 4 workers): typecheck and lint clean; unit tests 531
passed; `smoke`, `offline-navigation`, `sync` and `catalogue` specs ×3: **57/57**; `full-suite` spec ×2: 13/14. The one
failure is new and different: in `full-suite:167` the empty-shop and catalogue steps passed, then the count's review
table had **49 rows instead of 50** (line 196). Likely cause, **not established**: the test fills
`count-list input.first()` 50 times without waiting for each counted row to leave the "To count" list, so a fill can land
on the same row twice. Not changed (outside the approved scope).

## `full-suite:167` 49/46-of-50 count: root cause and fix (15 Dec 2026)

**Cause: test synchronization (confirmed); the app does not lose counts.**
- The test counted by filling `count-list input.first()` 50 times in a row. In the "To count" view a counted row leaves
  the list only after its line is saved to the phone's database and the screen re-renders (`src/app/count/page.tsx`:
  `save()` writes the count, a live query re-renders, `visible` drops counted rows). Until then the first input is
  still the row just counted.
- Shown directly with a temporary instrumented copy of the test (not committed): pinning the element the next fill would
  hit, it was the row **just counted** in 5 of 8 runs (it left the page moments later: "Element is not attached").
  A fill landing there counts that row again, and one product is never filled.
- The app was checked too: in all 16 instrumented runs the "N of 50 counted" line and the lines stored in IndexedDB
  matched the rows actually filled; no count was lost.
- Reproduced independently of the full suite: the unchanged test alone, ×8 at 4 workers: 1 failure (**46 rows**).

**Fix (`e2e/full-suite.demo.spec.ts` only):** after each fill the test waits for the screen's own progress line to read
"{n} of 50 counted" (the same render that removes the counted row) before the next fill. Still 50 products counted; no
assertion changed; no fixed delay; no app, seed or configuration change.

**Verification (retries off, 4 workers; no app code changed, so unit tests and builds are unaffected):**

| Run | Result |
|---|---|
| `full-suite:167` alone ×12 | 11 passed; every run that reached the count counted **50 of 50**. 1 failed in set-up, before the count (see below) |
| `full-suite` spec ×3 (12:39–12:42) | **21/21** |
| `count-review` + offline count tests ×3 (12:42–12:43) | **9/9** |
| Earlier attempt at the last two (12:34–12:38) | **Invalid**: the machine's Wi-Fi dropped and reconnected repeatedly 12:35–12:37 (Windows NetworkProfile log); the browser reported offline, so the app correctly showed "Offline" and demo sign-in failed |

**New open finding (not investigated or fixed, outside this task):** in one of the 12 runs of `full-suite:167`, after
12 products had been added through the product form, navigating to `/products/edit/` left a **blank page for ~10 minutes**
(no page errors in the trace, every script loaded with HTTP 200), so the test timed out in set-up. Cause not established.

## Blank `/products/edit/` page: investigation (15 Dec 2026), cause NOT conclusively established, no fix made

**Symptom:** during the 50-item test's set-up (adding products through the form), a hard navigation to
`/products/edit/` sometimes leaves a blank page that never recovers (10-minute test timeout).

**Reproduction:** only inside the Playwright test set-up. A temporary, uncommitted copy of the test's set-up with
diagnostics on a 15 s stall: **3 blank pages in 144 runs** (1/16 at 12:56, 1/32 at 19:45, 1/40 at 20:04; 0/16 and 0/40 in
two other batches; one further batch invalid because the machine's Wi-Fi disconnected at 13:12:47). Standalone scripts
against the same demo build never reproduced it: **0 in 680 product-form loads** (4 parallel contexts, incl. 320 at 4x CPU
slowdown and 200 navigating immediately after each save's URL change).

**What is established** (page state captured at the moment of the stall):
- The page stays as the static export's empty shell (`<body><div hidden>`): React never renders the app.
- It is controlled by the service worker; every script has a resource-timing entry (served by the worker, 0 B from the
  network); the worker's cache is complete (97 entries, none missing for the page's scripts).
- **One or more of the page's chunks never execute.** Capture 1: 9 of the 10 initial chunks registered, the Next.js entry
  never ran (`window.next` undefined). Capture 3: the four initial chunks `190`, `775`, `260` and the page chunk `320`
  never registered, and those four URLs are exactly the requests Chromium logged as `net::ERR_ABORTED` at the moment of
  the navigation. No page error is raised for an initial script that does not run, so the app waits forever.
- Capture 2 is the same failure one step later: the app started, then the lazily loaded signed-in shell's shared chunk
  failed: `pageerror: Loading chunk 638 failed`. The light shell has no error path for that, so the page stays blank.
- Ruled out: the phone database / `ensureDataBelongsTo` (never reached in captures 1 and 3); missing service-worker cache
  entries; a slow or failed HTML response (it arrived in 23–85 ms); a network outage (none logged in these windows).

**What is not established:** why Chromium aborts or fails those script requests. The timing (aborts at the instant the test
calls `page.goto('/products/edit/')` right after the save's client-side move to `/products/`, while that page is still
loading and prefetching chunks) suggests an interaction between a hard navigation and in-flight requests for the same
chunks, but a direct test of that (navigate immediately after the URL change) produced 0 stalls in 200 loads, so it is
not confirmed. **No fix was made** (application or test): none is supported by the evidence yet.

**Possible next steps (need a decision):** (a) capture a Chromium net-log (`--log-net-log`) or service-worker console
during a reproduction to see why the script requests are aborted; (b) independently of the trigger, whether the app should
recover from a chunk that fails to load (e.g. an error boundary that reloads once around the lazily loaded signed-in shell),
which is an application change for the product owner to decide; (c) in the test, wait for the product list to show the
saved product before the next navigation: a meaningful state, but not shown to remove the failure.

## Blank `/products/edit/` page: network investigation (18 Dec 2026)

**Method** (all scratch, nothing committed): a temporary copy of the 50-item test's set-up recording the browser's
DevTools-protocol network and page events (initiator, service-worker involvement, cancellations), every removal of a
chunk `<script>` element with the remover's stack, and, against a scratch copy of the demo build whose `sw.js` was
instrumented (served via the existing `E2E_DEMO_DIR` switch), the service worker's own log of each fetch event, the
page's abort signal and how its `respondWith` settled. Installed Edge, 4 workers, retries off.

**Reproductions:** 7 blank pages in 240 instrumented runs (~2.9%): 1/48, 2/64, 2/64, 2/64. None near a Wi-Fi change
(Windows NetworkProfile log; the runs that failed at sign-in during Wi-Fi drops were excluded).

**What happens (established; the same in all 7):**
1. The test's `page.goto('/products/edit/')` commits; the parser requests the page's 11 initial scripts. No further
   navigation, no test action and no client-side route change happens until the page is already broken.
2. The service worker receives every script request and answers **every one with 200 from Cache Storage** (its own
   log; no rejections, no client aborts, no restart: it had been running for 30–40 s).
3. For one to four of those scripts the page **never receives the response** (no `responseReceived`), and the browser
   fires an `error` event on the `<script>` element instead.
4. webpack's chunk loader, which had attached to that existing `<script>` element, handles the error: it reports
   `Loading chunk N failed (error: …)` and removes the element. **Removing the element is what cancels the request**:
   that is the `net::ERR_ABORTED` / `canceled: true` seen earlier. The aborts are a consequence, not the trigger.
5. The chunk never runs, the Next.js entry (or the page or layout) never starts, and the app has no error path for a
   chunk that fails, so the page stays blank. (The `404` in the console is `/favicon.ico`, unrelated.)

**Service-worker comparison:** the same set-up with service workers blocked in the browser context: **0 blank pages in
128 runs** (all responses from the server, none from a service worker). With the worker: 7 in 240. The failure needs the
service-worker path.

**Classification:**
- Not a test navigation race: no navigation or test action overlaps the failure (also 0 stalls in 200 loads that
  navigated immediately after each save, 15 Dec).
- Not the app's service-worker logic: it answers correctly (200 from cache) every time.
- Not application logic: webpack and Next.js only react to the browser's script `error`.
- **A browser-level failure to deliver a service-worker response for a parser-inserted script** (installed Microsoft
  Edge, under heavy parallel load), i.e. categories 2 and 3 of the brief. Why the browser drops the response is **not
  established** (it happens inside the browser, between the worker's answer and the renderer). Not yet compared with
  Playwright's bundled Chromium, which CI uses: it is not installed on this machine.
- Separate application observation, not the trigger: a chunk that fails to load leaves a blank page with no recovery.

**Targeted test fix: not justified.** Waiting for the saved product in the list before navigating would not address a
failure that starts inside the new page with no navigation involved; no test change was made.

## Blank `/products/edit/` page: bundled Chromium comparison (18 Dec 2026)

**Browsers:** Playwright **1.65.2**; its bundled **Chromium 159.0.8154.6** (build `chromium-1255`; headless runs use the
matching Chrome Headless Shell, as in CI, which installs it with `npx playwright install --with-deps chromium` and sets no
`PW_CHANNEL`). Earlier runs: installed **Microsoft Edge 159.0.4402.70**.

**Same experiment as the Edge runs:** the same temporary instrumented copy of the 50-item test's set-up (16
product-form loads per run), the same scratch demo build with the instrumented `sw.js` (`E2E_DEMO_DIR`), service workers
active, 4 workers, retries off; only the browser changed. No app, test, configuration or service-worker change.

| Browser | Runs (product-form loads) | Blank pages | Rate per run |
|---|---:|---:|---:|
| Edge 159.0.4402.70, service worker active | 240 (~3,840) | 7 | ~2.9% |
| Edge, service workers blocked | 128 (~2,048) | 0 | 0% |
| **Bundled Chromium 159.0.8154.6, service worker active** | **240 (3,792 counted in the 237 completed runs)** | **3** | **~1.25%** |

The Chromium run took 50.6 min (12:28–13:18 local); none of the 3 blank pages was within 3 minutes of a connectivity
change (Windows NetworkProfile log).

**Same mechanism in Chromium (all 3):** the service worker answered every failed script with 200 from Cache Storage
(its own log: no rejections, no client aborts, no restart), the page never received the response, and the request
ended `net::ERR_ABORTED`, `canceled: true`. Variants seen: one initial chunk (`255`); five initial chunks including the
webpack runtime and React DOM; and the lazily loaded chunk `638` (`Loading chunk 638 failed`).

**Correction to the 18 Dec network entry above (step 4):** in two of the three Chromium captures (and in the Edge
captures of the 10:13 batch) **no script element was removed**, and in one the webpack runtime itself was cancelled, so
webpack could not have removed anything. **The browser cancels these service-worker-served requests itself**; webpack's
removal of the element, when webpack is already running, is clean-up after the failure, not its cause.

**Differences between the browsers:** the rate is lower in Chromium (3/240 against 7/240 in Edge), but with these counts
the difference is not statistically meaningful (Fisher's exact test, two-sided p ≈ 0.34). The mechanism is the same.

**Bearing on the Batch 6 stability gate:** switching the local gate to bundled Chromium would match CI's browser, but it
does not remove this failure: it reproduces in the browser CI uses. In a full-suite run the 50-item test does this set-up
once, so at ~1–3% per run this failure alone would break about 14–30% of 12-run sequences (1 − 0.9875¹² ≈ 14%;
1 − 0.971¹² ≈ 30%). The cause inside the browser remains not established.

## Start-up chunk recovery: controlled experiment (18 Dec, bundled Chromium)

**What changed:** the app now has a small inline start-up script (`src/lib/recovery/chunk-recovery.ts`, injected in
`src/app/layout.tsx`). If an app script under `/_next/static/` fails, or a `ChunkLoadError` is raised, before the app
finishes starting, the script reloads once. Before reloading it writes a guard (`afroinv.chunkRecovery` in
sessionStorage, valid for 5 minutes). If the same tab fails again while the guard is set, it shows "The app did not
finish loading" with a **Try again** button instead of reloading again. The guard is cleared once the app shell has
initialised (`markAppReady()` in `AppShell` / `SignedInShell`) and no webpack chunk is still in flight. Nothing else is
cleared: not IndexedDB, local storage, auth, or the service worker or its caches.

**Set-up:** the same as the Chromium experiment above: the instrumented copy of the 50-item test's set-up (16
product-form loads per run), a scratch demo build that includes the recovery script and the instrumented `sw.js`,
service workers active, 4 workers, retries off. Each product-form load was classified as one of: clean;
automatically recovered (a script failed, one reload, form shown); failed recovery (message shown); unresolved (blank);
or reloaded without a failure.

| Browser | Runs | Product-form loads | Browser script failures | Automatic recoveries | Failed recoveries | Unresolved (blank) |
|---|---:|---:|---:|---:|---:|---:|
| Bundled Chromium 159.0.8154.6, before recovery | 240 | 3,792 (237 completed runs) | 3 runs | none | none | 3 |
| Edge 159.0.4402.70, before recovery | 240 | ~3,840 | 7 runs | none | none | 7 |
| **Bundled Chromium 159.0.8154.6, with recovery** | **240 (240 passed)** | **3,840** | **2 loads** | **2** | **0** | **0** |

Playwright 1.65.2. The run took 68.8 min (14:55–16:04 local), with 0 reloads that had no failure behind them.

**Mechanism unchanged:** both failures were the same browser cancellation (`net::ERR_ABORTED`, `canceled: true`) of
scripts the service worker had answered with 200. In one load both `4bd1b696` and `255` failed; in the other only
`4bd1b696` failed. In both, the reload loaded the form, the recovery state ended `ready` and the guard was cleared. The
recovery hides the effect of the failure; it does not stop the failure from happening.

**Connectivity:** the Windows NetworkProfile log shows one disconnect and reconnect at 15:38:38–15:38:57. Both recovery
events were later: 15:43:44 and 15:58:33. All traffic in this test goes to localhost.

**Other checks on this change:** typecheck, ESLint and the unit tests (544 passed, 9 skipped, including 11 new
recovery tests) all pass. Both builds pass: production at 1.78 MB with the bundle guard and no mock markers, and demo at
1.86 MB. The recovery e2e spec (`e2e/chunk-recovery.demo.spec.ts`, with service workers blocked so `page.route` can
inject failures) passed 9/9 with `--repeat-each=3`. One full demo suite in bundled Chromium, 4 workers, retries 0,
passed 69/69.

## Integration with main and formal 12-run gate, attempt 1 (24 Dec 2026)

**Integration:** `origin/main` (PRs #8–#13) was merged into this branch with a normal merge, `0a8e636`. Main's
signed-in frame changes (sidebar, header search, role labels, Audit log nav entry, first-password screen, skeletons)
were applied to `SignedInShell`, the lazily loaded part of the shell that Batch 6 split off. `AppShell` keeps the light
start-up path, `markAppReady()` and main's operator-area routing. The operator area also marks start-up as complete.
Checks on the merge:
- typecheck and ESLint clean;
- unit tests 581 passed, 9 skipped;
- production build 2.00 MB with the bundle guard and no mock markers;
- demo build 2.07 MB;
- chunk-recovery e2e 9/9.

The signed-out first load still contains no phone database, sync or signed-in code. In PR CI, the build job (which
includes the e2e suite) passed and Lighthouse failed (the known 3G TTI criterion). PR #7 is mergeable.

**Gate configuration:**
- command: `npx playwright test --project=demo --workers=4 --retries=0`;
- Playwright 1.65.2 with bundled Chromium 159.0.8154.6 (`PW_CHANNEL` unset);
- service workers active;
- no code, test or configuration changes.

Recovery events were recorded by a launch-time observer loaded with `NODE_OPTIONS=--require`. It sits outside the
repository and works per browser context, logging only when the recovery guard is written or the "did not finish
loading" message appears. With it loaded, the chunk-recovery spec still passed 6/6 and produced exactly the expected
events: one recovery attempt; one attempt plus one failed recovery; none.

**Result: stopped at run 1** (23:44–23:54, 10.5 min, 64 passed, 4 failed, no connectivity change). Other load on the
machine: about 2.6 of 8 cores were in use by an editor and a browser that were already open.

| Failure | What the page showed | Classification |
|---|---|---|
| `account:100` deactivate staff | the click did not take effect; the row stayed `active` | intermittent defect that predates the merge. Run alone ×6 it failed 2/6 on the merged build and 2/6 on the pre-merge `0b24e5e` build (two rounds each). |
| `full-suite:66` offline sale survives a reload | Sell screen, sync "Syncing…", no products for 20 s after sign-in | load-dependent: first sync not finished in time. Run alone 0/6 failures on either build. |
| `smoke:31` expired sign-in | same as `full-suite:66` | same: 0/6 failures alone on either build. |
| `full-suite:91` two devices | 60 s timeout; device A shows "1 to check" and the product "None left" | load-dependent (two tabs syncing one shop); not reproduced alone. |

**Recovery events in run 1:** outside `chunk-recovery.demo.spec.ts` (whose 2 recovery attempts and 1 failed recovery
are injected on purpose), there were **0 automatic recoveries, 0 failed recoveries and 0 blank pages**. None of the
four failures involved chunk loading. The observer's raw count of 68 failed `/_next/static/` script requests is mostly
route prefetches cancelled when tests navigate away. It is not a count of browser failures.

**Before the gate:** two full-suite runs on the merged code, before pushing, also failed:
- run A had 5 failures: 2 during a Wi-Fi drop (the demo backend saw the browser offline), `sw-control:24`,
  `alerts:82` and `tips:14` (same "Syncing…" pattern);
- run B had 4 failures: `alerts:110`, `alerts:138`, `sw-control:24` and `full-suite:167`.

In `full-suite:167`, the browser cancelled scripts served by the service worker on two consecutive loads of the
product form. The recovery reloaded once and then showed its message, as designed: **1 automatic recovery
succeeded, then 1 failed recovery.** `sw-control:24` alone ×10 passed 10/10 on both the merged and the pre-merge
builds.

**Status:** the 12-run criterion has **not** passed. Batch 6 is not complete.

## Gate attempt 1 failures: cause, fix and diagnostic run (25 Dec 2026)

The original gate logs, traces and observer script are preserved unchanged, and verified by hash, at
`C:\Users\joelo\Neo-lab-evidence\batch-6-gate-2026-12-24` (outside the repository).

**Confirmed cause, shared by all three problems:**
- The demo backend wrote the demo shop (2,476 stock events, one IndexedDB transaction) lazily, inside the first sync
  after sign-in.
- The tests, like a person, move to another page straight after signing in. Under load the write had not finished,
  so leaving the page abandoned it.
- The next page found no shop and wrote it all again. Every other demo-backend call on that page queued in
  IndexedDB behind the write.

Evidence comes from an instrumented scratch build (outside the repository) under the four-worker mix:

| | Alone | Under four-worker load |
|---|---|---|
| Seed written in the first page | yes, 0.22–0.28 s | started but never finished (page left) |
| Re-seed in the next page: write + read back | — | 2.7–4.1 s + 0.8–1.0 s |
| `mock.load` in the first sync | 0.13–0.50 s | 3.9–10.3 s |
| Projection of the events (JavaScript) | 3–6 ms | 6–11 ms |
| App's write of the pull | 15–18 ms | 45–155 ms |

During a slow sync the page's main thread was almost idle (one long task of 258 ms), while a trivial IndexedDB read on a
separate probe database did not complete for over 7 s.

- **`account:100`:** an instrumented copy of the test failed 4/8 under load. The staff list loaded, then the Deactivate
  click came 0.4 s after the 10.3 s re-seed began. The deactivation's own request queued behind it and finished only
  after the test's 10 s wait. When checked afterwards, the status had changed but the audit record was not yet
  written. Ruled out: the click missing its target (Playwright found the button visible, enabled and stable),
  permissions, a confirmation dialog, a remount of the page (the row element was never replaced), a page reload, and a
  stale cached read (the staff calls read IndexedDB directly).
- **First sync (`full-suite:66`, `smoke:31`, `tips:14`):** the same re-seed inside the first sync. The Sell screen
  waits for it.
- **Two devices (`full-suite:91`):** in gate run 1 the first Sell grid after sign-in took 14.5 s of the 60 s budget,
  the same symptom on the same path. The rest of the test was slow under load and it timed out during its final read.
  The "1 to check" conflict is expected (the second sale took more than was left). This classification rests on the
  trace and the shared path; that test was not separately instrumented.

**Fix (demo backend only, `src/lib/api/mock/server.ts`):**
- Signing in through the demo backend (login, register, accept invite) now makes sure the shop's data is stored
  before the sign-in completes. It runs under the existing write lock, in one transaction, and reads nothing back
  (`MockServer.ensureState`), as a real server's data exists before anyone signs in.
- The first sync then only reads.
- No test, timeout or assertion was changed. Production builds contain no demo backend; the bundle guard checks this.
- Regression test: `tests/mock-sign-in-shop-ready.test.ts`. 2 of its 3 tests fail on the old code: no stored state
  after sign-in, and a second write of all 2,476 events.

**Focused results (four workers, retries 0; `account:100`, `smoke:31`, `full-suite:66`, `full-suite:91`, `tips:5` and
a timing probe, ×8 each):**

| Build | Failures | Opening Sell → products shown | Sign-in → Home |
|---|---|---|---|
| Unfixed `f45facd` | `account:100` 1/8 | 2.8–10.8 s | 2.0–4.3 s |
| Fixed | 0/48 (and 0/96 in two earlier rounds) | 1.6–2.9 s | 2.8–7.0 s (the write now happens once, here) |

**Checks:**
- typecheck and ESLint clean;
- unit tests 584 passed, 9 skipped;
- production build 2.00 MB with the bundle guard and no mock markers;
- demo build 2.07 MB. One demo build attempt exited 1 with its output not captured; the rebuild passed.
- chunk-recovery e2e 9/9.

**Diagnostic full suite (not the formal gate):** `npx playwright test --project=demo --workers=4 --retries=0`,
bundled Chromium 159.0.8154.6, service workers active, with the recovery observer.
- Result: **68/68 passed** in 5.0 min (01:16–01:21). CPU was 26% at the start (lighter than gate run 1), and there was
  no connectivity change.
- Durations: `account:100` 16.0 s, `full-suite:66` 18.4 s, `smoke:31` 11.0 s, `full-suite:91` 40.6 s (limit 60 s),
  `tips:5` 17.2 s.
- Recovery events outside the chunk-recovery spec: 0 automatic recoveries, 0 failed recoveries, 0 blank pages. The
  spec's deliberate events: 2 attempts and 1 failed recovery, as designed.

The formal 12-run sequence has not been restarted. Batch 6 is not complete.

## Remaining risks before the gate: alerts, sw-control:24, two devices, consecutive cancellations (25 Dec 2026)

Evidence for this section is preserved at `C:\Users\joelo\Neo-lab-evidence\batch-6-investigation-2026-12-25`.
Instrumented scratch builds (outside the repository) logged the demo backend's and the push steps' timings.

**`alerts:82/110/138` (card stays "Turning on…" or "off"): confirmed.**
- Turning notifications on ends with registering the subscription with the demo backend. That registration queued in
  IndexedDB behind the demo backend's full reads.
- Before `e82984f`, on the pre-fix build, `alerts:110` failed 2/6. In those runs the `/alerts/` page wrote the 2,476
  seed events twice at once: the sync's pull and the page's own read each found no shop. That took 8.6–17.3 s, and the
  other backend calls waited 13–21 s. `e82984f` removed this.
- After it, `alerts:82` still failed 1/8 under load. Measured near-misses show the reason: the page still read all
  stored events twice at the same time (sync pull plus page read; `MockServer.load()` had no in-flight sharing). The
  subscription's `who()` lookup waited for the second read: up to 7.0 s, with turn-on taking up to 7.5 s.
- Fix `fb8dfdd`: concurrent callers share one read. It is safe with the existing locks, because reads hold the shared
  lock and writes wait for the exclusive one.
- Regression test `tests/mock-server-shared-read.test.ts`: 3 concurrent calls read the stored events once (3 times on
  the old code), and a write still forces a new read.

| Heavier mix, same instrumentation | Without sharing | With sharing (heavier load, CPU up to 87%) |
|---|---|---|
| Concurrent full reads avoided | 0 | 45 |
| Turn-on (median / p90 / max) | 1,445 / 6,411 / 7,546 ms | 469 / 2,288 / 3,314 ms |
| `who()` lookup (median) | 990 ms | 15 ms |

**`sw-control:24` (`already-controlled` instead of `claimed`): confirmed test timing defect.**
- The test held the next page for a fixed 6 s, assuming the worker would activate within that time.
- Across 8 instrumented runs the outcome followed the order exactly:
  - activated before release (2.4–5.6 s against 6.9–7.6 s): `claimed` (6 runs);
  - activated after release (18.0 s / 8.0 s against 9.8 s / 7.3 s): `already-controlled` (2 runs). The worker's own
    `clients.claim()` then caught the page, the race under test never happened, and the app behaved correctly.
- Fix `9e52d6d`:
  - the test waits until the welcome page has registered the worker;
  - it holds `/` until that worker is `activated` (which is after its `clients.claim()`), with a 30 s bound;
  - all assertions are unchanged.
- A first version, without the registration wait, deadlocked once under extreme load: the worker had not been
  registered before the test navigated away. The committed version fixes that.
- Results:
  - 8/8 under load (CPU 80–84%);
  - against a scratch build in which the app never sends its claim request, the test still fails 2/2 at "becomes
    controlled", so it still detects DEF-027.

**`full-suite:91` two devices (measured; no change made):**
- Alone (CPU about 80% from other programs): 24–31 s. This breaks down as:
  - each sign-in: 1.7–2.7 s;
  - first Sell grid: about 1.5 s (the 14.5 s seed wait of gate run 1 is gone);
  - each "Sync now": 1.5–2.3 s, because the button waits for the sync that every newly opened `/sync/` page starts.
- The test opens about 11 pages. Each new page gives the demo backend an empty cache, and its first call reads all
  2,476 events. Under four workers each such read took 0.8–7.5 s, giving 40–72 s in total; under heavy load it
  failed 1/6 and 4/6.
- The "1 to check" conflict is correct behaviour: the second device sells more than was left. It is unchanged.
- There is no sync defect. The remaining time is the per-page demo-backend read, scaled by machine load.
- No timeout was changed.

**Consecutive browser cancellations (review; no change made):**

| Source | Recoveries | Failed recoveries |
|---|---:|---:|
| Controlled 240-run experiment (3,840 product-form loads) | 2 | 0 |
| Full-suite runs since the recovery (18 Dec, two pre-push runs, gate run 1, two diagnostic runs) | 3 (`full-suite:167`, then `smoke:25` in diagnostic run 2) | 1 (`full-suite:167`, pre-push run B) |
| Focused runs on 25 Dec (`tips:5`) | 1 | 0 |

- In the one failed recovery, the reload's own webpack runtime was cancelled 0.4 s after the first cancellation. The
  two events were correlated, not independent.
- The retry state was shown correctly: an alert with "Try again".
- Data: the reload happens only during start-up, before the screen is usable, and clears nothing (unit-tested). Saved
  changes are already in IndexedDB before any page change, so no saved data or completed operation can be lost.
- One failed recovery is not enough evidence to change the guard or the reload limit. A second automatic reload
  straight away would likely meet the same correlated cancellation.

**Demo-backend initialisation (`e82984f`) re-verified:**
- login, register and accept-invite each await `ensureState` (under the exclusive lock, one transaction) before
  returning;
- the first sync reads (2 regression tests);
- concurrent sign-ins keep one consistent shop (regression test);
- the production bundle contains none of `ensureState`, `withShopReady`, `createState` or `afroinv-mock-server`.

**Checks:**
- typecheck and ESLint clean;
- unit tests 586 passed, 9 skipped;
- production build 2.00 MB with the bundle guard;
- demo build 2.07 MB;
- chunk-recovery 9/9;
- focused run of `alerts:82/110/138`, `account:100`, `smoke:31` and `sw-control:24` ×6: 36/36, with CPU 85% before
  and 100% after.

**Diagnostic full suite 2 (not the gate): FAILED, 53 passed / 15 failed.**
- It ran on `fb8dfdd` plus the first `sw-control` version (before `9e52d6d`). It took 21.8 min (02:43–03:05) against
  5.0 min on 25 Dec, with CPU at 100% at the start (an editor was using about 4 of 8 cores) and no connectivity change.
- Classification:

| Failures | Tests | Cause |
|---|---|---|
| 6 | `alerts:158`, `dialogs:56`, `full-suite:116`, `offline-navigation:50/69/171`, `sync:22` | the welcome page's demo sign-in button was not clickable within 60 s: starvation before any sign-in |
| 5 | `account:80`, `alerts:71`, `alerts:138`, `dialogs:37` | sign-in did not reach Home within 20 s; since `e82984f` the one-time shop write is part of sign-in, which took up to 23.7 s at 87% CPU |
| 2 | `full-suite:167` (600 s), `alerts:200` | timed out under the same load |
| 1 | `smoke:25` | one successful automatic recovery, then its 10 s wait ran out |
| 1 | `sw-control:24` | the deadlock in the first test version; fixed in `9e52d6d` |

- It was not rerun, per instructions.

**Status:** the 12-run gate has not been started. Batch 6 is not complete.

## Formal 12-run gate, attempt 3: PASSED (25 Dec 2026)

**Code under test:** `b2d21c4`, frozen. Application code is unchanged since `fb8dfdd`. After it, only two test commits
were made:
- `c686c9d`: the shared-read unit test no longer depends on Web Locks (CI uses Node 22);
- `b2d21c4`: `sellOneWithEnoughStock` waits for the Sell grid's first product before counting.

**Earlier attempts:**
- Attempt 2 (same code before `b2d21c4`) passed runs 1–11 at 68/68. It stopped at run 12 on `sync:73`: the helper
  counted the Sell grid while the reloaded page had not yet drawn it. This was a test synchronisation defect, fixed in
  `b2d21c4`.
- Evidence: `C:\Users\joelo\Neo-lab-evidence\batch-6-gate2-2026-12-25`.

**Configuration:**
- command: `npx playwright test --project=demo --workers=4 --retries=0`;
- Playwright 1.65.2 with bundled Chromium 159.0.8154.6 (`PW_CHANNEL` unset);
- service workers active;
- demo build `out-demo`, built from source identical to `fb8dfdd` (no build input has changed since);
- launch-time recovery observer.

The my-portfolio dev servers, Codex sessions and Edge were stopped before the gate. VS Code (this session's host)
remained open: CPU at the start of each run was 16–73%, and free RAM was 5.1–6.0 GB.

| Run | Start | Duration | Result | CPU at start | Free RAM | Real recoveries / failed / blank |
|---:|---|---:|---|---:|---:|---|
| 1 | 17:25 | 4.9 min | 68/68 | 28% | 6.0 GB | 0 / 0 / 0 |
| 2 | 17:30 | 5.2 min | 68/68 | 73% | 5.5 GB | 0 / 0 / 0 |
| 3 | 17:35 | 3.5 min | 68/68 | 61% | 5.9 GB | 0 / 0 / 0 |
| 4 | 17:39 | 3.6 min | 68/68 | 34% | 5.6 GB | 0 / 0 / 0 |
| 5 | 17:43 | 4.1 min | 68/68 | 18% | 5.7 GB | 0 / 0 / 0 |
| 6 | 17:47 | 4.1 min | 68/68 | 70% | 5.5 GB | 0 / 0 / 0 |
| 7 | 17:51 | 3.8 min | 68/68 | 46% | 5.7 GB | 0 / 0 / 0 |
| 8 | 17:55 | 3.7 min | 68/68 | 26% | 5.8 GB | 0 / 0 / 0 |
| 9 | 17:58 | 3.8 min | 68/68 | 16% | 6.0 GB | 0 / 0 / 0 |
| 10 | 18:02 | 3.7 min | 68/68 | 38% | 5.5 GB | 0 / 0 / 0 |
| 11 | 18:06 | 3.8 min | 68/68 | 54% | 5.4 GB | 0 / 0 / 0 |
| 12 | 18:10 | 3.7 min | 68/68 | 23% | 5.1 GB | 0 / 0 / 0 |

**Results:**
- No failures, retries or flaky tests in any run, and no connectivity changes.
- In each run, `chunk-recovery.demo.spec.ts` produced its 3 deliberately injected recovery events (2 attempts, 1
  failed recovery), as designed. These are not counted above.

**Previously unstable tests, range across the 12 runs:**

| Test | Duration range |
|---|---|
| `account:100` | 9.6–21.3 s |
| `full-suite:66` | 12.7–21.3 s |
| `full-suite:91` | 26.4–37.9 s (limit 60 s) |
| `full-suite:167` | 35.4–47.3 s |
| `smoke:31` | 7.9–14.6 s |
| `tips:5` | 12.2–18.6 s |
| `sw-control:24` | 5.4–12.7 s |
| `sync:73` | 14.7–23.8 s |
| `alerts:82` | 5.1–29.2 s |
| `alerts:110` | 21.9–30.9 s |
| `alerts:138` | 7.3–26.9 s |

**Evidence:** every run's log and observer file is preserved, verified by hash, at
`C:\Users\joelo\Neo-lab-evidence\batch-6-gate3-2026-12-25`. With the gate's exact command, Playwright keeps traces
only for failed tests, and no test failed.

**Status:** the 12-consecutive-run browser stability criterion is met. The Lighthouse 3G TTI criterion remains unmet
and is an open acceptance decision, so Batch 6 is not marked complete.
