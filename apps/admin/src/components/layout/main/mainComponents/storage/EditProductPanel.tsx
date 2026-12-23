'use client';

import React, { useEffect, useState } from 'react';
import { useTranslation } from '@/hooks/useTranslation';
import { toCompressedDataUrl } from '@/utils/images';
import { buildUpdate, type ProductDetails, type ProductFormState } from '@/utils/productForm';
import ProductForm, { type SaveError } from './ProductForm';

export interface EditProductPanelProps {
  productId: string;
  onClose: () => void;
  onSaved: () => void;
}

function requestProduct(productId: string, init: RequestInit = {}) {
  const token = localStorage.getItem('access_token');
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
  return fetch(`${apiUrl}/products/${encodeURIComponent(productId)}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
}

/** Loads a product into the product form and saves what the manager changed. */
export default function EditProductPanel({ productId, onClose, onSaved }: EditProductPanelProps) {
  const { t } = useTranslation();
  const [product, setProduct] = useState<ProductDetails | null>(null);
  const [failure, setFailure] = useState<'notFound' | 'failed' | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    setProduct(null);
    setFailure(null);

    const load = async () => {
      try {
        const res = await requestProduct(productId);
        const body: ProductDetails | null = res.ok ? await res.json() : null;
        if (!isCurrent) return;
        if (body) setProduct(body);
        else setFailure(res.status === 404 ? 'notFound' : 'failed');
      } catch {
        if (isCurrent) setFailure('failed');
      }
    };
    void load();
    return () => {
      isCurrent = false;
    };
  }, [productId, attempt]);

  const reload = () => setAttempt((n) => n + 1);

  const handleSave = async (form: ProductFormState): Promise<SaveError | void> => {
    if (!product) return;
    try {
      const update = buildUpdate(product, form);
      if (update.images) {
        update.images = await Promise.all(update.images.map((url) => toCompressedDataUrl(url)));
      }
      const res = await requestProduct(productId, { method: 'PATCH', body: JSON.stringify(update) });
      if (res.ok) return onSaved();
      if (res.status === 409) return { message: t.stockConflict, isConflict: true };
      if (res.status === 404) return { message: t.productNotFound };
      const body = await res.json().catch(() => null);
      return { message: [body?.message].flat()[0] || t.editProductFailed };
    } catch {
      return { message: t.editProductFailed };
    }
  };

  if (product) {
    return <ProductForm initial={product} onBack={onClose} onSave={handleSave} onReload={reload} />;
  }

  return (
    <div className="flex flex-col items-center gap-4 py-16 text-[14px] text-[var(--text-secondary)]">
      <p role="status">
        {failure === 'notFound' ? t.productNotFound : failure ? t.productLoadFailed : t.productLoading}
      </p>
      <div className="flex gap-4 text-[13px] font-semibold">
        <button type="button" onClick={onClose} className="hover:text-[var(--text)]">
          ← {t.catalogAndInventory}
        </button>
        {failure === 'failed' && (
          <button type="button" onClick={reload} className="text-[var(--accent)]">
            {t.reloadProductBtn}
          </button>
        )}
      </div>
    </div>
  );
}
