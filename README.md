# Stock — Afro food inventory PWA

Mobile-first, offline-first inventory app for small African food businesses (Next.js · TypeScript · Tailwind · Dexie).

```bash
npm install
npm run dev          # http://localhost:3000 — runs against the built-in mock backend
npm test             # domain + sync tests (FEFO, two-device merge, no duplicates, reports)
npm run build        # static export to ./out, injects the SW precache list, fails if > 5 MB
```

To use the real API, copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_API_MODE=http` and `NEXT_PUBLIC_API_URL`.

- **Plan, task status and backend contract:** [docs/FRONTEND_PLAN.md](docs/FRONTEND_PLAN.md)
- **API types:** `src/lib/api/contract.ts` · **Endpoints:** `src/lib/api/http-client.ts`
- **Demo tools** (role switch, offline toggle, reset) are under More. Add `?device=B` to the URL to act as a second phone.
