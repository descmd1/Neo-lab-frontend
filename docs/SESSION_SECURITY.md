# Session and token storage: current implementation and limitations

| | |
|---|---|
| Task | FE-05.1 (parent FE-05), FE-04.1 (parent FE-04). Defects DEF-015 (frontend part), DEF-022, DEF-023 |
| Status | **Temporary implementation.** This is **not** the final production security decision. That needs the backend to confirm cookie support (backend readiness report §4, A8) and a product/security review. |
| Code | [`src/lib/auth/session.ts`](../src/lib/auth/session.ts), [`src/lib/auth/renewal.ts`](../src/lib/auth/renewal.ts), [`src/lib/api/http-client.ts`](../src/lib/api/http-client.ts) |
| Tests | [`tests/auth.test.ts`](../tests/auth.test.ts) (AUD-AUTH-01 to 09) |

## 1. What is stored where

| Item | Where | Survives app restart? | Notes |
|---|---|---|---|
| Access token | **JavaScript memory only** | No | Never written to `localStorage` or IndexedDB (test AUD-AUTH-05) |
| Session profile: user id, name, role, phone; business id, name, currency | `localStorage` (`afroinv.profile`) | Yes | No secrets. Lets the shop keep working offline after a restart |
| Refresh credential, **storage mode** (default today) | `localStorage` (`afroinv.refresh`) | Yes | **TEMPORARY.** See §3 |
| Refresh credential, **cookie mode** (`NEXT_PUBLIC_AUTH_REFRESH=cookie`) | HttpOnly, Secure, SameSite cookie set by the server | Yes (browser-managed) | Preferred. JavaScript never sees it. Implemented on the frontend; **can't be verified until the backend supports it** |
| "Sign-in expired" flag | `localStorage` (`afroinv.authExpired`) | Yes | Stops a restarted app from hammering the refresh endpoint |
| Business data (products, stock, outbox of unsent changes) | IndexedDB | Yes | **Never removed by session expiry** (test AUD-AUTH-04). Wiping it when the *user* changes is FE-10.2 (Batch 2) |

The old format (the whole session, access token included, under `afroinv.session`) is migrated automatically on first load: the profile and refresh token are kept, the access token is dropped, and the old key is deleted (test AUD-AUTH-05).

## 2. Session states shown to people

| State | Meaning | What the app does |
|---|---|---|
| **Connected** (`active`) | Valid access token: the server session is confirmed | Normal sync |
| **Working on this phone** (`unconfirmed`) | Profile present, no valid access token yet (just restarted, or offline) | Everything works on data stored on the phone. The next server call renews the session first. Not an error. |
| **Sign-in expired** (`expired`) | The server refused to renew | Banner: "Your sign-in has expired. Everything on this phone is safe, and you can keep working." The sync pill reads "Sign in to send N". Sync makes **no server calls**. Unsent changes stay queued (**never rejected** because of expiry, test AUD-AUTH-08). Only the **same** person can sign back in from the banner; another person's sign-in is refused there (account switching is FE-04.5 / FE-05.4, Batch 2). |
| Signed out | No profile | Sign-in screen (full screens: Batch 2) |

The account card on **More** always shows which of these applies, so working on data stored on the phone is never mistaken for a confirmed server session.

## 3. Limitations of the temporary storage mode

1. **A refresh token in `localStorage` can be read by any script running on the page.** If an XSS bug ever let an attacker inject script, they could steal the refresh token and keep a session alive from elsewhere.
2. It lasts until the token expires or is revoked, even after the browser is closed.
3. It's per browser profile. Anyone who unlocks the phone and opens the app is treated as the signed-in person (as with most shop PWAs). Shared-phone handling is Batch 2.

**Mitigations required before handling real shop data in storage mode:**
- A strict Content-Security-Policy on the hosting origin. No inline or third-party scripts are needed (system fonts only, no external scripts).
- A short refresh-token lifetime with **rotation on every use** (the frontend already stores the rotated token, test AUD-AUTH-09) and reuse detection on the server.
- Revoke on sign-out (`POST /auth/logout`, pending, Batch 2), and wipe local data when the user changes (Batch 2).

**Recommended production setting:** `NEXT_PUBLIC_AUTH_REFRESH=cookie` once the backend sets an HttpOnly, Secure, SameSite refresh cookie on `/auth/login` and `/auth/refresh` and allows credentialed CORS from the PWA origin.

## 4. Renewal rules (bounded and single-flight)

| Rule | Behaviour | Test |
|---|---|---|
| Single flight | Concurrent requests that need a new token share one renewal | AUD-AUTH-01: 5 parallel 401s → 1 renewal |
| Skip if already renewed | A request whose 401 arrives after another request renewed retries with the new token, without renewing again | AUD-AUTH-01 |
| Bounded retry per request | At most 1 renewal plus 1 retry. A 401 after a successful renewal → session expired (never loops) | AUD-AUTH-02 |
| Network failure during renewal | 3 attempts in total (waits of 1 s, then 3 s), then "offline". The session is kept | AUD-AUTH-03, 03b |
| Renewal refused (400/401/403) | Session expired. Tokens dropped; profile and all data kept | AUD-AUTH-04 |
| After a restart | First server call renews, then uses the new token | AUD-AUTH-09 |
| Cookie mode | Refresh sent with `credentials: 'include'` and an empty body; other API calls use `same-origin` | AUD-AUTH-06 |

**Before-fix evidence:** run against the original client at `6f0b901`, 5 parallel 401s caused **5** renewals, and an always-401 server caused **26** renewals before the test's loop guard stopped it ([`docs/remediation-evidence/batch-0/before-fix.txt`](remediation-evidence/batch-0/before-fix.txt)).

## 5. Not verified yet (needs a real backend)

- Cookie mode end to end (Set-Cookie, rotation, CORS with credentials).
- Real token lifetimes, rotation and reuse detection.
- `401` vs `403` semantics as described in backend readiness report §4 (A2).
- Logout revocation (Batch 2 adds the call).
