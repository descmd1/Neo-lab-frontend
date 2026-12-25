# FE-20.1 Lighthouse results (Batch 6)

Local run, 13 Dec 2026, branch `feat/batch-6-full-suite-ci`, Windows 11, installed Edge (`CHROME_PATH`), `npm run lighthouse` on the production build (`NEXT_PUBLIC_API_URL=https://api.example.invalid`). Simulated throttling, not a real network: real 3G and devices stay external. Results vary by about ±0.4 s between runs.

## Plan's criterion: simulated 3G (gate)

Lighthouse 13.8.0, simulated regular 3G: 300 ms RTT, 700 Kbps, 4x CPU, production build served with gzip. Limit: LCP and TTI < 3000 ms.

| Page | Score | FCP | LCP | TTI | Speed index | TBT | Bytes | < 3 s |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| /welcome/ | 99 | 1516 ms | 1516 ms | 4052 ms | 1516 ms | 105 ms | 139 KB | **no** |
| /login/ | 95 | 1626 ms | 1626 ms | 4234 ms | 1626 ms | 236 ms | 136 KB | **no** |
| / | 89 | 1532 ms | 1532 ms | 4570 ms | 1555 ms | 426 ms | 143 KB | **no** |

## For comparison: Lighthouse's default mobile preset (`LH_PRESET=slow4g`)

Lighthouse 13.8.0, simulated slow 4G (Lighthouse default): 150 ms RTT, 1.6 Mbps, 4x CPU, production build served with gzip. Limit: LCP and TTI < 3000 ms.

| Page | Score | FCP | LCP | TTI | Speed index | TBT | Bytes | < 3 s |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| /welcome/ | 99 | 774 ms | 774 ms | 2103 ms | 774 ms | 113 ms | 139 KB | yes |
| /login/ | 100 | 770 ms | 770 ms | 2094 ms | 770 ms | 69 ms | 136 KB | yes |
| / | 82 | 785 ms | 785 ms | 2889 ms | 1639 ms | 730 ms | 143 KB | yes |

## Before the code-splitting in this change (same 3G preset)

| Page | LCP | TTI | Bytes |
|---|---:|---:|---:|
| /welcome/ | 1521 ms | 4680 ms | 189 KB |
| /login/ | 1519 ms | 4601 ms | 186 KB |
| / | 1515 ms | 4776 ms | 199 KB |

## Reading

- **Largest Contentful Paint is ~1.5 s on every page: under 3 s.**
- **Time to Interactive is ~3.9–4.6 s on simulated 3G: over 3 s. Not met.** What is left on the first load is essentially React DOM (53 KB) and the Next.js runtime (46 KB), compressed; hydration starts when they arrive (~3.7 s simulated). Code-splitting cannot remove them.
- Under Lighthouse's default slow 4G, every page is under 3 s for both.
- First-load JavaScript (Next build output): /welcome/ and /login/ 118 KB (were ~158 KB), / 103 KB (was 158 KB). The signed-in app (phone database, sync engine, navigation) now loads only when someone is signed in; Home's content loads with the screen.

## Diagnosis of the 3G TTI (14–15 Dec 2026, commit `b8e81ca`)

Same runner and settings as above (`scripts/lighthouse.mjs`: Lighthouse 13.8.0, simulated 300 ms RTT, 700 Kbps, 4x CPU,
gzip, HTTP/1.1, installed Edge); production build with `NEXT_PUBLIC_API_URL=https://api.example.invalid`. Nothing in the
runner, preset, metric or threshold was changed. The simulated waterfall was read from Lighthouse's own simulator
(`Simulator.allNodeTimings`, the optimistic and pessimistic Interactive graphs) in a scratch copy of the runner.

**Baseline (`npm run lighthouse` equivalent, 14 Dec):** /welcome/ 3884 ms, /login/ 3869 ms, / 4085 ms (LCP ~1.5 s,
TBT 68–72 ms). Two further /welcome/ runs on 15 Dec: 4471 ms, 4211 ms.

**How Lighthouse computes it here:** simulated TTI is the end of the last main-thread task longer than 50 ms (simulated),
and never before LCP. On every page and in both graphs that task is one boot task (webpack start-up, the Next.js router
and React hydration; ~51 ms observed, ~100–290 ms simulated). It starts the moment the React DOM chunk finishes downloading.

| /welcome/, simulated | Real build (15 Dec, run 2) |
|---|---|
| HTML downloaded | 0 → 1214 ms (time to first byte ~0.9 s at 300 ms RTT) |
| React DOM chunk `4bd1b696` (54.6 KB gzip, new HTTP/1.1 connection) | 1314 → 3728 ms |
| Next.js runtime chunk `255` (47.1 KB gzip, new connection) | 1314 → 3428 ms |
| App chunks + CSS (~25 KB, 8 requests) | done by ~2.4 s |
| Boot task → TTI | 4056 → 4145 ms |

