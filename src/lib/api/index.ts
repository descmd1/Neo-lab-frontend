import type { ApiClient } from './client';
import { HttpApiClient } from './http-client';
import { MockApiClient } from './mock/server';
import { getSession, setSession } from '../auth/session';

export type ApiMode = 'mock' | 'http';

/**
 * Which backend the app talks to, decided at BUILD time.
 * - NEXT_PUBLIC_API_MODE=mock or =http always wins.
 * - Otherwise a production build uses the real API, so a live site never shows the demo shop by
 *   accident; `next dev` uses the in-browser demo backend.
 */
const MODE_SETTING = process.env.NEXT_PUBLIC_API_MODE;
export const API_MODE: ApiMode =
  MODE_SETTING === 'mock' ? 'mock' : MODE_SETTING === 'http' || process.env.NODE_ENV === 'production' ? 'http' : 'mock';

/** Base URL of the Nest.js API (no trailing slash). Empty = not configured. */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');

/** True when the real API is selected but its address was not set at build time. */
export const API_MISCONFIGURED = API_MODE === 'http' && API_URL === '';

let client: ApiClient | null = null;

/** The one place that decides mock vs real backend. Set NEXT_PUBLIC_API_MODE=http to switch. */
export function api(): ApiClient {
  if (client) return client;
  const ctx = { getSession, getRole: () => getSession()?.user.role ?? 'owner' };
  client = API_MODE === 'http'
    ? new HttpApiClient(API_URL, ctx, setSession)
    : new MockApiClient(ctx);
  return client;
}

/** The real-backend client (account and staff calls exist only there). Null in mock mode. */
export function httpApi(): HttpApiClient | null {
  const c = api();
  return c instanceof HttpApiClient ? c : null;
}

/** Tests / dev tools can inject a client. */
export function setApi(c: ApiClient | null): void {
  client = c;
}
