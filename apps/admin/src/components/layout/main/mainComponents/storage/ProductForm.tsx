'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  FormHeader,
  ImageUploader,
  VariantBuilder,
  ProductDetails,
  ProductSummary,
  TelegramPublishModal,
} from './form';
import BaseModal from '@/components/common/BaseModal';
import { useTranslation } from '@/hooks/useTranslation';
import { useAppSelector } from '@/store';
import {
  commonPrice,
  diffVariants,
  isValidPrice,
  needsPrice,
  newProductStocks,
  normalizePrice,
  sortSizes,
  toFormState,
  type ColorOption,
  type ProductDetails as LoadedProduct,
  type ProductFormState,
} from '@/utils/productForm';

export interface SaveError {
  message: string;
  /** The product changed on the server, so saving again cannot succeed without reloading it. */
  isConflict?: boolean;
}

export interface ProductFormProps {
  onBack: () => void;
  onSave: (form: ProductFormState) => Promise<SaveError | void>;
  /** Product to edit; without it the form creates a new one. */
  initial?: LoadedProduct;
  onReload?: () => void;
}

interface Confirmation {
  title: string;
  text: string;
  action: () => void;
}

const DEFAULT_COLORS: ColorOption[] = [
  { name: 'Charcoal', hex: '#2B2B2E' },
  { name: 'Camel', hex: '#7A6A54' },
];

const DEFAULT_BRANDS = [
  'Nike',
  'Adidas',
  'New Balance',
  'Puma',
  'Jordan',
  'Reebok',
  'Vans',
  'Converse',
  'Under Armour',
  'Champion',
  'Zara',
  'H&M',
  'Tommy Hilfiger',
  'Calvin Klein',
  'Levi’s',
  'Pull&Bear',
  'Bershka',
  'GAP',
  'The North Face',
  'Stone Island',
  'Crocs',
  'UGG',
  'Lacoste',
  'Balenciaga',
  'Louis Vuitton',
  'Gucci',
  'Rick Owens',
  'Atelier Line',
  'Maison Nord',
  'Rowe & Co',
];

const CATEGORIES = [
  'Outerwear',
  'Knitwear',
  'Trousers',
  'Shirts',
  'Dresses',
  'Footwear',
  'Headwear',
  'Belts',
  'Bags',
  'Accessories',
  'Other',
];

const DRAFT_STORAGE_KEY = 'shop_ai_create_product_draft';

