import { prisma } from '@shop-ai/database';
import { searchProducts } from '../src/assistant/search';

type Variant = [color: string, size: string, price: number, stock: number];

let serial = 0;

async function addProduct(
  category: string,
  name: string,
  variants: Variant[],
  extra: { brand?: string; description?: string } = {},
) {
  const slug = category.toLowerCase();
  const id = ++serial;
  await prisma.product.create({
    data: {
      name,
      slug: `p-${id}`,
      ...extra,
      category: { connectOrCreate: { where: { slug }, create: { name: category, slug } } },
      variants: {
        create: variants.map(([color, size, price, stock], i) => ({
          sku: `sku-${id}-${i}`,
          color,
          size,
          price,
          stock,
        })),
      },
    },
  });
}

async function clearCatalog() {
  await prisma.product.deleteMany();
  await prisma.category.deleteMany();
}

async function seedCatalog() {
  await addProduct('Footwear', 'Кросівки Nike Air', [['Black', '42', 3500, 5], ['White', '43', 3600, 0]], {
    brand: 'Nike',
  });
  await addProduct('Footwear', 'Черевики Classic', [['Brown', '42', 5200, 2]], {
    description: 'Шкіряні.\nBrand: Timberland',
  });
  await addProduct('Outerwear', 'Куртка пуховик Urban', [['Black', 'M', 3800, 3], ['Black', 'L', 4500, 1]]);
  await addProduct('Outerwear', 'Куртка вітровка', [['Black', 'S', 2500, 0]]);
  await addProduct('Outerwear', 'Парка Winter', [['Olive', 'L', 3900, 2]]);
  await addProduct('Trousers', 'Джинси Slim', [['Black', '32', 1500, 4], ['Blue', '34', 1600, 2]]);
  await addProduct('Trousers', 'Штани карго', [['Black', 'M', 1200, 3]]);
  await addProduct('Shirts', 'Футболка Basic', [['White', 'L', 500, 10]]);
  await addProduct('Shirts', 'Сорочка Oxford', [['White', 'L', 900, 2]]);
  await addProduct('Knitwear', 'Светр Merino', [['Grey', 'M', 2000, 1]]);
  await addProduct('Headwear', 'Кепка Sport', [['Wite', 'One size', 400, 5]]);
}

async function search(question: string) {
  const { exact, products } = await searchProducts(question);
  return { exact, names: products.map((p) => p.name) };
}

beforeEach(async () => {
  await clearCatalog();
  await seedCatalog();
});
afterAll(async () => {
  await clearCatalog();
  await prisma.$disconnect();
});

