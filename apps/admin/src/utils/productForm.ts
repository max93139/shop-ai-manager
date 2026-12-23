import { colorToCss } from './colors';

export interface ProductVariant {
  id: string;
  sku: string;
  size: string;
  color: string;
  price: number;
  stock: number;
}

/** Response of `GET /products/:id`. */
export interface ProductDetails {
  id: string;
  name: string;
  category: string;
  brand: string;
  description: string;
  images: string[];
  variants: ProductVariant[];
}

export interface ColorOption {
  name: string;
  hex: string;
}

export interface ProductFormState {
  name: string;
  category: string;
  brand: string;
  description: string;
  price: string;
  imageUrls: string[];
  productType: string;
  sizeMode: string;
  selectedSizes: string[];
  customSizes: string[];
  colors: ColorOption[];
  selectedColors: string[];
  /** Keys are `color:::size`; a missing key means that nothing was typed for the combination. */
  sizeStocks: Record<string, number>;
}

export interface VariantChanges {
  create: Array<{ size: string; color: string; stock: number }>;
  update: Array<{ id: string; stock: number; expectedStock: number }>;
  delete: string[];
}

/** Body of `PATCH /products/:id`: only what the manager changed. */
export interface ProductUpdate {
  name?: string;
  category?: string;
  brand?: string;
  description?: string;
  images?: string[];
  price?: number;
  variants?: VariantChanges;
}

export const SIZE_PRESETS: Record<string, string[]> = {
  clothing: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  shoe: ['36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46'],
  onesize: ['One size'],
  custom: [],
};

export const stockKey = (color: string, size: string) => `${color}:::${size}`;

/** Managers type both "99,50" and "99.50"; the API accepts only a dot. */
export const normalizePrice = (price: string) => price.trim().replace(',', '.');

export function isValidPrice(price: string): boolean {
  const normalized = normalizePrice(price);
  return /^\d+(\.\d{1,2})?$/.test(normalized) && Number(normalized) > 0;
}

/** Price shared by all variants, or undefined when they differ. */
export function commonPrice({ variants }: ProductDetails): number | undefined {
  const prices = new Set(variants.map((v) => v.price));
  return prices.size === 1 ? variants[0].price : undefined;
}

/** Whether new variants cannot take their price from the ones that stay, so the manager has to type it. */
export function needsPrice(product: ProductDetails, changes: VariantChanges): boolean {
  if (changes.create.length === 0) return false;
  const kept = product.variants.filter((v) => !changes.delete.includes(v.id));
  return commonPrice({ ...product, variants: kept.length > 0 ? kept : product.variants }) === undefined;
}

const unique = (values: string[]) => [...new Set(values)];

const PRESET_ORDER = [...SIZE_PRESETS.clothing, ...SIZE_PRESETS.shoe];

/** Preset sizes in preset order, then numeric custom sizes ascending, then the rest in the given order. */
export function sortSizes(sizes: string[]): string[] {
  const custom = sizes.filter((size) => !PRESET_ORDER.includes(size));
  const isNumeric = (size: string) => !Number.isNaN(Number(size));
  return [
    ...PRESET_ORDER.filter((size) => sizes.includes(size)),
    ...custom.filter(isNumeric).sort((a, b) => Number(a) - Number(b)),
    ...custom.filter((size) => !isNumeric(size)),
  ];
}

/**
 * Whether a combination stays missing on save: the loaded matrix has an original size and an original color
 * without a variant, and no stock was typed for it.
 */
export function isGap(
  original: ProductFormState,
  sizeStocks: Record<string, number>,
  color: string,
  size: string,
): boolean {
  const key = stockKey(color, size);
  return (
    original.selectedSizes.includes(size) &&
    original.selectedColors.includes(color) &&
    !(key in original.sizeStocks) &&
    !(key in sizeStocks)
  );
}

function detectSizeMode(sizes: string[]): string {
  if (sizes.length > 0 && sizes.every((size) => SIZE_PRESETS.onesize.includes(size))) return 'onesize';
  if (sizes.some((size) => SIZE_PRESETS.clothing.includes(size))) return 'clothing';
  // Waist sizes such as 30-36 share a few numbers with shoe sizes.
  const shoeSizes = sizes.filter((size) => SIZE_PRESETS.shoe.includes(size));
  return shoeSizes.length > 0 && shoeSizes.length * 2 >= sizes.length ? 'shoe' : 'custom';
}

