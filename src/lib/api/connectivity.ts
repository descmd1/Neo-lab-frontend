/**
 * Connectivity (FE-03.1). The UI asks here whether the app should behave as offline.
 * By default that is just the browser's own online/offline state. In demo mode, the mock
 * dev tools register a source so the "Offline" switch on More works. This file has no mock code.
 */
export interface ConnectivitySource {
  isForcedOffline(): boolean;
  subscribe(fn: () => void): () => void;
}

let source: ConnectivitySource | null = null;
const listeners = new Set<() => void>();
let unsubscribe: (() => void) | null = null;

export function setConnectivitySource(s: ConnectivitySource | null): void {
  unsubscribe?.();
  source = s;
  unsubscribe = s ? s.subscribe(() => listeners.forEach((l) => l())) : null;
  listeners.forEach((l) => l());
}

export function isForcedOffline(): boolean {
  return source?.isForcedOffline() ?? false;
}

export function onConnectivityChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
