import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetControlForTests, ACTIVATE_TIMEOUT_MS, CLAIM_TIMEOUT_MS, controlStatus, ensureControlled, MAX_ATTEMPTS, READY_TIMEOUT_MS,
  type SwContainerLike, type WorkerLike,
} from '@/lib/sw/control';

/**
 * DEF-027 regression tests: a page missed by the worker's clients.claim() asks for control, once, bounded,
 * and never reloads. A fake service-worker container plays the browser.
 */
class FakeWorker implements WorkerLike {
  messages: unknown[] = [];
  private listeners = new Set<() => void>();
  constructor(public state: string, private onClaim: (() => void) | null) {}
  postMessage(msg: unknown) { this.messages.push(msg); if ((msg as { type?: string }).type === 'claim') this.onClaim?.(); }
  addEventListener(_t: 'statechange', fn: () => void) { this.listeners.add(fn); }
  removeEventListener(_t: 'statechange', fn: () => void) { this.listeners.delete(fn); }
  setState(s: string) { this.state = s; this.listeners.forEach((l) => l()); }
}

class FakeContainer implements SwContainerLike {
  controller: unknown = null;
  ready: Promise<{ active: WorkerLike | null }>;
  private listeners = new Set<() => void>();
  constructor(worker: FakeWorker | null, opts: { neverReady?: boolean } = {}) {
    this.ready = opts.neverReady ? new Promise(() => undefined) : Promise.resolve({ active: worker });
  }
  addEventListener(_t: 'controllerchange', fn: () => void) { this.listeners.add(fn); }
  removeEventListener(_t: 'controllerchange', fn: () => void) { this.listeners.delete(fn); }
  listenerCount() { return this.listeners.size; }
  /** What the browser does when a worker claims this page. */
  becomeControlled() { this.controller = {}; this.listeners.forEach((l) => l()); }
}

/** A worker that answers a claim like the real one (public/sw.js): the page becomes controlled. */
function setup(state = 'activated', answers = true) {
  const ref: { c?: FakeContainer } = {};
  const w = new FakeWorker(state, answers ? () => queueMicrotask(() => ref.c!.becomeControlled()) : null);
  const c = new FakeContainer(w);
  ref.c = c;
  return { c, w };
}

beforeEach(() => __resetControlForTests());
/** Let the recovery reach its next wait (a few promise turns). */
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
afterEach(() => vi.useRealTimers());

describe('service-worker control recovery (DEF-027)', () => {
  it('AUD-CTRL-01 no service-worker support: nothing to do', async () => {
    expect(await ensureControlled(null)).toBe('unsupported');
    expect(controlStatus()).toEqual({ outcome: 'unsupported', attempts: 0 });
  });

  it('AUD-CTRL-02 an already-controlled page (later visits, other tabs) sends no claim request', async () => {
    const { c, w } = setup();
    c.controller = {};
    expect(await ensureControlled(c)).toBe('already-controlled');
    expect(w.messages).toEqual([]);
  });

  it('AUD-CTRL-03 an uncontrolled page with an activated worker asks once and becomes controlled, without a reload', async () => {
    const { c, w } = setup();
    expect(await ensureControlled(c)).toBe('claimed');
    expect(c.controller).not.toBeNull();
    expect(w.messages).toEqual([{ type: 'claim' }]);
    expect(controlStatus()).toEqual({ outcome: 'claimed', attempts: 1 });
    expect(c.listenerCount()).toBe(0); // no listener left behind
  });

  it('AUD-CTRL-04 repeated and simultaneous calls run ONE recovery (no duplicate claim requests)', async () => {
    const { c, w } = setup();
    const results = await Promise.all([ensureControlled(c), ensureControlled(c), ensureControlled(c)]);
    expect(results).toEqual(['claimed', 'claimed', 'claimed']);
    expect(await ensureControlled(c)).toBe('claimed'); // later calls reuse the outcome
    expect(w.messages).toHaveLength(1);
  });

  it('AUD-CTRL-05 activation race: a worker still "activating" is waited for; if its own claim covers the page, no request is sent', async () => {
    const { c, w } = setup('activating');
    const p = ensureControlled(c);
    await flush(); // now waiting for 'activated'
    c.becomeControlled(); // the worker's clients.claim() in 'activate' reached this page
    w.setState('activated');
    expect(await p).toBe('already-controlled');
    expect(w.messages).toEqual([]);
  });

  it('AUD-CTRL-05b activation race: if the page is still uncontrolled once activated, it asks', async () => {
    const { c, w } = setup('activating');
    const p = ensureControlled(c);
    await flush(); // now waiting for 'activated'
    w.setState('activated');
    expect(await p).toBe('claimed');
    expect(w.messages).toEqual([{ type: 'claim' }]);
  });

  it(`AUD-CTRL-06 a claim that is never answered is retried at most ${MAX_ATTEMPTS} times, then given up (no loop, no reload)`, async () => {
    vi.useFakeTimers();
    const { c, w } = setup('activated', false);
    const p = ensureControlled(c);
    await vi.advanceTimersByTimeAsync(CLAIM_TIMEOUT_MS * (MAX_ATTEMPTS + 2));
    expect(await p).toBe('gave-up');
    expect(w.messages).toHaveLength(MAX_ATTEMPTS);
    expect(await ensureControlled(c)).toBe('gave-up'); // not started again on this page
    expect(w.messages).toHaveLength(MAX_ATTEMPTS);
    expect(c.listenerCount()).toBe(0);
  });

  it('AUD-CTRL-07 registration race: no worker yet (ready never settles) gives up after a bounded wait and sends nothing', async () => {
    vi.useFakeTimers();
    const c = new FakeContainer(null, { neverReady: true });
    const p = ensureControlled(c);
    await vi.advanceTimersByTimeAsync(READY_TIMEOUT_MS + 1);
    expect(await p).toBe('no-active-worker');
  });

  it('AUD-CTRL-07b a worker stuck in "activating" is waited for only up to a limit', async () => {
    vi.useFakeTimers();
    const { c, w } = setup('activating');
    const p = ensureControlled(c);
    await vi.advanceTimersByTimeAsync(ACTIVATE_TIMEOUT_MS + 1);
    expect(await p).toBe('no-active-worker');
    expect(w.messages).toEqual([]);
  });
});

describe('the worker answers a claim request (public/sw.js)', () => {
  const self: Record<string, unknown> = { __PRECACHE: ['/'], addEventListener: () => undefined, location: { origin: 'https://shop.example' } };
  const claim = vi.fn(async () => undefined);
  self.clients = { claim };
  runInNewContext(readFileSync(join(__dirname, '..', 'public', 'sw.js'), 'utf8'), { self, URL, Set, Response: {}, caches: {}, fetch: () => undefined, setTimeout });
  const onClaimMessage = (self.__swTest as { onClaimMessage: (e: unknown) => void }).onClaimMessage;

  it('AUD-CTRL-08 a "claim" message makes the worker claim its pages; other messages are ignored', async () => {
    const waited: Promise<unknown>[] = [];
    onClaimMessage({ data: { type: 'claim' }, waitUntil: (p: Promise<unknown>) => waited.push(p) });
    onClaimMessage({ data: { type: 'something-else' }, waitUntil: (p: Promise<unknown>) => waited.push(p) });
    onClaimMessage({ data: null, waitUntil: (p: Promise<unknown>) => waited.push(p) });
    await Promise.all(waited);
    expect(claim).toHaveBeenCalledTimes(1);
    expect(waited).toHaveLength(1);
  });
});
