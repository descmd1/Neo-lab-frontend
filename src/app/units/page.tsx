'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import type { ProductWithUnits } from '@/lib/api/contract';
import { Button, Card, EmptyState, PageHeader, Skeleton, useToast } from '@/components/ui';
import { IconChevron } from '@/components/icons';
import { UnitsEditor } from '@/components/UnitsEditor';
import { db } from '@/lib/db/local-db';
import { uuid } from '@/lib/domain/ids';
import { draftsFromUnits, resolveFactors, unitsFromDrafts, type UnitDraft } from '@/lib/domain/units';
import { useCan, useLive, useLocalView, useSession } from '@/lib/hooks';
import { replaceUnits } from '@/lib/sync/actions';

/** FE-08 Units screen: /units/?product=<id>. Without a product, pick one. */
export default function UnitsPage() {
  return <Suspense fallback={<Skeleton className="h-40" />}><Inner /></Suspense>;
}

function Inner() {
  const params = useSearchParams();
  const productId = params.get('product');
  const back = params.get('back') ?? '/units/';
  const canEdit = useCan('editProducts');

  if (!canEdit) {
    return (
      <div>
        <PageHeader title="Units" back={back} />
        <EmptyState title="Only the owner or a manager can change units" body="Ask them if a unit or price looks wrong." />
      </div>
    );
  }
  return productId ? <EditUnits productId={productId} back={back} /> : <PickProduct />;
}

function PickProduct() {
  const view = useLocalView();
  return (
    <div className="lg:max-w-3xl">
      <PageHeader title="Units & prices" back="/more/" sub="Pick a product to set how you measure and sell it." />
      {!view ? <Skeleton className="h-40" /> : (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {view.products.map((p) => (
              <li key={p.id}>
                <Link href={`/units/?product=${p.id}`} className="flex min-h-tap items-center gap-3 px-4 py-3">
                  <span className="flex-1">
                    <span className="block font-medium">{p.name}</span>
                    <span className="block text-xs text-ink-faint">{p.units.map((u) => u.name).join(' · ')}</span>
                  </span>
                  <IconChevron width={18} height={18} className="text-ink-faint" />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function EditUnits({ productId, back }: { productId: string; back: string }) {
  const product = useLive(async () => (await db().products.get(productId)) ?? null, [productId]);
  if (product === undefined) return <Skeleton className="h-40" />;
  if (!product || product.deletedAt) {
    return (
      <div>
        <PageHeader title="Units" back={back} />
        <EmptyState title="Product not found" body="It may have been deleted on another phone." />
      </div>
    );
  }
  // key: reset the form if a sync brings in a different version while nothing is typed yet
  return <UnitsForm key={product.id} product={product} back={back} />;
}

function UnitsForm({ product, back }: { product: ProductWithUnits; back: string }) {
  const router = useRouter();
  const toast = useToast();
  const currency = useSession()?.business.currency ?? 'NGN';
  const [drafts, setDrafts] = useState<UnitDraft[]>(() => draftsFromUnits(product.units));
  const [errors, setErrors] = useState<Record<string, string>>();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Pick up changes synced from another phone, as long as the user hasn't started editing.
  useEffect(() => { if (!dirty) setDrafts(draftsFromUnits(product.units)); }, [product.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (next: UnitDraft[]) => {
    setDrafts(next);
    setDirty(true);
    if (errors) { const r = resolveFactors(next); setErrors(r.ok ? undefined : r.errors); }
  };

  const save = async () => {
    const r = resolveFactors(drafts);
    if (!r.ok) { setErrors(r.errors); return; }
    setBusy(true);
    try {
      await replaceUnits(product.id, unitsFromDrafts(drafts, r.factors, product.id, uuid));
      toast({ text: `Units saved for ${product.name}.` });
      router.push(back);
    } catch (e) {
      toast({ text: e instanceof Error ? e.message : 'Could not save', tone: 'danger' });
      setBusy(false);
    }
  };

  return (
    <div className="pb-24 lg:max-w-3xl">
      <PageHeader title={product.name} back={back} sub="How you measure and sell it" />
      <UnitsEditor drafts={drafts} onChange={change} errors={errors} currency={currency} baseLocked />
      <div className="fixed inset-x-0 bottom-[60px] z-20 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:bottom-0 lg:left-64 lg:px-8 xl:px-10">
        <div className="mx-auto max-w-2xl lg:mr-0 lg:max-w-md">
          <Button block size="lg" onClick={save} disabled={busy || !dirty} data-testid="save-units">Save units</Button>
        </div>
      </div>
    </div>
  );
}
