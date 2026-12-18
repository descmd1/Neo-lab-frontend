import { describe, expect, it } from 'vitest';
import { CHUNK_RECOVERY_GUARD_MS, CHUNK_RECOVERY_KEY, CHUNK_RECOVERY_SCRIPT } from '@/lib/recovery/chunk-recovery';

/**
 * Batch 6 stability: start-up recovery from app scripts the browser fails to deliver (src/lib/recovery/chunk-recovery.ts).
 * These run the exact inline script the pages ship, against a small fake window. `reload()` starts a fresh page with the
 * same sessionStorage, as a browser reload does.
 */

const ORIGIN = 'http://localhost:4173';

class FakeEl {
  id = ''; type = ''; textContent = ''; children: FakeEl[] = []; attrs: Record<string, string> = {};
  private listeners: Record<string, (() => void)[]> = {};
  constructor(public tagName: string, public src = '') {}
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  getAttribute(k: string) { return this.attrs[k] ?? null; }
  appendChild(c: FakeEl) { this.children.push(c); return c; }
  addEventListener(t: string, f: () => void) { (this.listeners[t] ??= []).push(f); }
  click() { (this.listeners.click ?? []).forEach((f) => f()); }
  find(testid: string): FakeEl | undefined {
    if (this.attrs['data-testid'] === testid) return this;
    for (const c of this.children) { const f = c.find(testid); if (f) return f; }
    return undefined;
  }
  text(): string { return [this.textContent, ...this.children.map((c) => c.text())].join(' ').trim(); }
}

type Listener = { f: (e: unknown) => void; capture: boolean };

/** One page load in a "tab": shared sessionStorage, its own document and listeners. */
function page(tab: { store: Map<string, string>; loads: number; storageBroken?: boolean }) {
  tab.loads++;
  const listeners: Record<string, Listener[]> = {};
  let observer: (() => void) | null = null;
  const webpackScripts: FakeEl[] = [];
  const body = new FakeEl('BODY');
  const document = {
    readyState: 'complete',
    body, documentElement: body, head: new FakeEl('HEAD'),
    createElement: (t: string) => new FakeEl(t.toUpperCase()),
    getElementById: (id: string) => body.children.find((c) => c.id === id) ?? null,
    querySelectorAll: (sel: string) => (sel === 'script[data-webpack]' ? webpackScripts : []),
    addEventListener: () => undefined,
  };
  const reloads: number[] = [];
  const sessionStorage = {
    getItem: (k: string) => (tab.storageBroken ? null : tab.store.get(k) ?? null),
    setItem: (k: string, v: string) => { if (tab.storageBroken) throw new Error('QuotaExceededError'); tab.store.set(k, v); },
    removeItem: (k: string) => { tab.store.delete(k); },
  };
  class MutationObserver { constructor(cb: () => void) { observer = cb; } observe() {} disconnect() { observer = null; } }
  const w = {
    document, sessionStorage, MutationObserver,
    location: { origin: ORIGIN, reload: () => reloads.push(Date.now()) },
    addEventListener: (t: string, f: (e: unknown) => void, capture?: boolean) => (listeners[t] ??= []).push({ f, capture: !!capture }),
  } as Record<string, unknown>;
  new Function('window', CHUNK_RECOVERY_SCRIPT)(w);
  const api = w.__afroinvChunkRecovery as { ready(): void; state(): string };
  const fire = (type: string, e: unknown) => (listeners[type] ?? []).forEach((l) => l.f(e));
  return {
    reloads, api, body,
    listeners,
    /** A script element of this app fails to load (a resource `error` event, seen in the capture phase). */
    scriptFails: (path: string) => fire('error', { target: new FakeEl('SCRIPT', `${ORIGIN}${path}`) }),
    /** webpack starts / finishes loading a chunk with a `<script data-webpack>` element. */
    webpackLoading: (path: string) => { const s = new FakeEl('SCRIPT', `${ORIGIN}${path}`); webpackScripts.push(s); return s; },
    webpackDone: (s: FakeEl) => { webpackScripts.splice(webpackScripts.indexOf(s), 1); observer?.(); },
    fire,
    failedView: () => body.find('load-failed'),
  };
}

const newTab = () => ({ store: new Map<string, string>(), loads: 0 });
const MAIN_APP = '/_next/static/chunks/main-app-5106a1f19b476d91.js';
const LAZY = '/_next/static/chunks/638-74eb8ede3ef8be05.js';

