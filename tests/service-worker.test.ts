import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

/**
 * DEF-024 / DEF-025 regression: the service worker's routing rules (public/sw.js → routeFor).
 * Loads the real worker file in a sandbox with a representative precache list.
 */
const ORIGIN = 'https://shop.example';
const PRECACHE = [
  '/', '/index.txt', '/products/', '/products/index.txt', '/products/edit/', '/products/edit/index.txt',
  '/delivery/', '/delivery/index.txt', '/offline.html', '/manifest.webmanifest', '/icons/icon-192.png',
  '/_next/static/chunks/main.js',
];

type Route = 'static' | 'rsc' | 'page' | 'network';
interface Notif { title: string; options: { body: string; tag: string; renotify: boolean; data: { url: string } } }
interface SwTest { routeFor(req: unknown, origin: string): Route; pageForPayload(p: string): string; notificationFor(payload: unknown, identity: unknown): Notif }

function loadWorker(): SwTest {
  const self: Record<string, unknown> = { __PRECACHE: PRECACHE, addEventListener: () => undefined, location: { origin: ORIGIN } };
  runInNewContext(readFileSync(join(__dirname, '..', 'public', 'sw.js'), 'utf8'), { self, URL, Set, Response: {}, caches: {}, fetch: () => undefined, setTimeout });
  return self.__swTest as SwTest;
}

const sw = loadWorker();
const req = (path: string, opts: { method?: string; mode?: string; auth?: string; origin?: string } = {}) => ({
  url: (opts.origin ?? ORIGIN) + path,
  method: opts.method ?? 'GET',
  mode: opts.mode ?? 'cors',
  headers: { get: (h: string) => (h.toLowerCase() === 'authorization' ? opts.auth ?? null : null) },
});

describe('service worker routing (DEF-024: offline in-app navigation)', () => {
  it.each([
    '/products/index.txt?_rsc=1x2y3',
    '/products/edit/index.txt?id=abc&_rsc=9',
    '/delivery/index.txt',
    '/index.txt?_rsc=home',
  ])('serves the precached RSC payload for %s', (path) => {
    expect(sw.routeFor(req(path), ORIGIN)).toBe('rsc');
  });

  it('treats page loads as pages (network first, then precached page, then the offline page)', () => {
    expect(sw.routeFor(req('/products/', { mode: 'navigate' }), ORIGIN)).toBe('page');
    expect(sw.routeFor(req('/products/edit/?id=1', { mode: 'navigate' }), ORIGIN)).toBe('page');
    expect(sw.routeFor(req('/never-built/', { mode: 'navigate' }), ORIGIN)).toBe('page');
  });

  it('maps a payload URL that Next.js loads as a page back to its page', () => {
    expect(sw.pageForPayload('/products/edit/index.txt')).toBe('/products/edit/');
    expect(sw.pageForPayload('/index.txt')).toBe('/');
    expect(sw.pageForPayload('/sync/')).toBe('/sync/');
  });

  it('serves immutable build assets and precached shell files from the cache', () => {
    expect(sw.routeFor(req('/_next/static/chunks/abc-123.js'), ORIGIN)).toBe('static');
    expect(sw.routeFor(req('/manifest.webmanifest'), ORIGIN)).toBe('static');
    expect(sw.routeFor(req('/offline.html'), ORIGIN)).toBe('static');
  });
});

describe('service worker never caches business data (DEF-025)', () => {
  it.each([
    '/sync/pull?cursor=42',
    '/reports/summary?from=2026-12-01&to=2026-12-06',
    '/reports/export.csv?kind=stock&from=2026-12-01&to=2026-12-06',
    '/alerts',
    '/suppliers/cost-history?productId=p1',
    '/catalogue/templates',
    '/activity?limit=50',
    '/api/anything',
    '/not-a-route/index.txt', // payload-looking but not part of this build
  ])('same-origin %s goes straight to the network', (path) => {
    expect(sw.routeFor(req(path), ORIGIN)).toBe('network');
  });

  it('never handles authenticated requests, even for shell paths', () => {
    expect(sw.routeFor(req('/products/index.txt', { auth: 'Bearer secret' }), ORIGIN)).toBe('network');
    expect(sw.routeFor(req('/sync/pull', { auth: 'Bearer secret' }), ORIGIN)).toBe('network');
  });

  it('never handles writes or a separate API origin', () => {
    expect(sw.routeFor(req('/sync/events', { method: 'POST' }), ORIGIN)).toBe('network');
    expect(sw.routeFor(req('/auth/refresh', { method: 'POST' }), ORIGIN)).toBe('network');
    expect(sw.routeFor(req('/sync/pull', { origin: 'https://api.example' }), ORIGIN)).toBe('network');
  });
});

describe('push notifications shown by the service worker (FE-15)', () => {
  const me = { userId: 'u-1', businessId: 'b-1' };
  const payload = { alertId: 'low:p1:2026-12-06', kind: 'low_stock', userId: 'u-1', businessId: 'b-1', title: 'Garri is low', body: 'Garri (white): 3 kg left', url: '/alerts/' };

  it('shows details only for the person and shop signed in, tagged by alert id', () => {
    const n = sw.notificationFor(payload, me);
    expect(n).toMatchObject({ title: 'Garri is low', options: { body: 'Garri (white): 3 kg left', tag: 'alert:low:p1:2026-12-06', renotify: false, data: { url: '/alerts/' } } });
  });

  it('a repeated push for the same alert gets the same tag, so it replaces instead of duplicating', () => {
    expect(sw.notificationFor(payload, me).options.tag).toBe(sw.notificationFor({ ...payload, body: 'again' }, me).options.tag);
  });

  it.each([
    ['another person', { userId: 'u-2', businessId: 'b-1' }],
    ['another shop', { userId: 'u-1', businessId: 'b-2' }],
    ['nobody signed in', null],
  ])('for %s: a generic notice with no product details', (_label, identity) => {
    const n = sw.notificationFor(payload, identity);
    expect(n.title).toBe('Stock');
    expect(JSON.stringify(n)).not.toContain('Garri');
    expect(n.options.tag).toBe('afroinv-generic');
  });

  it('a malformed payload, or one pointing off-site, never opens anything but the app', () => {
    expect(sw.notificationFor('not json', me).options.data.url).toBe('/alerts/');
    expect(sw.notificationFor({ ...payload, url: 'https://evil.example/' }, me).options.data.url).toBe('/alerts/');
  });
});

