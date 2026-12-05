/** Local calendar date 'YYYY-MM-DD' (shop's day, not UTC). */
export function localDate(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return localDate(new Date(y, m - 1, d + n));
}

export function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** Monday-start week containing `date` */
export function weekStart(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const dow = (new Date(y, m - 1, d).getDay() + 6) % 7;
  return addDays(date, -dow);
}

export function relativeTime(iso: string, now = Date.now()): string {
  const s = Math.round((now - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export function expiryLabel(expiry: string | undefined, today = localDate()): { text: string; tone: 'danger' | 'warn' | 'ok' } | null {
  if (!expiry) return null;
  const d = daysBetween(today, expiry);
  if (d < 0) return { text: `Expired ${-d} d ago`, tone: 'danger' };
  if (d === 0) return { text: 'Expires today', tone: 'danger' };
  if (d <= 3) return { text: `Expires in ${d} d`, tone: 'warn' };
  return { text: `Expires ${expiry.slice(8)}/${expiry.slice(5, 7)}`, tone: 'ok' };
}
