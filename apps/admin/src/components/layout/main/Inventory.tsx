'use client';

import React, { useEffect } from 'react';
import { toCompressedDataUrl } from '@/utils/images';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { useAppDispatch, useAppSelector } from '../../../store';
import {
  fetchProducts,
  fetchFilterOptions,
  setPage,
  setFilters,
  resetFilters,
  setViewMode,
} from '../../../store/slices/productsSlice';
import {
  ProductsHeader,
  ProductsFilters,
  ProductsTable,
  ProductsPagination,
} from './mainComponents/products';
import { EditProductPanel, ProductForm, type SaveError } from './mainComponents/storage';
import { useTranslation } from '@/hooks/useTranslation';
import type { ProductFormState } from '@/utils/productForm';

export default function Inventory() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { t } = useTranslation();

  const listUrl = pathname || '/inventory';
  const action = searchParams.get('action');
  const isCreating = action === 'create' || searchParams.get('mode') === 'create';
  const editedProductId = action === 'edit' ? searchParams.get('id') : null;

  const {
    items,
    totalCount,
    page,
    limit,
    totalPages,
    filters,
    filterOptions,
    statusCounts,
    loading,
    viewMode,
  } = useAppSelector((state) => state.products);

  // Sync URL query params with product filters
  useEffect(() => {
    const statusParam = searchParams.get('status') as any;
    const searchParam = searchParams.get('search');

    if (statusParam || searchParam) {
      dispatch(
        setFilters({
          ...(statusParam && ['all', 'active', 'low_stock', 'out_of_stock'].includes(statusParam)
            ? { status: statusParam }
            : {}),
          ...(searchParam ? { search: searchParam } : {}),
        })
      );
    }
  }, [searchParams, dispatch]);

  // Initial load: fetch filter options once
  useEffect(() => {
    dispatch(fetchFilterOptions());
  }, [dispatch]);

  // Refetch products whenever page or filters change
  useEffect(() => {
    dispatch(fetchProducts());
  }, [dispatch, page, filters]);


  const handleSaveProduct = async (formData: ProductFormState): Promise<SaveError | void> => {
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
      const headers: HeadersInit = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };

      let images: string[] = [];
      if (formData.imageUrls && formData.imageUrls.length > 0) {
        const converted = await Promise.all(
          formData.imageUrls.slice(0, 5).map((url: string) => toCompressedDataUrl(url)),
        );
        images = converted.filter(Boolean);
      }

      const payload = {
        name: formData.name,
        category: formData.category,
        brand: formData.brand,
        description: formData.description,
        price: formData.price,
        selectedSizes: formData.selectedSizes,
        selectedColors: formData.selectedColors,
        sizeStocks: formData.sizeStocks,
        variantStocks: formData.sizeStocks,
        images,
      };

      const res = await fetch(`${apiUrl}/products`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        localStorage.removeItem('shop_ai_storage_mode');
        localStorage.removeItem('shop_ai_create_product_draft');
        router.replace(listUrl, { scroll: false });
        dispatch(fetchProducts());
        dispatch(fetchFilterOptions());
      } else {
        const errorData = await res.json().catch(() => null);
        return { message: [errorData?.message].flat()[0] || t.editProductFailed };
      }
    } catch (err) {
      console.error('Error saving product to DB:', err);
      return { message: t.editProductFailed };
    }
  };

  const handleBackFromCreate = () => {
    localStorage.removeItem('shop_ai_storage_mode');
    router.replace(listUrl, { scroll: false });
  };

  const closeEditor = () => router.replace(listUrl, { scroll: false });

  const handleEdited = () => {
    closeEditor();
    dispatch(fetchProducts());
    dispatch(fetchFilterOptions());
  };

  if (isCreating) {
    return (
      <div className="flex flex-col w-full">
        <ProductForm onBack={handleBackFromCreate} onSave={handleSaveProduct} />
      </div>
    );
  }

  if (editedProductId) {
    return (
      <div className="flex flex-col w-full">
        <EditProductPanel productId={editedProductId} onClose={closeEditor} onSaved={handleEdited} />
      </div>
    );
  }

  return (
    <div className="page-container">
      <ProductsHeader
        totalCount={totalCount}
        loading={loading}
        onAddItem={() => router.push(`${listUrl}?action=create`)}
      />

      <ProductsFilters
        filters={filters}
        filterOptions={filterOptions}
        statusCounts={statusCounts}
        viewMode={viewMode}
        onFilterChange={(partial) => dispatch(setFilters(partial))}
        onResetFilters={() => dispatch(resetFilters())}
        onViewModeChange={(mode) => dispatch(setViewMode(mode))}
      />

      <ProductsTable
        items={items}
        loading={loading}
        viewMode={viewMode}
        onEdit={(item) => router.push(`${listUrl}?action=edit&id=${encodeURIComponent(item.productId)}`)}
      />

      {!loading && totalCount > 0 && (
        <ProductsPagination
          page={page}
          totalPages={totalPages}
          totalCount={totalCount}
          limit={limit}
          onPageChange={(p) => dispatch(setPage(p))}
        />
      )}
    </div>
  );
}
