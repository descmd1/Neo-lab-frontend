'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useRef, useState } from 'react';
import type { ProductWithUnits } from '@/lib/api/contract';
import { Button, Card, Chip, ConfirmSheet, cx, EmptyState, Field, inputCls, PageHeader, Skeleton, useToast } from '@/components/ui';
import { IconStar, IconTrash } from '@/components/icons';
import { ProductThumb } from '@/components/ProductThumb';
import { UnitsEditor } from '@/components/UnitsEditor';
import { db } from '@/lib/db/local-db';
import { uuid } from '@/lib/domain/ids';
import { formatMoney } from '@/lib/domain/money';
import { buildProduct, emptyProductForm, formFromProduct, patchFromForm, validateProductForm, type ProductForm } from '@/lib/domain/products';
import { baseUnit, describeChain, formatInBestUnit, resolveFactors, unitsFromDrafts, type UnitDraft } from '@/lib/domain/units';
import { compressPhoto } from '@/lib/photo';
import { useCan, useLive, useLocalView, useSession } from '@/lib/hooks';
import { createProduct, deleteProduct, updateProduct } from '@/lib/sync/actions';

/** FE-06 Add product (/products/edit/) or edit one (/products/edit/?id=…). */
export default function EditProductPage() {
  return <Suspense fallback={<Skeleton className="h-40" />}><Inner /></Suspense>;
}

function Inner() {
  const id = useSearchParams().get('id');
  const canEdit = useCan('editProducts');
  const product = useLive(async () => (id ? (await db().products.get(id)) ?? null : null), [id]);

  if (!canEdit) {
    return (
      <div>
        <PageHeader title="Products" back="/products/" />
        <EmptyState title="Only the owner or an admin can change products" />
      </div>
    );
  }
  if (product === undefined) return <Skeleton className="h-40" />;
  if (id && (!product || product.deletedAt)) {
    return (
      <div>
        <PageHeader title="Product" back="/products/" />
        <EmptyState title="Product not found" body="It may have been deleted on another phone." action={<Link href="/products/"><Button variant="secondary">Back to products</Button></Link>} />
      </div>
    );
  }
  return <ProductEditor key={product?.id ?? 'new'} product={product ?? null} />;
}

const firstUnit = (): UnitDraft => {
  const key = uuid();
  return { key, name: '', isBase: true, amount: '1', relativeToKey: key, sellPrice: '', isDefaultSale: true, allowFraction: false };
};

