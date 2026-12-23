import {
  buildUpdate,
  diffVariants,
  isGap,
  isValidPrice,
  needsPrice,
  newProductStocks,
  sortSizes,
  toFormState,
  type ProductDetails,
  type ProductFormState,
} from './productForm';

type Row = [id: string, color: string, size: string, stock: number, price?: number];

const product = (rows: Row[], fields: Partial<ProductDetails> = {}): ProductDetails => ({
  id: 'p1',
  name: 'Coat',
  category: 'Outerwear',
  brand: 'Zara',
  description: 'Warm',
  images: ['a.jpg'],
  variants: rows.map(([id, color, size, stock, price = 100]) => ({ id, sku: `SKU-${id}`, color, size, stock, price })),
  ...fields,
});

/** Black has only M, Camel has M and XL. */
const sparse = product([
  ['1', 'Black', 'M', 3],
  ['2', 'Camel', 'M', 4],
  ['3', 'Camel', 'XL', 0],
]);

const edited = (source: ProductDetails, changes: Partial<ProductFormState>): ProductFormState => ({
  ...toFormState(source),
  ...changes,
});

const withStocks = (source: ProductDetails, stocks: Record<string, number>, changes: Partial<ProductFormState> = {}) =>
  edited(source, { ...changes, sizeStocks: { ...toFormState(source).sizeStocks, ...stocks } });

describe('toFormState', () => {
  it('fills the form from a product', () => {
    expect(toFormState(sparse)).toMatchObject({
      name: 'Coat',
      category: 'Outerwear',
      brand: 'Zara',
      description: 'Warm',
      price: '100',
      imageUrls: ['a.jpg'],
      productType: 'apparel',
      sizeMode: 'clothing',
      selectedSizes: ['M', 'XL'],
      customSizes: [],
      colors: [{ name: 'Black', hex: '#1a1a1a' }, { name: 'Camel', hex: '#c19a6b' }],
      selectedColors: ['Black', 'Camel'],
      sizeStocks: { 'Black:::M': 3, 'Camel:::M': 4, 'Camel:::XL': 0 },
    });
  });

  it.each([
    [['42', '43'], 'Footwear', 'footwear', 'shoe', []],
    [['M', '3XL'], 'Shirts', 'apparel', 'clothing', ['3XL']],
    [['One size'], 'Headwear', 'headwear', 'onesize', []],
    [['One size'], 'Bags', 'accessory', 'onesize', []],
    [['56 cm'], 'Other', 'other', 'custom', ['56 cm']],
  ])('detects the size mode of %j in %s', (sizes, category, productType, sizeMode, customSizes) => {
    const source = product(sizes.map((size, i): Row => [String(i), 'Black', size, 1]), { category });
    expect(toFormState(source)).toMatchObject({ productType, sizeMode, customSizes, selectedSizes: sizes });
  });

  it('does not take waist sizes for shoes because of one shared number', () => {
    const jeans = product(['30', '32', '34', '36'].map((size, i): Row => [String(i), 'Blue', size, 1]), { category: 'Trousers' });
    const form = toFormState(jeans);
    expect(form).toMatchObject({ productType: 'other', sizeMode: 'custom' });
    expect([...form.customSizes].sort()).toEqual(['30', '32', '34', '36']);
  });

  it('leaves the price empty when variants have different prices', () => {
    expect(toFormState(product([['1', 'Black', 'M', 1, 100], ['2', 'Black', 'L', 1, 120]])).price).toBe('');
  });
});

describe('sortSizes', () => {
  it.each([
    ['clothing', ['XXL', 'M', 'XS', 'L', 'S', 'XL'], ['XS', 'S', 'M', 'L', 'XL', 'XXL']],
    ['shoe', ['43', '36', '40'], ['36', '40', '43']],
    ['custom after preset', ['Kids M', '110', '3XL', '98', 'L', 'S'], ['S', 'L', '98', '110', 'Kids M', '3XL']],
  ])('puts %s sizes in order', (_, sizes, sorted) => {
    const given = [...sizes];
    expect(sortSizes(given)).toEqual(sorted);
    expect(given).toEqual(sizes);
  });

  it('orders the sizes of a loaded product without changing its variants', () => {
    const shuffled = product([['1', 'Black', 'M', 1], ['2', 'Black', 'L', 2], ['3', 'Black', 'S', 3]]);
    const form = toFormState(shuffled);
    expect(form.selectedSizes).toEqual(['S', 'M', 'L']);
    expect(diffVariants(shuffled, form)).toEqual({ create: [], update: [], delete: [] });
  });
});

describe('isGap', () => {
  const original = toFormState(sparse);

  it.each([
    ['a missing original combination', 'Black', 'XL', original.sizeStocks, true],
    ['a missing combination with typed stock', 'Black', 'XL', { 'Black:::XL': 0 }, false],
    ['an existing variant with cleared stock', 'Black', 'M', {}, false],
    ['a new size', 'Black', 'L', original.sizeStocks, false],
    ['a new color', 'Navy', 'M', original.sizeStocks, false],
  ])('for %s', (_, color, size, sizeStocks, expected) => {
    expect(isGap(original, sizeStocks, color, size)).toBe(expected);
  });
});

