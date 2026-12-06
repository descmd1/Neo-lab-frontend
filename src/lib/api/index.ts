import type { ApiClient } from './client';
import { HttpApiClient } from './http-client';
import { getSession } from '../auth/session';

export type ApiMode = 'mock' | 'http';
/**
 * Build-time constant. `npm run build` (production) always sets NEXT_PUBLIC_API_MODE=http;
 * `npm run build:demo` and `npm run dev` use the in-browser mock backend.
 */
export const API_MODE: ApiMode = process.env.NEXT_PUBLIC_API_MODE === 'http' ? 'http' : 'mock';

let client: ApiClient | null = null;

/**
 * The one place that decides mock vs real backend (FE-03.1 / DEF-021).
 * The mock is loaded with a dynamic import inside a condition the bundler evaluates at BUILD time,
 * so a production (http) build contains no mock server and no demo data.
 * The comparison must stay written out like this (not via API_MODE) for that to work.
 */
export async function initApi(): Promise<ApiClient> {
  if (client) return client;
  if (process.env.NEXT_PUBLIC_API_MODE === 'http') {
    client = new HttpApiClient(process.env.NEXT_PUBLIC_API_URL ?? '');
  } else {
    const dev = await import('./mock/dev-tools');
    client = dev.createMockClient({ getSession, getRole: () => getSession()?.user.role ?? 'owner' });
  }
  return client;
}

/** The API client. Call initApi() once at start-up first (the app shell does). */
export function api(): ApiClient {
  if (!client) throw new Error('API not ready: initApi() must run first');
  return client;
}

/** Demo-only tools (role switch, network switch, reset). Always null in a production build. */
export function loadDevTools(): Promise<typeof import('./mock/dev-tools')> | null {
  return process.env.NEXT_PUBLIC_API_MODE === 'http' ? null : import('./mock/dev-tools');
}

/** Tests / dev tools can inject a client. */
export function setApi(c: ApiClient | null): void {
  client = c;
}
