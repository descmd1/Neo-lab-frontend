# Stock — Afro food inventory PWA

Mobile-first, offline-first inventory app for small African food businesses (Next.js · TypeScript · Tailwind · Dexie).

```bash
npm install
npm run dev          # http://localhost:3000, runs against the built-in mock backend (demo data)
npm run lint         # ESLint (blocks mock / dev-tool imports from app code)
npm test             # unit + integration tests (FEFO, sync, no duplicates, auth renewal, isolation)
npm run build        # PRODUCTION build → ./out (http mode). Fails if > 5 MB or if any mock code,
                     # demo data or dev tooling is found in the output
npm run build:demo   # DEMO build → ./out-demo (mock backend), used for demos and E2E
npm run test:e2e     # Playwright smoke tests against ./out-demo and ./out (run both builds first)
```

On Windows, run these from a terminal whose current folder uses the drive letter's real case (`C:\...`, not `c:\...`). Otherwise Next.js and ESLint load some modules twice and fail. If Playwright's own Chromium can't be downloaded, set `PW_CHANNEL=msedge` (or `chrome`) to use an installed browser.

The production build always uses the real API (`NEXT_PUBLIC_API_MODE=http`); set `NEXT_PUBLIC_API_URL`. Session and token storage: see [docs/SESSION_SECURITY.md](docs/SESSION_SECURITY.md) (`NEXT_PUBLIC_AUTH_REFRESH=cookie|storage`).

- **Plan, task status and backend contract:** [docs/FRONTEND_PLAN.md](docs/FRONTEND_PLAN.md)
- **API types:** `src/lib/api/contract.ts` · **Endpoints:** `src/lib/api/http-client.ts`
- **Demo tools** (role switch, offline toggle, expire sign-in, reset) are under More, in demo builds only. Add `?device=B` to the URL to act as a second phone.