export default function ProductForm({ onBack, onSave, initial, onReload }: ProductFormProps) {
  const { t, formatVariantChanges } = useTranslation();
  const { categories: storedCategories, brands: storedBrands } = useAppSelector((state) => state.products.filterOptions);
  const [original] = useState(() => (initial ? toFormState(initial) : undefined));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<SaveError | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  // Product Basic State
  const [name, setName] = useState(original?.name ?? '');
  const [category, setCategory] = useState(original?.category ?? 'Outerwear');
  const [brand, setBrand] = useState(original?.brand ?? '');
  const [description, setDescription] = useState(original?.description ?? '');
  const [price, setPrice] = useState(original?.price ?? '');

  // Telegram Publish Modal State
  const [isTelegramModalOpen, setIsTelegramModalOpen] = useState(false);

  // Per-Size Stock State (maps size name or 'color:::size' to quantity)
  const [sizeStocks, setSizeStocks] = useState<Record<string, number>>(original?.sizeStocks ?? { M: 5 });

  // Image Upload State
  const [imageUrls, setImageUrls] = useState<string[]>(original?.imageUrls ?? []);
  const [activeImageIndex, setActiveImageIndex] = useState<number>(0);

  // Type & Sizes State
  const [productType, setProductType] = useState(original?.productType ?? 'apparel');
  const [sizeMode, setSizeMode] = useState(original?.sizeMode ?? 'clothing');
  const [pickedSizes, setSelectedSizes] = useState<string[]>(original?.selectedSizes ?? ['M']);
  const selectedSizes = useMemo(() => sortSizes(pickedSizes), [pickedSizes]);
  const [customSizes, setCustomSizes] = useState<string[]>(original?.customSizes ?? []);

  // Colors State
  const [colors, setColors] = useState<ColorOption[]>(original?.colors ?? DEFAULT_COLORS);
  const [selectedColors, setSelectedColors] = useState<string[]>(original?.selectedColors ?? ['Charcoal']);

  // Brand Options State
  const [brandOptions, setBrandOptions] = useState<string[]>(DEFAULT_BRANDS);

  const form: ProductFormState = {
    name,
    category,
    brand,
    description,
    price,
    imageUrls,
    productType,
    sizeMode,
    selectedSizes,
    customSizes,
    colors,
    selectedColors,
    sizeStocks,
  };
  const changes = initial && diffVariants(initial, form);
  const hasMixedPrices = initial !== undefined && commonPrice(initial) === undefined;
  const categories = [...new Set([...CATEGORIES, ...storedCategories, original?.category ?? category, category])];

  // 1. Restore Draft State from LocalStorage on mount (the draft belongs to a new product, not to an edited one)
  useEffect(() => {
    if (original || typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.name !== undefined) setName(parsed.name);
        if (parsed.category) setCategory(parsed.category);
        if (parsed.brand !== undefined) setBrand(parsed.brand);
        if (parsed.description !== undefined) setDescription(parsed.description);
        if (parsed.price !== undefined) setPrice(parsed.price);
        if (parsed.productType) setProductType(parsed.productType);
        if (parsed.sizeMode) setSizeMode(parsed.sizeMode);
        if (parsed.selectedSizes) setSelectedSizes(parsed.selectedSizes);
        if (parsed.customSizes) setCustomSizes(parsed.customSizes);
        if (parsed.colors) setColors(parsed.colors);
        if (parsed.selectedColors) setSelectedColors(parsed.selectedColors);
        if (parsed.sizeStocks) {
          setSizeStocks(parsed.sizeStocks);
        } else if (parsed.colorStocks) {
          // Backward compatibility migration for old drafts
          const migrated: Record<string, number> = {};
          if (parsed.selectedSizes) {
            for (const sz of parsed.selectedSizes) {
              migrated[sz] = 5;
            }
          }
          setSizeStocks(migrated);
        }
      }
    } catch (err) {
      console.error('Failed to restore draft from localStorage:', err);
    }
  }, [original]);

  // 2. Persist Draft State to LocalStorage on changes
  useEffect(() => {
    if (original || typeof window === 'undefined') return;
    try {
      const draft = {
        name,
        category,
        brand,
        description,
        price,
        productType,
        sizeMode,
        selectedSizes,
        customSizes,
        colors,
        selectedColors,
        sizeStocks,
      };
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch (err) {
      // Ignore quota errors
    }
  }, [
    original,
    name,
    category,
    brand,
    description,
    price,
    productType,
    sizeMode,
    selectedSizes,
    customSizes,
    colors,
    selectedColors,
    sizeStocks,
  ]);

  /** Runs a change that clears the sizes; for an existing product it would delete variants, so ask first. */
  const resetSizes = (action: () => void) => {
    if (original) setConfirmation({ title: t.resetSizesTitle, text: t.resetSizesText, action });
    else action();
  };

  const applyProductType = (typeKey: string) => {
    setProductType(typeKey);
    const presetMode =
      typeKey === 'footwear'
        ? 'shoe'
        : typeKey === 'headwear' || typeKey === 'accessory'
        ? 'onesize'
        : typeKey === 'other'
        ? 'custom'
        : 'clothing';

    setSizeMode(presetMode);
    const initialSizes = presetMode === 'onesize' ? ['One size'] : [];
    setSelectedSizes(initialSizes);
  };

  const applySizeMode = (modeKey: string) => {
    setSizeMode(modeKey);
    const initialSizes = modeKey === 'onesize' ? ['One size'] : [];
    setSelectedSizes(initialSizes);
  };

  const handleProductTypeChange = (typeKey: string) => {
    if (original && typeKey === productType) return;
    resetSizes(() => applyProductType(typeKey));
  };

  const handleSizeModeChange = (modeKey: string) => {
    if (original && modeKey === sizeMode) return;
    resetSizes(() => applySizeMode(modeKey));
  };

  const handleAddBrandOption = (newBrand: string) => {
    setBrandOptions((prev) => (prev.includes(newBrand) ? prev : [...prev, newBrand]));
  };

  const handleBack = () => {
    if (!original && typeof window !== 'undefined') {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
      localStorage.removeItem('shop_ai_storage_mode');
    }
    onBack();
  };

  const validate = (): string | null => {
    if (!name.trim() || !category.trim()) return t.editProductRequired;
    if (changes && (selectedSizes.length === 0 || selectedColors.length === 0)) return t.selectSizeAndColor;
    if (price.trim() === original?.price) {
      return initial && changes && needsPrice(initial, changes) ? t.newVariantsNeedPrice : null;
    }
    return isValidPrice(price) ? null : t.priceInvalid;
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    const failure = await onSave({
      ...form,
      price: normalizePrice(price),
      sizeStocks: original ? sizeStocks : newProductStocks(form),
    });
    setError(failure ?? null);
    setSaving(false);
  };

  const handleSave = () => {
    const message = validate();
    if (message) {
      setError({ message });
    } else if (changes?.delete.length) {
      setConfirmation({
        title: t.deleteVariantsTitle,
        text: formatVariantChanges(changes.create.length, changes.delete.length),
        action: submit,
      });
    } else {
      void submit();
    }
  };

  return (
    <div className="flex flex-col gap-6 p-4 sm:p-7 lg:p-8 max-w-[1200px] mx-auto w-full select-none">
      {/* Telegram Channel Publish Modal */}
      <TelegramPublishModal
        isOpen={isTelegramModalOpen}
        onClose={() => setIsTelegramModalOpen(false)}
        productData={{
          id: initial?.id,
          name,
          category,
          brand,
          price,
          selectedSizes,
          selectedColors,
          imageUrls,
        }}
      />

      <BaseModal
        isOpen={confirmation !== null}
        onClose={() => setConfirmation(null)}
        title={confirmation?.title}
      >
        <p className="text-[13.5px] text-[var(--text-secondary)]">{confirmation?.text}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setConfirmation(null)}
            className="rounded-[var(--radius-sm)] border border-[var(--border)] px-4 py-2 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--surface-soft)]"
          >
            {t.actionCancel}
          </button>
          <button
            type="button"
            onClick={() => {
              confirmation?.action();
              setConfirmation(null);
            }}
            className="rounded-[var(--radius-sm)] bg-danger px-4 py-2 text-[13px] font-semibold text-white"
          >
            {t.continueBtn}
          </button>
        </div>
      </BaseModal>

      <FormHeader
        name={name}
        category={category}
        brand={brand}
        isEditing={original !== undefined}
        saving={saving}
        onBack={handleBack}
        onSave={handleSave}
        onPublishTelegram={() => setIsTelegramModalOpen(true)}
      />

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-sm)] bg-danger-soft px-3 py-2 text-[13px] text-danger"
        >
          <span>{error.message}</span>
          {error.isConflict && onReload && (
            <button type="button" onClick={onReload} className="font-semibold underline">
              {t.reloadProductBtn}
            </button>
          )}
        </div>
      )}

      {/* Main Grid Layout (Left: 7 cols, Right: 5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
        {/* Left Column */}
        <div className="lg:col-span-7 flex flex-col gap-5 sm:gap-6">
          <ImageUploader
            imageUrls={imageUrls}
            activeImageIndex={activeImageIndex}
            onImageUrlsChange={setImageUrls}
            onActiveIndexChange={setActiveImageIndex}
          />
          <VariantBuilder
            productType={productType}
            sizeMode={sizeMode}
            selectedSizes={selectedSizes}
            customSizes={customSizes}
            colors={colors}
            selectedColors={selectedColors}
            sizeStocks={sizeStocks}
            original={original}
            onProductTypeChange={handleProductTypeChange}
            onSizeModeChange={handleSizeModeChange}
            onSelectedSizesChange={setSelectedSizes}
            onCustomSizesChange={setCustomSizes}
            onColorsChange={setColors}
            onSelectedColorsChange={setSelectedColors}
            onSizeStocksChange={setSizeStocks}
          />
        </div>

        {/* Right Column */}
        <div className="lg:col-span-5 flex flex-col gap-5 sm:gap-6">
          <ProductDetails
            name={name}
            category={category}
            brand={brand}
            price={price}
            pricePlaceholder={hasMixedPrices ? t.mixedPricesHint : undefined}
            description={description}
            brandOptions={[...new Set([...brandOptions, ...storedBrands])]}
            categories={categories}
            onNameChange={setName}
            onCategoryChange={setCategory}
            onBrandChange={setBrand}
            onPriceChange={setPrice}
            onDescriptionChange={setDescription}
            onAddBrandOption={handleAddBrandOption}
          />
          <ProductSummary
            selectedSizes={selectedSizes}
            selectedColors={selectedColors}
            changes={changes}
          />
        </div>
      </div>
    </div>
  );
}
