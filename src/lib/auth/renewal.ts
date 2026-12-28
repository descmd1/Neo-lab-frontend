import { ApiError, NetworkError, RateLimitedError, SessionExpiredError } from '../api/contract';
import { markSessionExpired } from './session';

/**
 * TOKEN RENEWAL (FE-04.1, fixes DEF-022 / DEF-023). Transport-agnostic: the HTTP client supplies
 * `refreshOnce`, which calls the refresh endpoint and stores the new session.
 *
 *  - Single flight: concurrent callers share one renewal.
 *  - Network failure: retried after each delay in `retryDelaysMs` (default 1 s, then 3 s), so
 *    3 attempts at most, then NetworkError. The session is KEPT (the phone is probably offline).
 *  - Too many requests (429): not retried here, since asking again at once cannot help. The session is KEPT.
 *  - Refused (400/401/403): the session is marked expired and SessionExpiredError is thrown.
 *    Data on the phone is not touched.
 *  - Anything else (e.g. 404 misconfiguration): rethrown as-is, session kept.
 */
export interface Renewer {
  renew(): Promise<void>;
  readonly inFlight: boolean;
}

export const DEFAULT_RENEW_RETRY_DELAYS_MS = [1_000, 3_000];

export function createRenewer(
  refreshOnce: () => Promise<void>,
  opts: { retryDelaysMs?: number[]; sleep?: (ms: number) => Promise<void> } = {},
): Renewer {
  const delays = opts.retryDelaysMs ?? DEFAULT_RENEW_RETRY_DELAYS_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let inflight: Promise<void> | null = null;

  async function run(): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        await refreshOnce();
        return;
      } catch (e) {
        if (e instanceof SessionExpiredError) {
          markSessionExpired();
          throw e;
        }
        if (e instanceof ApiError && (e.status === 400 || e.status === 401 || e.status === 403)) {
          markSessionExpired();
          throw new SessionExpiredError();
        }
        if (e instanceof NetworkError && !(e instanceof RateLimitedError) && attempt < delays.length) {
          await sleep(delays[attempt]);
          continue;
        }
        throw e;
      }
    }
  }

  return {
    renew() {
      if (!inflight) inflight = run().finally(() => { inflight = null; });
      return inflight;
    },
    get inFlight() { return inflight !== null; },
  };
}
