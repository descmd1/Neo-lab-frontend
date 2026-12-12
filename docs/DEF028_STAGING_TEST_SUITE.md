# DEF-028 opt-in staging integration suite

| | |
|---|---|
| File | `tests/staging/def028.staging.test.ts` |
| Purpose | Exercise the **real** backend DEF-028 endpoints (`/stock/counts…`) and the refresh permissions (backend batch B1) from the frontend's `HttpApiClient`, including authorization failures |
| Default | **Skipped.** The normal `npm test` run, the browser suite and CI do not run it, and the frontend's default integration target is unchanged (owner's decision, 7 Dec 2026). Everyday frontend tests keep using the demo backend |
| Status | **Passed on 12 Dec 2026 against a local controlled backend** (`main` at `404a45b`, isolated database, provisioned test shops): 7 passed, 0 skipped, plus the outbox test (1 passed). Not run on staging or production. Evidence: [`remediation-evidence/def-028/staging-suite.txt`](remediation-evidence/def-028/staging-suite.txt). The owner accepted a local, controlled backend as the A17 environment |
| Second file | `tests/staging/def028-outbox.staging.test.ts`: a held count through the phone's real outbox, sync engine and HttpApiClient (same variables and safety rules) |

## What it needs (all required; otherwise every test is skipped)

| Variable | Meaning |
|---|---|
| `STAGING_API_URL` | Backend staging base URL, no trailing slash |
| `STAGING_DEF028_CONFIRM` | Exactly `I_UNDERSTAND_THIS_WRITES_TO_TEST_SHOPS` |
| `STAGING_SHOP_A_OWNER_EMAIL`, `STAGING_SHOP_A_OWNER_PASSWORD` | Owner of **test shop A** |
| `STAGING_SHOP_B_OWNER_EMAIL`, `STAGING_SHOP_B_OWNER_PASSWORD` | Owner of **test shop B** (a different business) |
| `STAGING_TEST_EMAIL_DOMAIN` | A domain for the staff accounts the suite creates (e.g. `example.test`) |

Credentials are passed as environment variables for one run only. Never commit them or put them in `.env` files that are checked in.

### Test shops (provisioned once by the backend team on staging)

- **Two businesses** whose names start with **`DEF028 TEST`** (for example `DEF028 TEST A`, `DEF028 TEST B`), each with its own owner account. These businesses are used only by this suite.
- Shop A has at least one product whose name starts with `DEF028 TEST`, with a base unit.

## Safety rules (enforced by the suite)

- **Before any write:** it signs in both owners and **aborts** if either business name lacks the `DEF028 TEST` marker, or if A and B are the same business.
- **Shop A only:** all writes go to test shop A. It creates three staff accounts with unique names per run (a manager and two attendants), appends count reviews and one sale per run, and deactivates its staff at the end. It changes the role of its own manager temporarily, to test refresh, and restores it.
- **Shop B is only read from,** to prove cross-business isolation (expected 404s).
- **No deletes,** no changes to ordinary staging data, no operator commands.

## What it tests

| Test | Covers |
|---|---|
| B1 refresh | The refresh response carries user and permissions; a demotion shows at the next refresh (A9) |
| Send for review | `POST /stock/counts` by an attendant; decimal strings unchanged (A1, A12) |
| Authorization failures | 403 `user_mismatch` for someone else's id; attendant confirm and return 403; another attendant 404 and not listed; another business 404 on get and confirm, not listed (A2, A7, A8, A16) |
| Confirm | Counter and confirmer kept; counting and confirmation times differ; concurrent and repeated confirmation post one set of events, with the same event ids (A4, A5, A15) |
| Return | A returned count can't be confirmed (409); the counter sees the reason (A5) |
| Stale by movement | A sale after counting → `stock_movement_detected`; 409 `stale_count_unacknowledged` without acknowledgement; confirmed with it (A14) |
| Stale by age | A count older than the threshold → `age_threshold_exceeded`, reported separately (A14) |
| Held count (outbox file) | Queued offline under the attendant; not sent while a manager and another attendant sign in and sync; sent under the counter when they return; the manager confirms it, counter kept (A6.1–A6.5) |

## How to run

```bash
STAGING_API_URL=https://<staging-api> \
STAGING_DEF028_CONFIRM=I_UNDERSTAND_THIS_WRITES_TO_TEST_SHOPS \
STAGING_SHOP_A_OWNER_EMAIL=... STAGING_SHOP_A_OWNER_PASSWORD=... \
STAGING_SHOP_B_OWNER_EMAIL=... STAGING_SHOP_B_OWNER_PASSWORD=... \
STAGING_TEST_EMAIL_DOMAIN=example.test \
npx vitest run tests/staging/def028.staging.test.ts --reporter=verbose
```

## Evidence required before DEF-028 can be marked complete

Saved in `docs/remediation-evidence/def-028/staging-suite.txt`:
1. The **backend commit** on `staging` that was tested, and its CI result.
2. The full verbose output: **7 passed, 0 skipped, 0 failed**. A skipped test is not a pass.
3. The run date and the test shop names, with **no credentials**: the variables are listed by name only.
4. Any 4xx or 5xx outside the asserted ones, with the request id from the error body.