function ProductEditor({ product }: { product: ProductWithUnits | null }) {
  const router = useRouter();
  const toast = useToast();
  const view = useLocalView();
  const canDelete = useCan('deleteRecords');
  const currency = useSession()?.business.currency ?? 'NGN';
  const isNew = !product;

  const [form, setForm] = useState<ProductForm>(() => (product ? formFromProduct(product) : emptyProductForm()));
  const [drafts, setDrafts] = useState<UnitDraft[]>(() => [firstUnit()]);
  const [errors, setErrors] = useState<Record<string, string>>();
  const [unitErrors, setUnitErrors] = useState<Record<string, string>>();
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const others = useMemo(() => view?.products ?? [], [view]);
  const categories = useMemo(() => [...new Set(others.map((p) => p.category))].sort(), [others]);
  const baseName = isNew ? drafts.find((d) => d.isBase)?.name.trim() : baseUnit(product.units)?.name;
  const onHand = product ? view?.levels.get(product.id)?.qtyOnHandBase ?? 0 : 0;

  const set = (patch: Partial<ProductForm>) => {
    const next = { ...form, ...patch };
    setForm(next);
    if (errors) setErrors(validateProductForm(next, others, product?.id));
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setPhotoBusy(true);
    try {
      set({ photoUrl: await compressPhoto(file) });
    } catch (e) {
      toast({ text: e instanceof Error ? e.message : 'Could not use that picture', tone: 'danger' });
    } finally {
      setPhotoBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const save = async () => {
    const formErrors = validateProductForm(form, others, product?.id);
    const r = isNew ? resolveFactors(drafts) : null;
    setErrors(formErrors);
    setUnitErrors(r && !r.ok ? r.errors : undefined);
    if (Object.keys(formErrors).length || (r && !r.ok)) {
      toast({ text: 'Some details need fixing.', tone: 'danger' });
      return;
    }
    setBusy(true);
    try {
      if (isNew) {
        const id = uuid();
        const units = unitsFromDrafts(drafts, (r as { ok: true; factors: Record<string, number> }).factors, id, uuid);
        await createProduct(buildProduct(form, id, units, new Date().toISOString()));
        toast({ text: `${form.name.trim()} added.` });
      } else {
        const patch = patchFromForm(form, product);
        if (Object.keys(patch).length) await updateProduct(product.id, patch);
        toast({ text: 'Saved.' });
      }
      router.push('/products/');
    } catch (e) {
      toast({ text: e instanceof Error ? e.message : 'Could not save', tone: 'danger' });
      setBusy(false);
    }
  };

  const [confirmDelete, setConfirmDelete] = useState(false);
  const remove = async () => {
    if (!product) return;
    setBusy(true);
    try {
      await deleteProduct(product.id);
      toast({ text: `${product.name} deleted.` });
      router.push('/products/');
    } catch (e) {
      toast({ text: e instanceof Error ? e.message : 'Could not delete', tone: 'danger' });
      setBusy(false);
    }
  };

  const unitsHref = product ? `/units/?product=${product.id}&back=${encodeURIComponent(`/products/edit/?id=${product.id}`)}` : '';

  return (
    <div className="space-y-4 pb-24 lg:max-w-3xl">
      <PageHeader title={isNew ? 'Add a product' : product.name} back="/products/" />

      <Card className="space-y-4">
        <div className="flex items-center gap-3">
          <ProductThumb p={{ name: form.name || '?', photoUrl: form.photoUrl }} size={72} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={photoBusy} onClick={() => fileRef.current?.click()}>
              {photoBusy ? 'Shrinking…' : form.photoUrl ? 'Change photo' : 'Add photo'}
            </Button>
            {form.photoUrl && <Button type="button" variant="ghost" size="sm" onClick={() => set({ photoUrl: undefined })}>Remove</Button>}
          </div>
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void pickPhoto(e.target.files?.[0])} aria-label="Product photo" />
        </div>

        <Field label="Name" error={errors?.name}>
          <input value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Garri (yellow)" className={cx(inputCls, errors?.name && 'border-danger-600')} data-testid="product-name" />
        </Field>

        <Field label="Shelf / category" error={errors?.category}>
          <input value={form.category} onChange={(e) => set({ category: e.target.value })} placeholder="e.g. Grains & flour" list="product-categories" className={cx(inputCls, errors?.category && 'border-danger-600')} />
          <datalist id="product-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </Field>
        {!!categories.length && (
          <div className="-mt-2 flex flex-wrap gap-2">
            {categories.map((c) => <Chip key={c} active={form.category === c} onClick={() => set({ category: c })}>{c}</Chip>)}
          </div>
        )}

        <Field label="Warn me when stock falls to" hint={baseName ? `In ${baseName}. Leave empty for no warning.` : 'Set the units first.'} error={errors?.reorderLevel}>
          <div className="flex items-center gap-2">
            <input inputMode="decimal" value={form.reorderLevel} onChange={(e) => set({ reorderLevel: e.target.value })} placeholder="0" className={cx(inputCls, 'w-32 tabular-nums')} />
            <span className="text-sm text-ink-soft">{baseName}</span>
          </div>
        </Field>

        <Field label="Barcode / code (optional)">
          <input value={form.sku} onChange={(e) => set({ sku: e.target.value })} placeholder="Type or scan" className={inputCls} />
        </Field>

        <Chip active={form.isFavourite} onClick={() => set({ isFavourite: !form.isFavourite })}>
          <IconStar width={14} height={14} className="mr-1 inline -translate-y-px" /> Show on the Sell screen favourites
        </Chip>
      </Card>

      <section>
        <h2 className="mb-2 font-bold">Units & prices</h2>
        {isNew ? (
          <>
            <p className="mb-3 text-sm text-ink-soft">Start with the smallest unit you keep stock in (like kg or piece). Then add bigger ones (bag, carton) or smaller ones you sell in (cup).</p>
            <UnitsEditor drafts={drafts} onChange={(d) => { setDrafts(d); if (unitErrors) { const r = resolveFactors(d); setUnitErrors(r.ok ? undefined : r.errors); } }} errors={unitErrors} currency={currency} />
          </>
        ) : (
          <Card>
            <ul className="space-y-1 text-sm">
              {[...product.units].sort((a, b) => a.factor - b.factor).map((u) => (
                <li key={u.id} className="flex justify-between gap-2">
                  <span>{u.name}{u.isBase && <span className="text-ink-faint"> (stock unit)</span>}{u.isDefaultSale && <span className="text-brand-700"> · usual</span>}</span>
                  <span className="tabular-nums text-ink-soft">{u.sellPriceMinor != null ? formatMoney(u.sellPriceMinor, currency) : 'not sold'}</span>
                </li>
              ))}
            </ul>
            {describeChain(product.units).map((l) => <p key={l} className="mt-2 text-xs text-ink-faint">{l}</p>)}
            <Link href={unitsHref} className="mt-3 block"><Button variant="secondary" block>Change units or prices</Button></Link>
          </Card>
        )}
      </section>

      {!isNew && canDelete && (
        <Button variant="ghost" className="text-danger-600 hover:bg-danger-100" onClick={() => setConfirmDelete(true)} disabled={busy} data-testid="delete-product">
          <IconTrash width={18} height={18} /> Delete this product
        </Button>
      )}
      {product && (
        <ConfirmSheet open={confirmDelete} title={`Delete ${product.name}?`} confirmLabel="Delete" busy={busy} testid="delete-confirm"
          onCancel={() => setConfirmDelete(false)} onConfirm={() => { setConfirmDelete(false); void remove(); }}
          body={<>{onHand > 0 && <p className="mb-2">You still have {formatInBestUnit(onHand, product.units)} in stock.</p>}<p>Past sales stay in your reports.</p></>} />
      )}

      <div className="fixed inset-x-0 bottom-[60px] z-20 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:bottom-0 lg:left-64 lg:px-8 xl:px-10">
        <div className="mx-auto max-w-2xl lg:mr-0 lg:max-w-md">
          <Button block size="lg" onClick={save} disabled={busy || photoBusy} data-testid="save-product">{isNew ? 'Add product' : 'Save'}</Button>
        </div>
      </div>
    </div>
  );
}
