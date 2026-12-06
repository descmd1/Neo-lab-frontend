'use client';
import Link from 'next/link';
import { useEffect, useState, type ComponentType } from 'react';
import { loadDevTools } from '@/lib/api';
import { Button } from '@/components/ui';

/** FE-05.2 Welcome: the first screen for anyone not signed in. */
export default function WelcomePage() {
  // Demo builds only: one-tap demo sign-in. loadDevTools() is always null in production.
  const [Demo, setDemo] = useState<ComponentType | null>(null);
  useEffect(() => {
    let alive = true;
    loadDevTools()?.then((m) => { if (alive) setDemo(() => m.DemoSignInButtons); });
    return () => { alive = false; };
  }, []);
  return (
    <div className="space-y-6">
      <div className="rounded-xl2 bg-brand-700 p-6 text-white">
        <h1 className="text-2xl font-bold">Stock</h1>
        <p className="mt-1 text-brand-100">Know what you have, what is expiring and what to reorder, in under 5 minutes a day.</p>
      </div>
      <div className="space-y-3">
        <Link href="/signup/" className="block"><Button block size="lg" data-testid="welcome-signup">Create your shop</Button></Link>
        <Link href="/login/" className="block"><Button block size="lg" variant="secondary" data-testid="welcome-login">Sign in</Button></Link>
        <Link href="/join/" className="block"><Button block variant="ghost" data-testid="welcome-join">I have an invite code</Button></Link>
      </div>
      {Demo && <Demo />}
    </div>
  );
}
