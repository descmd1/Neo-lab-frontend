import { PageSkeleton } from '@/components/PageSkeleton';

/** Shown instantly while moving to another page, until it is ready (Next.js loading UI). */
export default function Loading() {
  return <PageSkeleton />;
}
