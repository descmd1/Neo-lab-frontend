'use client';
import { lazy, Suspense } from 'react';

/**
 * Home. Its content (phone database, stock and alerts) is loaded with the screen, not with the route, because "/" is
 * where a first, signed-out visit usually starts and is then sent to the welcome screen (Batch 6, FE-20.1).
 */
const HomeScreen = lazy(() => import('@/components/screens/HomeScreen'));

export default function HomePage() {
  return <Suspense fallback={null}><HomeScreen /></Suspense>;
}
