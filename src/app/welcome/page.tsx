'use client';
import { AuthScreen } from '@/components/AuthScreen';

/** FE-05: Welcome: the first screen for anyone not signed in (opens on Sign in). */
export default function Page() {
  return <AuthScreen mode="signin" />;
}