describe('searchProducts', () => {
  it.each([
    ['чорна куртка до 4000', ['Куртка пуховик Urban', 'Куртка вітровка']],
    ['кросівки 42 розмір', ['Кросівки Nike Air']],
    ['есть черные джинсы', ['Джинси Slim']],
    ['футболка біла L', ['Футболка Basic']],
    ['що є в наявності з взуття', ['Кросівки Nike Air', 'Черевики Classic']],
    ['що є в наявності з курток', ['Куртка пуховик Urban', 'Парка Winter']],
    ['кроссовки с белой подошвой', ['Кросівки Nike Air']],
    ['біла кепка', ['Кепка Sport']],
    ['timberland', ['Черевики Classic']],
    ['парка', ['Парка Winter']],
    ['grey', ['Светр Merino']],
  ])('finds exact matches for "%s"', async (question, names) => {
    expect(await search(question)).toEqual({ exact: true, names });
  });

  it.each(['привіт', 'яка погода', 'скільки коштує доставка', 'дякую!', ''])(
    'returns no products for "%s"',
    async (question) => {
      expect(await search(question)).toEqual({ exact: false, names: [] });
    },
  );

  it('requires colour and size in one variant and marks the nearest ones', async () => {
    await clearCatalog();
    await addProduct('Shirts', 'Футболка Duo', [['Black', 'S', 500, 1], ['White', 'M', 500, 1]]);

    expect(await search('чорна M')).toEqual({ exact: false, names: ['Футболка Duo'] });
  });

  it('requires price and stock in the same variant', async () => {
    expect(await search('куртка L до 4000')).toEqual({ exact: true, names: ['Парка Winter'] });
    expect((await search('чорна вітровка в наявності')).exact).toBe(false);
  });

  it('offers the named product when the asked size is absent', async () => {
    expect(await search('кросівки 46 розмір')).toEqual({ exact: false, names: ['Кросівки Nike Air'] });
  });

  it('offers the whole category when no name matches', async () => {
    expect(await search('туфлі')).toEqual({ exact: false, names: ['Кросівки Nike Air', 'Черевики Classic'] });
  });

  it('is not exact when an asked Latin brand is not in the shop', async () => {
    expect(await search('кросівки adidas')).toEqual({ exact: false, names: ['Кросівки Nike Air'] });
  });

  it.each([
    ['кросівки timberland', ['Кросівки Nike Air', 'Черевики Classic']],
    ['кросівки sport', ['Кросівки Nike Air', 'Кепка Sport']],
    ['черевики winter', ['Черевики Classic', 'Парка Winter']],
  ])('returns the asked kind, then the product a word of "%s" names', async (question, names) => {
    expect(await search(question)).toEqual({ exact: false, names });
  });

  it('keeps the asked kind when its words only meet on a product outside it', async () => {
    await addProduct('Outerwear', 'Куртка Nike', [['Black', 'M', 3000, 1]]);
    await addProduct('Outerwear', 'Куртка Air', [['Black', 'M', 3000, 1]]);

    expect(await search('куртка nike air')).toEqual({ exact: false, names: ['Куртка Air', 'Куртка Nike'] });
  });

  it.each(['бомбер і парка', 'чим відрізняється бомбер від парки'])('returns both items of "%s"', async (question) => {
    await addProduct('Outerwear', 'Бомбер Alpha', [['Black', 'M', 3000, 1]]);

    expect(await search(question)).toEqual({ exact: false, names: ['Парка Winter', 'Бомбер Alpha'] });
  });

  it('keeps room for the second set when the asked kind fills the limit', async () => {
    for (let i = 0; i < 10; i++) await addProduct('Footwear', `Кросівки ${i}`, [['Black', '42', 1000, 1]]);

    const { names } = await search('кросівки sport');

    expect(names).toHaveLength(8);
    expect(names[7]).toBe('Кепка Sport');
  });

  it.each(['сумка до 1500', 'є червона сукня?', 'платье до 1000', 'ремінь', 'аксесуари чорні'])(
    'finds nothing for "%s" while the shop has no such category',
    async (question) => {
      expect(await search(question)).toEqual({ exact: false, names: [] });
    },
  );

  it('is not exact when one of the asked kinds has no products', async () => {
    const result = await search('джинси і сумка');

    expect(result).toEqual({ exact: false, names: ['Джинси Slim'] });
  });

  it('finds the products of the stored category by a Ukrainian or Russian word', async () => {
    await addProduct('Dresses', 'Vesna', [['Red', 'M', 1400, 1]]);
    await addProduct('Bags', 'Tote', [['Black', 'One size', 900, 1]]);

    expect(await search('є червона сукня?')).toEqual({ exact: true, names: ['Vesna'] });
    expect(await search('сумка до 1500')).toEqual({ exact: true, names: ['Tote'] });
  });

  it('does not ask for a belt that only describes the thing', async () => {
    expect(await search('парка з поясом')).toEqual({ exact: true, names: ['Парка Winter'] });
  });

  it.each([
    ['є плаття?', 'Плаття', 'Vesna'],
    ['платья', 'Плаття', 'Vesna'],
    ['ремінь', 'Пояси', 'Classic'],
    ['є сукня?', 'Other', 'Сукня Vesna'],
    ['пояс', 'Other', 'Шкіряний ремінь'],
    ['сумку', 'Other', 'Сумка на ремені'],
    ['аксессуары', 'Other', 'Аксесуар для волосся'],
  ])('finds "%s" by name in category "%s" while its own categories are empty', async (question, category, name) => {
    await addProduct(category, name, [['Black', 'M', 700, 1]]);

    expect(await search(question)).toEqual({ exact: true, names: [name] });
  });

  it.each([
    ['ремінь', 'Куртка з поясом'],
    ['ремінь', 'Сумка на ремені'],
    ['пояс', 'Поясна сумка'],
  ])('does not take "%s" from the name "%s"', async (question, name) => {
    await addProduct('Other', name, [['Black', 'M', 700, 1]]);

    expect(await search(question)).toEqual({ exact: false, names: [] });
  });

  it('does not look at names while a category of the kind has products', async () => {
    await addProduct('Bags', 'Tote', [['Black', 'M', 900, 1]]);
    await addProduct('Other', 'Сумка стара', [['Black', 'M', 700, 1]]);

    expect(await search('сумка')).toEqual({ exact: true, names: ['Tote'] });
  });

  it.each([
    ['спідниця червона', ['спідниця']],
    ['спідниця чорна', ['спідниця']],
    ['спідниця M', ['спідниця']],
    ['подарунок хлопцю до 1000 грн', ['подарунок', 'хлопцю']],
  ])('is not exact when nothing of "%s" names a product of the shop', async (question, unmatched) => {
    const result = await searchProducts(question);

    expect({ exact: result.exact, unmatched: result.unmatched }).toEqual({ exact: false, unmatched });
  });

  it.each([
    ['чорна M', []],
    ['куртка с капюшоном', ['капюшоном']],
  ])('stays exact for "%s"', async (question, unmatched) => {
    const result = await searchProducts(question);

    expect(result.products.length).toBeGreaterThan(0);
    expect({ exact: result.exact, unmatched: result.unmatched }).toEqual({ exact: true, unmatched });
  });

  it.each([
    ['сорочка і футболка', ['Сорочка Oxford', 'Футболка Basic']],
    ['куртка і худі', ['Куртка вітровка', 'Куртка пуховик Urban', 'Парка Winter']],
  ])('keeps every item of "%s"', async (question, names) => {
    expect((await search(question)).names).toEqual(expect.arrayContaining(names));
  });

  it('returns both kinds of a question about two things', async () => {
    expect((await search('джинси і кепка')).names).toEqual(['Джинси Slim', 'Кепка Sport']);
  });

  it.each([
    ['джинси slim і кепка', ['Джинси Slim', 'Кепка Sport']],
    ['кросівки nike і кепка', ['Кепка Sport', 'Кросівки Nike Air']],
  ])('narrows only the kind a word of "%s" belongs to', async (question, names) => {
    expect(await search(question)).toEqual({ exact: true, names });
  });

  it('narrows each asked kind by its own word', async () => {
    await addProduct('Outerwear', 'Куртка Nike', [['Black', 'M', 3000, 1]]);
    await addProduct('Trousers', 'Штани Air', [['Black', 'M', 1300, 1]]);

    expect(await search('куртка nike і штани air')).toEqual({ exact: true, names: ['Куртка Nike', 'Штани Air'] });
  });

  it('does not let the limit cut an asked kind off', async () => {
    for (let i = 0; i < 10; i++) await addProduct('Trousers', `Джинси ${i}`, [['Black', '32', 1500, 1]]);

    const { names } = await search('джинси і кепка');

    expect(names).toHaveLength(8);
    expect(names[7]).toBe('Кепка Sport');
  });

  it('matches colours and categories the dictionary does not know', async () => {
    await addProduct('Аксесуари', 'Ремінь', [['Mustard', 'One size', 300, 1]]);

    expect(await search('mustard')).toEqual({ exact: true, names: ['Ремінь'] });
    expect(await search('аксесуари')).toEqual({ exact: true, names: ['Ремінь'] });
  });

  it('returns at most 8 products, in stock first, in a stable order', async () => {
    for (let i = 0; i < 10; i++) {
      await addProduct('Headwear', `Кепка ${i}`, [['Black', 'One size', 400, i < 3 ? 0 : 1]]);
    }

    const { names } = await search('чорна кепка');

    expect(names).toEqual([3, 4, 5, 6, 7, 8, 9, 0].map((i) => `Кепка ${i}`));
  });

  it('returns plain data with the legacy brand taken out of the description', async () => {
    const [product] = (await searchProducts('черевики')).products;

    expect(product).toEqual({
      id: expect.any(String),
      name: 'Черевики Classic',
      category: 'Footwear',
      brand: 'Timberland',
      description: 'Шкіряні.',
      variants: [{ color: 'Brown', size: '42', price: 5200, stock: 2 }],
    });
  });

  it('treats quotes and SQL in a question as text', async () => {
    await expect(searchProducts("кросівки'; DROP TABLE products; --")).resolves.toBeDefined();
    expect(await prisma.product.count()).toBeGreaterThan(0);
  });
});