describe('start-up recovery from app scripts that fail to load', () => {
  it('listens in the capture phase (script load errors do not bubble)', () => {
    const p = page(newTab());
    expect(p.listeners.error.every((l) => l.capture)).toBe(true);
  });

  it('a genuine chunk failure while starting: one reload, and the guard survives it', () => {
    const tab = newTab();
    const first = page(tab);
    first.scriptFails(MAIN_APP);
    expect(first.reloads).toHaveLength(1);
    expect(first.failedView()).toBeUndefined();
    const guard = JSON.parse(tab.store.get(CHUNK_RECOVERY_KEY)!);
    expect(guard.src).toContain('main-app');
    expect(Date.now() - guard.at).toBeLessThan(5_000);

    const second = page(tab); // the reloaded page: the guard is still there
    expect(tab.store.has(CHUNK_RECOVERY_KEY)).toBe(true);
    expect(second.api.state()).toBe('starting');
  });

  it('a second failure after the reload: no further reload; the message with "Try again" is shown instead', () => {
    const tab = newTab();
    page(tab).scriptFails(MAIN_APP);
    const second = page(tab);
    second.scriptFails(MAIN_APP);
    expect(second.reloads).toHaveLength(0);
    const view = second.failedView()!;
    expect(view.attrs.role).toBe('alert');
    expect(view.text()).toContain('The app did not finish loading');
    expect(view.text()).toContain('Nothing saved on this phone has been lost');
    const retry = view.find('load-failed-retry')!;
    expect(retry.textContent).toBe('Try again');
    retry.click(); // manual retry reloads the page
    expect(second.reloads).toHaveLength(1);
    // Repeated failures in the same page don't stack messages or reloads.
    second.scriptFails(LAZY);
    expect(second.body.children.filter((c) => c.id === 'load-failed')).toHaveLength(1);
  });

  it('successful start-up clears the guard, but only once the chunks still loading have arrived', () => {
    const tab = newTab();
    page(tab).scriptFails(MAIN_APP);
    const second = page(tab);
    const homeScreen = second.webpackLoading('/_next/static/chunks/646.f342b7cffc01feb0.js');
    second.api.ready();
    expect(second.api.state()).toBe('starting'); // a chunk for this screen is still on its way
    expect(tab.store.has(CHUNK_RECOVERY_KEY)).toBe(true);
    second.webpackDone(homeScreen);
    expect(second.api.state()).toBe('ready');
    expect(tab.store.has(CHUNK_RECOVERY_KEY)).toBe(false);
  });

  it('a later failure of a chunk the screen was waiting for still recovers (start-up not finished)', () => {
    const tab = newTab();
    const p = page(tab);
    p.webpackLoading(LAZY);
    p.api.ready();
    p.scriptFails(LAZY);
    expect(p.reloads).toHaveLength(1);
    expect(p.api.state()).toBe('failed');
  });

  it('after start-up, failures are left to the framework: no reload, no message (a page in use is never reloaded)', () => {
    const p = page(newTab());
    p.api.ready();
    expect(p.api.state()).toBe('ready');
    p.scriptFails(LAZY);
    p.fire('unhandledrejection', { reason: { name: 'ChunkLoadError', message: 'Loading chunk 638 failed.' } });
    expect(p.reloads).toHaveLength(0);
    expect(p.failedView()).toBeUndefined();
  });

  it('webpack ChunkLoadError (unhandled, or reported by React through an error event) recovers too', () => {
    const a = page(newTab());
    a.fire('unhandledrejection', { reason: { name: 'ChunkLoadError', message: 'Loading chunk 638 failed.\n(timeout: x)', request: `${ORIGIN}${LAZY}` } });
    expect(a.reloads).toHaveLength(1);
    const b = page(newTab());
    b.fire('error', { target: {}, error: { name: 'ChunkLoadError', message: 'Loading chunk 322 failed.' } });
    expect(b.reloads).toHaveLength(1);
  });

  it('unrelated errors never trigger recovery', () => {
    const tab = newTab();
    const p = page(tab);
    p.fire('error', { target: {}, error: new TypeError("Cannot read properties of undefined (reading 'id')") }); // a JS exception
    p.fire('error', { target: { tagName: 'IMG', src: `${ORIGIN}/icons/missing.png` } }); // another resource
    p.fire('error', { target: { tagName: 'SCRIPT', src: 'https://cdn.example.com/widget.js' } }); // a script not from this app
    p.fire('error', { target: { tagName: 'SCRIPT', src: `${ORIGIN}/sw.js` } }); // this origin, but not an app chunk
    p.fire('error', { target: { tagName: 'LINK', src: '', href: `${ORIGIN}${LAZY}` } }); // a failed preload link
    p.fire('unhandledrejection', { reason: { name: 'ApiError', message: 'Request failed with status 500' } }); // API error
    p.fire('unhandledrejection', { reason: { name: 'NetworkError', message: 'Offline' } });
    p.fire('unhandledrejection', { reason: new Error('Price must be above 0') }); // validation
    p.fire('unhandledrejection', { reason: undefined });
    expect(p.reloads).toHaveLength(0);
    expect(p.failedView()).toBeUndefined();
    expect(tab.store.has(CHUNK_RECOVERY_KEY)).toBe(false);
    expect(p.api.state()).toBe('starting');
  });

  it('an old guard (a later, separate start-up) does not block one automatic reload', () => {
    const tab = newTab();
    tab.store.set(CHUNK_RECOVERY_KEY, JSON.stringify({ at: Date.now() - CHUNK_RECOVERY_GUARD_MS - 1000, src: 'x' }));
    const p = page(tab);
    p.scriptFails(MAIN_APP);
    expect(p.reloads).toHaveLength(1);
  });

  it('when sessionStorage cannot be written, it never reloads automatically (no loop); it shows the message', () => {
    const tab = { ...newTab(), storageBroken: true };
    const p = page(tab);
    p.scriptFails(MAIN_APP);
    expect(p.reloads).toHaveLength(0);
    expect(p.failedView()).toBeDefined();
  });

  it('touches nothing but its own guard key', () => {
    const tab = newTab();
    tab.store.set('afroinv.profile', 'kept');
    const p = page(tab);
    p.scriptFails(MAIN_APP);
    const q = page(tab);
    q.api.ready();
    expect([...tab.store.keys()]).toEqual(['afroinv.profile']);
  });
});
