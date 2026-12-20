'use client';
import { Skeleton, cx } from './ui';

/**
 * Grey placeholder shaped like a typical page (title, a row of figures, a list), shown while the
 * app starts or a page is loading, instead of a blank screen.
 */
export function PageSkeleton({ className }: { className?: string }) {
  return (
    <div className={cx('space-y-6 lg:space-y-8', className)} aria-busy="true" aria-label="Loading" data-testid="page-skeleton">
      <div className="space-y-2">
        <Skeleton className="h-7 w-56 lg:h-9 lg:w-72" />
        <Skeleton className="h-4 w-72 max-w-full lg:w-96" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24 lg:h-28" />)}
      </div>
      <ListSkeleton rows={5} />
    </div>
  );
}

/** Placeholder rows for a list card (for example staff or invitations). */
export function ListSkeleton({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cx('space-y-3 rounded-xl2 border border-line bg-white p-4 shadow-card', className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
          <Skeleton className="h-6 w-16" />
        </div>
      ))}
    </div>
  );
}
