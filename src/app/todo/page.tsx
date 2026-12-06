'use client';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { EmptyState, PageHeader } from '@/components/ui';

/** Placeholder for screens not built yet. Remove each entry as the screen lands. See docs/FRONTEND_PLAN.md. */
const TASKS: Record<string, { title: string; how: string }> = {
  'FE-07': { title: 'Pick from common items', how: 'Catalogue templates via api().listCatalogueTemplates(); create with createProducts().' },
  'FE-11': { title: 'Record a delivery', how: 'Call recordStockIn() from src/lib/sync/actions.ts.' },
  'FE-12': { title: 'Spoiled / damaged', how: 'Call recordSpoilage() or recordAdjustment().' },
  'FE-14': { title: 'Expiring & low stock', how: 'Read useLocalView().batches / levels.' },
};

function Inner() {
  const id = useSearchParams().get('task') ?? '';
  const t = TASKS[id];
  return (
    <div>
      <PageHeader title={t?.title ?? 'Coming soon'} back="/" />
      <EmptyState title={`Not built yet (${id})`} body={t?.how ?? 'See docs/FRONTEND_PLAN.md'} />
    </div>
  );
}
export default function TodoPage() {
  return <Suspense><Inner /></Suspense>;
}
