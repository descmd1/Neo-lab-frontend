/**
 * SERVICE-WORKER CONTROL RECOVERY (DEF-027).
 *
 * A page whose load started before the app's service worker activated, but whose document was created after
 * the worker's `clients.claim()`, is missed by that claim. It would stay UNCONTROLLED for its whole life: its
 * requests (including in-app navigation data) never reach the offline cache, so the tab can't work offline
 * until it is reloaded.
 *
 * ensureControlled() closes that gap without a reload:
 *  1. Already controlled, or no service-worker support: nothing to do.
 *  2. Otherwise wait (bounded) until the registration's worker is ACTIVATED. Registration and activation
 *     races are handled by waiting for `navigator.serviceWorker.ready` and then for the worker's
 *     'activated' state, both with time limits.
 *  3. Ask that worker to claim this page (`{ type: 'claim' }`, handled in public/sw.js) and wait (bounded)
 *     for 'controllerchange'.
 *     If `ready` times out (a very slow first install), that is safe: this page exists before the worker
 *     activates, so the worker's own `clients.claim()` in 'activate' covers it. The race only affects pages
 *     created AFTER that claim.
 *  4. At most MAX_ATTEMPTS requests per page, ONE recovery in flight at a time (single flight), and NEVER a
 *     reload, so there can be no loops. The outcome is kept in `controlStatus()` for diagnostics and tests.
 */

export type ControlOutcome = 'unsupported' | 'already-controlled' | 'claimed' | 'no-active-worker' | 'gave-up';
export interface ControlStatus { outcome: ControlOutcome | 'pending'; attempts: number }

export const MAX_ATTEMPTS = 3;
export const READY_TIMEOUT_MS = 30_000;
export const ACTIVATE_TIMEOUT_MS = 10_000;
export const CLAIM_TIMEOUT_MS = 3_000;

/** The parts of the browser API this module uses (swappable in unit tests). */
export interface SwContainerLike {
  readonly controller: unknown;
  readonly ready: Promise<{ active: WorkerLike | null }>;
  addEventListener(type: 'controllerchange', fn: () => void): void;
  removeEventListener(type: 'controllerchange', fn: () => void): void;
}
export interface WorkerLike {
  readonly state: string;
  postMessage(msg: unknown): void;
  addEventListener(type: 'statechange', fn: () => void): void;
  removeEventListener(type: 'statechange', fn: () => void): void;
}

let status: ControlStatus = { outcome: 'pending', attempts: 0 };
let inFlight: Promise<ControlOutcome> | null = null;
let done: ControlOutcome | null = null;

export function controlStatus(): ControlStatus {
  return { ...status };
}

function browserContainer(): SwContainerLike | null {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker as unknown as SwContainerLike;
}

/** Resolves true when `fn` fires before `ms`, false on time-out. Always removes its listener. */
function waitFor(subscribe: (cb: () => void) => () => void, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    let off: () => void = () => undefined;
    const timer = setTimeout(() => { off(); resolve(false); }, ms);
    off = subscribe(() => { clearTimeout(timer); off(); resolve(true); });
  });
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))]);
}

async function recover(sw: SwContainerLike): Promise<ControlOutcome> {
  if (sw.controller) return 'already-controlled';
  const reg = await withTimeout(sw.ready, READY_TIMEOUT_MS);
  const worker = reg?.active ?? null;
  if (!worker) return 'no-active-worker';
  if (worker.state !== 'activated') {
    // Activation race: the worker is still 'activating'. Wait for it (bounded); its own claim may cover us.
    await waitFor((cb) => {
      const fn = () => { if (worker.state === 'activated') cb(); };
      worker.addEventListener('statechange', fn);
      return () => worker.removeEventListener('statechange', fn);
    }, ACTIVATE_TIMEOUT_MS);
    if (sw.controller) return 'already-controlled';
    if (worker.state !== 'activated') return 'no-active-worker';
  }
  if (sw.controller) return 'already-controlled'; // covered while we waited, no request needed
  while (!sw.controller && status.attempts < MAX_ATTEMPTS) {
    status = { ...status, attempts: status.attempts + 1 };
    const changed = waitFor((cb) => {
      sw.addEventListener('controllerchange', cb);
      return () => sw.removeEventListener('controllerchange', cb);
    }, CLAIM_TIMEOUT_MS);
    worker.postMessage({ type: 'claim' });
    if ((await changed) || sw.controller) return 'claimed';
  }
  return sw.controller ? 'claimed' : 'gave-up';
}

/**
 * Make sure this page is controlled by the app's service worker (DEF-027). Safe to call any number of times:
 * one recovery at most per page, never a reload.
 */
export function ensureControlled(container: SwContainerLike | null = browserContainer()): Promise<ControlOutcome> {
  if (done) return Promise.resolve(done);
  if (inFlight) return inFlight;
  if (!container) { done = 'unsupported'; status = { ...status, outcome: done }; return Promise.resolve(done); }
  inFlight = recover(container)
    .catch((): ControlOutcome => 'gave-up')
    .then((outcome) => {
      done = outcome;
      status = { ...status, outcome };
      inFlight = null;
      return outcome;
    });
  return inFlight;
}

/** Tests only. */
export function __resetControlForTests(): void {
  status = { outcome: 'pending', attempts: 0 };
  inFlight = null;
  done = null;
}
