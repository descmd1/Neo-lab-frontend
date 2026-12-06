import type { ApiClient } from './client';
import { HttpApiClient } from './http-client';
import { MockApiClient } from './mock/server';
import { getSession, setSession } from '../auth/session';

export type ApiMode = 'mock' | 'http';
export const API_MODE: ApiMode = process.env.NEXT_PUBLIC_API_MODE === 'http' ? 'http' : 'mock';

let client: ApiClient | null = null;

/** The one place that decides mock vs real backend. Set NEXT_PUBLIC_API_MODE=http to switch. */
export function api(): ApiClient {
  if (client) return client;
  if (API_MODE === 'http' && !process.env.NEXT_PUBLIC_API_URL) console.warn('NEXT_PUBLIC_API_URL is not set');
  const ctx = { getSession, getRole: () => getSession()?.user.role ?? 'owner' };
  client = API_MODE === 'http'
    ? new HttpApiClient(process.env.NEXT_PUBLIC_API_URL ?? '', ctx, setSession)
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