function detectProductType(sizeMode: string, category: string): string {
  if (sizeMode === 'onesize') return category.toLowerCase() === 'headwear' ? 'headwear' : 'accessory';
  return { clothing: 'apparel', shoe: 'footwear' }[sizeMode] ?? 'other';
}

export function toFormState(product: ProductDetails): ProductFormState {
  const { name, category, brand, description, images, variants } = product;
  const sizes = sortSizes(unique(variants.map((v) => v.size)));
  const colors = unique(variants.map((v) => v.color));
  const sizeMode = detectSizeMode(sizes);

  return {
    name,
    category,
    brand,
    description,
    price: String(commonPrice(product) ?? ''),
    imageUrls: images,
    productType: detectProductType(sizeMode, category),
    sizeMode,
    selectedSizes: sizes,
    customSizes: sizes.filter((size) => !SIZE_PRESETS[sizeMode].includes(size)),
    colors: colors.map((color) => ({ name: color, hex: colorToCss(color) })),
    selectedColors: colors,
    sizeStocks: Object.fromEntries(variants.map((v) => [stockKey(v.color, v.size), v.stock])),
  };
}

type StockMatrix = Pick<ProductFormState, 'sizeMode' | 'selectedSizes' | 'selectedColors' | 'sizeStocks'>;

/** Sizes that have a stock input; a one-size product has one even when no size is selected. */
export function stockSizes({ sizeMode, selectedSizes }: Pick<StockMatrix, 'sizeMode' | 'selectedSizes'>): string[] {
  return selectedSizes.length === 0 && sizeMode === 'onesize' ? SIZE_PRESETS.onesize : selectedSizes;
}

/** Stock of a combination in a new product; a stock stored for the size alone counts only while there is one color. */
export function newProductStock(
  { selectedColors, sizeStocks }: Pick<StockMatrix, 'selectedColors' | 'sizeStocks'>,
  size: string,
  color?: string,
): number {
  const sizeStock = sizeStocks[size] ?? 0;
  if (!color) return sizeStock;
  return sizeStocks[stockKey(color, size)] ?? (selectedColors.length <= 1 ? sizeStock : 0);
}

/**
 * Stocks to send for a new product, exactly as the form shows them. Every combination gets its own key, because
 * the API gives the stock of the size alone to each color without one.
 */
export function newProductStocks(form: StockMatrix): Record<string, number> {
  const colors = form.selectedColors.length > 0 ? form.selectedColors : [undefined];
  return Object.fromEntries(
    colors.flatMap((color) =>
      stockSizes(form).map((size) => [color ? stockKey(color, size) : size, newProductStock(form, size, color)]),
    ),
  );
}

/** Compares the size/color matrix of the form with the loaded variants; gaps of the loaded matrix are not created. */
export function diffVariants(product: ProductDetails, form: ProductFormState): VariantChanges {
  const { variants } = product;
  const { selectedSizes, selectedColors, sizeStocks } = form;
  const original = toFormState(product);
  // For duplicates of one combination the last one wins, as it does in `toFormState`.
  const byKey = new Map(variants.map((v) => [stockKey(v.color, v.size), v]));
  const changes: VariantChanges = {
    create: [],
    update: [],
    delete: variants.filter((v) => !selectedSizes.includes(v.size) || !selectedColors.includes(v.color)).map((v) => v.id),
  };

  for (const color of selectedColors) {
    for (const size of selectedSizes) {
      const key = stockKey(color, size);
      const existing = byKey.get(key);
      const stock = sizeStocks[key] ?? 0;
      if (existing) {
        if (stock !== existing.stock) changes.update.push({ id: existing.id, stock, expectedStock: existing.stock });
      } else if (!isGap(original, sizeStocks, color, size)) {
        changes.create.push({ size, color, stock });
      }
    }
  }
  return changes;
}

export function buildUpdate(product: ProductDetails, form: ProductFormState): ProductUpdate {
  const update: ProductUpdate = {};
  for (const field of ['name', 'category', 'brand', 'description'] as const) {
    const value = form[field].trim();
    if (value !== product[field].trim()) update[field] = value;
  }
  if (form.imageUrls.join('\n') !== product.images.join('\n')) update.images = form.imageUrls;

  const price = normalizePrice(form.price);
  if (price && Number(price) !== commonPrice(product)) update.price = Number(price);

  const variants = diffVariants(product, form);
  if (variants.create.length + variants.update.length + variants.delete.length > 0) update.variants = variants;
  return update;
}
