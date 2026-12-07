'use client';
import { AuthScreen } from '@/components/AuthScreen';

/** FE-05: Create a business (invite-only: needs a registration code). */
export default function Page() {
  return <AuthScreen mode="register" />;
}
