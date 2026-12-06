import { buildSeed } from '@/lib/api/mock/seed';
it('AUD-SEED-01 demo seed contains no events dated in the future', () => {
  const now = new Date().toISOString();
  const future = buildSeed().events.filter((e) => e.occurredAt > now);
  console.log('AUD-SEED-01 now', now, 'future events', future.length, JSON.stringify([...new Set(future.map((e) => e.type))]), 'latest', future.map((e) => e.occurredAt).sort().at(-1));
  expect(future.length).toBe(0);
});
