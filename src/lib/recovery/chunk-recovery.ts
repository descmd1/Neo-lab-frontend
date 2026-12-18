/**
 * Recovery from app scripts that fail to load at start-up (Batch 6 stability, 15–18 Dec 2026).
 *
 * Observed (Edge 159 and Playwright's bundled Chromium 159; see docs/remediation-evidence/batch-6/browser-stability.md):
 * the service worker answers a page's script requests with 200 from its cache, but the browser sometimes cancels some of
 * them before the page receives them. The scripts never run, and the page stays blank. Why the browser cancels them is
 * not known; this does not fix that. It notices the failure while the app is starting, reloads the page once, and, if
 * that does not help, shows a message with a "Try again" button instead of a blank page.
 *
 * It runs as an inline <script> at the top of every page (src/app/layout.tsx), before any of the app's own scripts,
 * because the failure can stop the framework itself from starting: nothing in the app's bundles is guaranteed to run.
 *
 * Rules:
 *  - Only script files of this app (`<origin>/_next/static/…`) that fail to load, and webpack's `ChunkLoadError`.
 *    Ordinary JavaScript errors, API errors and other resources are ignored.
 *  - Only while the app is starting: until the current screen has rendered and the chunks it was loading have arrived
 *    (`markAppReady`). Later failures are left to the framework, so a page in use is never reloaded.
 *  - At most one automatic reload: a guard in sessionStorage survives the reload. A failure while a recent guard exists
 *    shows the message instead; so does any failure when sessionStorage can't be written (no loop is possible).
 *  - The guard is cleared once start-up completes.
 *  - Nothing is cleared: no IndexedDB, local storage, sign-in or service-worker cache; the worker stays registered.
 */

/** sessionStorage key of the recovery guard: `{ at: <ms>, src: <failed script> }`. */
export const CHUNK_RECOVERY_KEY = 'afroinv.chunkRecovery';
/** A guard older than this no longer blocks an automatic reload (a later, unrelated start-up). */
export const CHUNK_RECOVERY_GUARD_MS = 5 * 60_000;

/**
 * The inline script (plain JavaScript, no dependencies; no `//` comments, so it can be compacted onto one line: it is
 * shipped in every page and in each route's payload). Tests run exactly the shipped text against a fake window.
 * `window.__afroinvChunkRecovery.ready()` ends the start-up phase; an `error` event carrying a ChunkLoadError is, for
 * example, how React reports a lazy import that failed.
 */
export const CHUNK_RECOVERY_SCRIPT = `(function () {
  var w = window, KEY = ${JSON.stringify(CHUNK_RECOVERY_KEY)}, MAX_AGE = ${CHUNK_RECOVERY_GUARD_MS};
  var state = 'starting', handled = false;
  function readGuard() {
    try { var g = JSON.parse(w.sessionStorage.getItem(KEY) || 'null'); return g && typeof g.at === 'number' && Date.now() - g.at < MAX_AGE ? g : null; }
    catch (e) { return null; }
  }
  function writeGuard(g) {
    try { if (g) { w.sessionStorage.setItem(KEY, JSON.stringify(g)); return w.sessionStorage.getItem(KEY) !== null; } w.sessionStorage.removeItem(KEY); return true; }
    catch (e) { return false; }
  }
  function isAppScript(t) {
    return !!t && t.tagName === 'SCRIPT' && typeof t.src === 'string' && t.src.indexOf(w.location.origin + '/_next/static/') === 0;
  }
  function isChunkError(r) {
    return !!r && (r.name === 'ChunkLoadError' || /^Loading chunk \\S+ failed/.test(String(r.message)));
  }
  function show() {
    var d = w.document;
    if (d.getElementById('load-failed')) return;
    var box = d.createElement('div');
    box.id = 'load-failed';
    box.setAttribute('role', 'alert');
    box.setAttribute('data-testid', 'load-failed');
    box.setAttribute('style', 'position:fixed;inset:0;z-index:2147483647;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;background:#fbf8f3;color:#1f1b16;font:16px/1.5 system-ui,sans-serif;text-align:center');
    var h = d.createElement('h1');
    h.setAttribute('style', 'margin:0;font-size:20px;font-weight:700');
    h.textContent = 'The app did not finish loading';
    var p = d.createElement('p');
    p.setAttribute('style', 'margin:0;max-width:320px');
    p.textContent = 'This can happen when the connection drops for a moment. Nothing saved on this phone has been lost.';
    var b = d.createElement('button');
    b.type = 'button';
    b.setAttribute('data-testid', 'load-failed-retry');
    b.setAttribute('style', 'min-height:48px;padding:0 24px;border:0;border-radius:12px;background:#114d2e;color:#fff;font:600 16px system-ui,sans-serif');
    b.textContent = 'Try again';
    b.addEventListener('click', function () { w.location.reload(); });
    box.appendChild(h); box.appendChild(p); box.appendChild(b);
    (d.body || d.documentElement).appendChild(box);
  }
  function fail(src) {
    if (state !== 'starting' || handled) return;
    handled = true;
    if (!readGuard() && writeGuard({ at: Date.now(), src: String(src).slice(-160) })) { w.location.reload(); return; }
    if (w.document.readyState === 'loading') w.document.addEventListener('DOMContentLoaded', show); else show();
  }
  w.addEventListener('error', function (e) {
    if (isAppScript(e.target)) fail(e.target.src);
    else if (isChunkError(e.error)) fail(e.error.request || e.error.message);
  }, true);
  w.addEventListener('unhandledrejection', function (e) { if (isChunkError(e.reason)) fail(e.reason.request || e.reason.message); });
  w.__afroinvChunkRecovery = {
    state: function () { return handled ? 'failed' : state; },
    ready: function () {
      if (state !== 'starting' || handled) return;
      var d = w.document;
      function pending() { return d.querySelectorAll('script[data-webpack]').length; }
      function done() { if (state === 'starting' && !handled) { state = 'ready'; writeGuard(null); } }
      if (!pending()) { done(); return; }
      var mo = new w.MutationObserver(function () { if (!pending()) { mo.disconnect(); done(); } });
      mo.observe(d.head, { childList: true });
    }
  };
})();`.replace(/\n\s*/g, '');
