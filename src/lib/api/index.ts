import type { ApiClient } from './client';
import { HttpApiClient } from './http-client';
import { getSession } from '../auth/session';

export type ApiMode = 'mock' | 'http';

/**
 * Which backend the app talks to, decided at BUILD time.
 *  - NEXT_PUBLIC_API_MODE=mock or =http always wins (`npm run build` sets http, `npm run build:demo` sets mock).
 *  - Otherwise a production build uses the real API, so a live site never shows the demo shop by
 *    accident (e.g. a plain `next build` on a host); `next dev` uses the in-browser demo backend.
 */
export const API_MODE: ApiMode =
  process.env.NEXT_PUBLIC_API_MODE === 'http' || (process.env.NEXT_PUBLIC_API_MODE !== 'mock' && process.env.NODE_ENV === 'production') ? 'http' : 'mock';

/** Base URL of the Nest.js API (no trailing slash). Empty = not configured. */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');

/** True when the real API is selected but its address was not set at build time. */
export const API_MISCONFIGURED = API_MODE === 'http' && API_URL === '';

let client: ApiClient | null = null;

/**
 * The one place that decides mock vs real backend (FE-03.1 / DEF-021).
 * The mock is loaded with a dynamic import inside a condition the bundler evaluates at BUILD time,
 * so a production (http) build contains no mock server and no demo data.
 * The comparison must stay written out inline (not via API_MODE) for that to work.
 */
export async function initApi(): Promise<ApiClient> {
  if (client) return client;
  // Same rule as API_MODE, written out inline so the bundler removes the mock from production builds.
  if (process.env.NEXT_PUBLIC_API_MODE === 'http' || (process.env.NEXT_PUBLIC_API_MODE !== 'mock' && process.env.NODE_ENV === 'production')) {
    client = new HttpApiClient(API_URL);
  } else {
    const dev = await import('./mock/dev-tools');
    client = dev.createMockClient({ getSession });
  }
  return client;
}

/** The API client. Call initApi() once at start-up first (the app shell does). */
export function api(): ApiClient {
  if (!client) throw new Error('API not ready: initApi() must run first');
  return client;
}

/** Demo-only tools (demo sign-in, network switch, reset). Always null in a production build. */
export function loadDevTools(): Promise<typeof import('./mock/dev-tools')> | null {
  return process.env.NEXT_PUBLIC_API_MODE === 'http' || (process.env.NEXT_PUBLIC_API_MODE !== 'mock' && process.env.NODE_ENV === 'production')
    ? null
    : import('./mock/dev-tools');
}

/** Tests / dev tools can inject a client. */
export function setApi(c: ApiClient | null): void {
  client = c;
}