The rest of the main thread is small (total blocking time ~70 ms); no expensive start-up work, render-blocking script, or
unnecessary request is on the critical path (the CSS is 6.4 KB; the post-load prefetches of /login, /join and /signup
start after the boot task and do not move it).

**Lower bound with no app code:** a scratch copy of the build in which every app chunk (`619`, `307`, `620`, `781`, the
layout and the page) was emptied and the CSS reduced to `body{}`, leaving only the HTML and the framework chunks:

| Run | TTI | React DOM chunk downloaded | Boot task |
|---|---:|---|---|
| 1 | 3811 ms | 1257 → 3666 ms | 3666 → 3811 ms |
| 2 | 4286 ms | 1436 → 3866 ms | 3866 → 4156 ms |
| 3 | 4110 ms | 1288 → 3713 ms | 3713 → 3940 ms |
| 4 | 4114 ms | 1287 → 3701 ms | 3701 → 3950 ms |

**Conclusion: the < 3 s TTI target is not reachable by changes to this app's code.** Even with zero app JavaScript and
CSS, the framework's own two runtime chunks (React DOM 54.6 KB + Next.js runtime 47.1 KB, gzip) arrive at ~3.7 s on
this simulated network (time to first byte ~1.2 s, then ~101 KB at 700 Kbps over new HTTP/1.1 connections with TCP slow
start), and the boot task needs them. Removing all app code moves TTI by ~0.1–0.3 s.

What it would take (each needs a decision; none was made or implemented here):
1. **A smaller runtime** than React DOM + the Next.js app router (~101 KB gzip): a framework/runtime change, excluded by
   the brief. Even at ~0 KB of runtime the HTML alone ends at ~1.2 s.
2. **A different serving setup for the measurement** (HTTP/2 on one warm connection, Brotli): changes the measured
   environment rather than the app; to be agreed with the product owner, not applied to make the gate pass. By the
   arithmetic above (HTML ~1.2 s + ≥1.16 s for 101 KB at 700 Kbps + boot), even an ideal transport would leave TTI at
   about 2.6–3.0 s: borderline, not a reliable pass.
3. **Agreeing the criterion** (e.g. the LCP-based reading, or Lighthouse's default slow 4G, where every page passes):
   the product owner's decision; not changed here.

## Revised acceptance criteria (approved 25 Dec 2026)

**Decision (product owner):** the plan's criterion, "LCP and TTI < 3 s on simulated 3G", is replaced by:

| Metric | Criterion |
|---|---|
| LCP, simulated regular 3G | below 2.5 s (release blocker) |
| TBT, simulated regular 3G | below 200 ms (release blocker) |
| TTI | measured and reported as a diagnostic, not a release blocker |

Approval was conditional on the current measurements meeting the new criteria. They do (below).

The original TTI requirement **was not met** and is not reported as passing. It is formally replaced because, on simulated
3G, TTI is bounded by downloading the framework runtime itself (React DOM and the Next.js runtime, about 101 KB
compressed), at about 3.7–4 s, whatever the app's own code. See "Diagnosis of the 3G TTI" above: removing all app code
moved TTI by about 0.1–0.3 s.

The simulated network conditions are unchanged: regular 3G with 300 ms RTT, 700 Kbps and 4x CPU slowdown, on the
production build served with gzip, Lighthouse 13.8.0, mobile.

**Measurements on the current code** (CI runs on GitHub's Ubuntu runner; application code is unchanged since
`fb8dfdd`):

| CI run (head) | Page | LCP | TBT | TTI (diagnostic) |
|---|---|---:|---:|---:|
| `c686c9d` | /welcome/ | 1,506 ms | 163 ms | 4,147 ms |
| | /login/ | 1,511 ms | 146 ms | 4,135 ms |
| | / | 1,532 ms | 73 ms | 3,997 ms |
| `b2d21c4` | /welcome/ | 1,512 ms | 81 ms | 4,043 ms |
| | /login/ | 1,507 ms | 98 ms | 4,055 ms |
| | / | 1,510 ms | 80 ms | 4,044 ms |
| `4e1d023` | /welcome/ | 1,504 ms | 104 ms | 4,058 ms |
| | /login/ | 1,521 ms | 118 ms | 4,075 ms |
| | / | 1,524 ms | 104 ms | 4,068 ms |

- LCP is 1.50–1.53 s against a 2.5 s limit.
- TBT is 73–163 ms against a 200 ms limit. TBT varies between runs on the same code (up to about 90 ms), so its
  margin, at least 37 ms here, is the one to watch.
- A local run on a busier machine (Windows, Playwright's Chromium) after the change also passed: LCP 1.51–1.54 s and
  TBT 101–181 ms.

**Enforcement:**
- `scripts/lighthouse.mjs` now fails if any page's LCP is 2.5 s or more, or its TBT is 200 ms or more.
- TTI stays in the report, marked as diagnostic.
- The CI `lighthouse` job is now blocking (`continue-on-error` removed).