describe('newProductStocks', () => {
  const draft = (changes: Partial<ProductFormState>): ProductFormState => ({
    ...toFormState(product([])),
    sizeMode: 'clothing',
    selectedSizes: ['M'],
    selectedColors: ['Black'],
    sizeStocks: { M: 5 },
    ...changes,
  });

  it.each<[string, Partial<ProductFormState>, Record<string, number>]>([
    ['gives a size-only stock to the only color', {}, { 'Black:::M': 5 }],
    ['does not repeat a size-only stock for several colors', { selectedColors: ['Black', 'Camel'] }, { 'Black:::M': 0, 'Camel:::M': 0 }],
    [
      'keeps the stock typed for one color after a second one is added',
      { selectedColors: ['Black', 'Camel'], sizeStocks: { M: 7, 'Black:::M': 7 } },
      { 'Black:::M': 7, 'Camel:::M': 0 },
    ],
    ['drops the stock of a removed color', { sizeStocks: { M: 7, 'Black:::M': 3, 'Camel:::M': 4 } }, { 'Black:::M': 3 }],
    ['skips deselected sizes and sends 0 for an empty one', { selectedSizes: ['L'] }, { 'Black:::L': 0 }],
    ['keeps size keys when no color is selected', { selectedColors: [] }, { M: 5 }],
    [
      'covers the implicit size of a one-size product',
      { sizeMode: 'onesize', selectedSizes: [], sizeStocks: { 'One size': 2 } },
      { 'Black:::One size': 2 },
    ],
  ])('%s', (_, changes, expected) => {
    expect(newProductStocks(draft(changes))).toEqual(expected);
  });
});

describe('diffVariants', () => {
  it('reports only the typed stock of a sparse matrix', () => {
    expect(diffVariants(sparse, withStocks(sparse, { 'Black:::M': 5 }))).toEqual({
      create: [],
      update: [{ id: '1', stock: 5, expectedStock: 3 }],
      delete: [],
    });
  });

  it('creates a missing combination once stock is typed for it, even 0', () => {
    expect(diffVariants(sparse, withStocks(sparse, { 'Black:::XL': 0 })).create).toEqual([
      { size: 'XL', color: 'Black', stock: 0 },
    ]);
  });

  it('always creates combinations with a new size or a new color', () => {
    const form = withStocks(
      sparse,
      { 'Black:::L': 7 },
      { selectedSizes: ['M', 'XL', 'L'], selectedColors: ['Black', 'Camel', 'Navy'] },
    );
    expect(diffVariants(sparse, form)).toEqual({
      create: [
        { size: 'L', color: 'Black', stock: 7 },
        { size: 'L', color: 'Camel', stock: 0 },
        { size: 'M', color: 'Navy', stock: 0 },
        { size: 'XL', color: 'Navy', stock: 0 },
        { size: 'L', color: 'Navy', stock: 0 },
      ],
      update: [],
      delete: [],
    });
  });

  it('deletes variants of a deselected size or color without updating them', () => {
    const form = withStocks(sparse, { 'Camel:::M': 9 }, { selectedColors: ['Black'] });
    expect(diffVariants(sparse, form)).toEqual({ create: [], update: [], delete: ['2', '3'] });
  });

  it('treats a cleared stock of an existing variant as 0', () => {
    expect(diffVariants(sparse, edited(sparse, { sizeStocks: { 'Camel:::M': 4, 'Camel:::XL': 0 } })).update).toEqual([
      { id: '1', stock: 0, expectedStock: 3 },
    ]);
  });

  it('does not touch duplicates of one combination until its stock is edited', () => {
    const twins = product([['1', 'Black', 'M', 3], ['2', 'Black', 'M', 8]]);
    expect(diffVariants(twins, toFormState(twins)).update).toEqual([]);
    expect(diffVariants(twins, withStocks(twins, { 'Black:::M': 9 })).update).toEqual([
      { id: '2', stock: 9, expectedStock: 8 },
    ]);
  });
});

describe('buildUpdate', () => {
  it('sends nothing for an untouched product, and only the fields that changed otherwise', () => {
    expect(buildUpdate(sparse, toFormState(sparse))).toEqual({});
    expect(buildUpdate(sparse, edited(sparse, { description: ' ', imageUrls: ['a.jpg', 'blob:b'] }))).toEqual({
      description: '',
      images: ['a.jpg', 'blob:b'],
    });
  });

  it('sends a price only when it was typed', () => {
    const mixed = product([['1', 'Black', 'M', 1, 100], ['2', 'Black', 'L', 1, 120]]);
    expect(buildUpdate(mixed, edited(mixed, { name: 'New' }))).toEqual({ name: 'New' });
    expect(buildUpdate(mixed, edited(mixed, { price: '100' }))).toEqual({ price: 100 });
    expect(buildUpdate(sparse, edited(sparse, { price: '99,50' }))).toEqual({ price: 99.5 });
  });

  it('includes variant changes', () => {
    expect(buildUpdate(sparse, edited(sparse, { selectedSizes: ['M'] }))).toEqual({
      variants: { create: [], update: [], delete: ['3'] },
    });
  });
});

describe('needsPrice', () => {
  const mixed = product([['1', 'Black', 'M', 1, 100], ['2', 'Black', 'L', 1, 120]]);
  const newSize = { size: 'S', color: 'Black', stock: 1 };

  it.each([
    ['new variants join variants with different prices', { create: [newSize], update: [], delete: [] }, true],
    ['nothing is added', { create: [], update: [], delete: ['1'] }, false],
    ['the variants that stay share a price', { create: [newSize], update: [], delete: ['2'] }, false],
    ['no variant stays to take a price from', { create: [newSize], update: [], delete: ['1', '2'] }, true],
  ])('when %s', (_, changes, expected) => {
    expect(needsPrice(mixed, changes)).toBe(expected);
  });
});

describe('isValidPrice', () => {
  it.each([['100', true], [' 99,5 ', true], ['99.99', true], ['', false], ['0', false], ['-5', false], ['1.999', false], ['12 грн', false]])(
    '%j is %s',
    (price, valid) => expect(isValidPrice(price)).toBe(valid),
  );
});
