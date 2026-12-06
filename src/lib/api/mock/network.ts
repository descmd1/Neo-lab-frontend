/** Dev-panel network simulator for the mock backend. Per tab (sessionStorage), so each "device" tab can go offline alone. */
export interface NetworkSim {
  offline: boolean;
  latencyMs: number;
  /** 0..1 chance each request fails with a NetworkError */
  failRate: number;
  /** Demo: the mock server's clock = phone clock + this (ms). Negative = phone is ahead. */
  serverClockOffsetMs?: number;
  /** Demo/test only: the mock server refuses product and catalogue changes (to show the "failed" state). */
  refuseWrites?: boolean;
}

const KEY = 'afroinv.networkSim';
const DEFAULT: NetworkSim = { offline: false, latencyMs: 250, failRate: 0 };
let memory: NetworkSim | null = null;
const listeners = new Set<() => void>();

/** Returns a stable object (safe for useSyncExternalStore). */
export function getNetworkSim(): NetworkSim {
  if (memory) return memory;
  memory = { ...DEFAULT };
  try {
    const raw = globalThis.sessionStorage?.getItem(KEY);
    if (raw) memory = { ...DEFAULT, ...JSON.parse(raw) };
  } catch { /* storage blocked */ }
  return memory!;
}

export function setNetworkSim(patch: Partial<NetworkSim>): void {
  memory = { ...getNetworkSim(), ...patch };
  try { globalThis.sessionStorage?.setItem(KEY, JSON.stringify(memory)); } catch { /* ignore */ }
  listeners.forEach((l) => l());
}

export function onNetworkSimChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
