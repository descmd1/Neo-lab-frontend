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
  const ctx = { getSession, getRole: () => getSession()?.user.role ?? 'owner' };
  client = API_MODE === 'http'
    ? new HttpApiClient(process.env.NEXT_PUBLIC_API_URL ?? '', ctx, setSession)
    : new MockApiClient(ctx);
  return client;
}

/** Tests / dev tools can inject a client. */
export function setApi(c: ApiClient | null): void {
  client = c;
}
