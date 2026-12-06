import { kvSet } from '../db/local-db';

/**
 * PHONE CLOCK CHECK (FE-17.1, frontend part of DEF-012).
 *
 * Every event is stamped with the phone's own clock (it must work offline). If that clock is wrong,
 * sales and deliveries get wrong dates, and stock counts can be applied in the wrong order.
 * We can't fix the clock, but we can notice it: each pull returns `serverTime`, and we compare.
 * The server-side rule for future-dated events is a backend requirement (readiness report §3 item 7).
 */

/** Differences smaller than this are normal (network delay, small drift) and not shown. */
export const CLOCK_SKEW_LIMIT_MS = 5 * 60_000;

export interface ClockSkew {
  /** phone clock minus server clock, in ms. Positive = phone is ahead. */
  skewMs: number;
  /** when it was measured (phone time, epoch ms) */
  measuredAt: number;
}

export const CLOCK_SKEW_KEY = 'clockSkew';

/**
 * Estimate the phone-vs-server difference from one request, assuming the server stamped
 * `serverTime` halfway through the round trip.
 */
export function measureClockSkew(sentAt: number, receivedAt: number, serverTime: string): number | null {
  const server = Date.parse(serverTime);
  if (!Number.isFinite(server)) return null;
  return Math.round((sentAt + receivedAt) / 2 - server);
}

export async function recordClockSkew(skewMs: number | null, measuredAt: number): Promise<void> {
  if (skewMs == null) return;
  await kvSet<ClockSkew>(CLOCK_SKEW_KEY, { skewMs, measuredAt });
}

function duration(ms: number): string {
  const min = Math.round(Math.abs(ms) / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 48) return m ? `${h} h ${m} min` : `${h} h`;
  return `${Math.round(h / 24)} days`;
}

/** Plain-words warning, or null when the clock is close enough. */
export function clockSkewMessage(skewMs: number | null | undefined): { title: string; body: string } | null {
  if (skewMs == null || Math.abs(skewMs) < CLOCK_SKEW_LIMIT_MS) return null;
  const dir = skewMs > 0 ? 'ahead of' : 'behind';
  return {
    title: `This phone's clock is ${duration(skewMs)} ${dir} the correct time`,
    body: 'Sales, deliveries and counts will be saved with the wrong time, which can make stock and reports wrong. Fix the date and time in the phone settings (turn on "automatic date and time").',
  };
}
