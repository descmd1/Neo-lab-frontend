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
