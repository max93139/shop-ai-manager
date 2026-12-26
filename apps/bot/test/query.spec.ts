import { parseQuery } from '../src/assistant/query';

const kind = (category: string | string[], ...names: string[]) => ({
  categories: ([] as string[]).concat(category),
  names,
});

describe('parseQuery: products', () => {
  it('reads colour, category and a maximum price', () => {
    expect(parseQuery('чорна куртка до 4000')).toMatchObject({
      colors: ['black'],
      kinds: [kind('Outerwear')],
      maxPrice: 4000,
      sizes: [],
    });
  });

  it.each([
    ['кросівки', 'Footwear', 'кросівки'],
    ['кроссовки', 'Footwear', 'кроссовки'],
    ['черевики', 'Footwear', 'черевики'],
    ['джинсы', 'Trousers', 'джинси'],
    ['кепку', 'Headwear', 'кепка'],
    ['светр', 'Knitwear', 'светр'],
  ])('narrows "%s" by product name inside %s', (text, category, name) => {
    const [found] = parseQuery(text).kinds;
    expect(found.categories).toContain(category);
    expect(found.names).toContain(name);
  });

  it('lets a specific word override the general word of its category', () => {
    const { kinds } = parseQuery('штани джинси');
    expect(kinds).toHaveLength(1);
    expect(kinds[0].names).toContain('джинси');
  });

  it.each([
    ['сорочка і футболка', 'Shirts'],
    ['сорочка, футболка', 'Shirts'],
    ['куртка і худі', 'Outerwear'],
    ['куртка или худи', 'Outerwear'],
  ])('keeps both items of "%s"', (text, category) => {
    const { kinds } = parseQuery(text);
    expect(kinds).toHaveLength(2);
    expect(kinds).toContainEqual(kind(category));
  });

  it('takes "куртка пуховик" for one item', () => {
    expect(parseQuery('куртка пуховик').kinds).toHaveLength(1);
  });

  it('does not take the adjective "джинсова" for jeans', () => {
    expect(parseQuery('джинсова куртка').kinds).toEqual([kind('Outerwear')]);
  });

  it.each([
    ['біла', ['white', 'wite']],
    ['белые', ['white', 'wite']],
    ['темно-синя', ['navy']],
    ['синя', ['blue', 'navy']],
    ['серый', ['grey', 'gray']],
    ['хакі', ['khaki']],
    ['бордова', ['burgundy']],
  ])('reads the colour "%s"', (text, colors) => {
    expect(parseQuery(text).colors).toEqual(colors);
  });

  it.each([
    ['синього', ['blue', 'navy']],
    ['синьої', ['blue', 'navy']],
    ['синьому', ['blue', 'navy']],
    ['синьою', ['blue', 'navy']],
    ['синіми', ['blue', 'navy']],
    ['синюю', ['blue', 'navy']],
    ['синего', ['blue', 'navy']],
    ['темно-синього', ['navy']],
    ['чорного', ['black']],
    ['верблюжие', ['camel']],
  ])('reads the colour of an inflected "%s"', (text, colors) => {
    expect(parseQuery(text).colors).toEqual(colors);
  });

  it.each(['куртка для сина', 'кросівки сину', 'чи є магазин біля метро'])('reads no colour from "%s"', (text) => {
    expect(parseQuery(text).colors).toEqual([]);
  });

  it('does not take "більше" for white', () => {
    expect(parseQuery('більше').colors).toEqual([]);
  });

  it('keeps unknown words for matching against names and brands', () => {
    expect(parseQuery('є кросівки nike?').words).toEqual(['nike']);
  });

  it('has no criteria for small talk', () => {
    expect(parseQuery('привіт')).toEqual({ kinds: [], colors: [], sizes: [], inStock: false, words: [] });
    expect(parseQuery('яка погода')).toMatchObject({ kinds: [], colors: [], sizes: [], inStock: false });
  });
});

describe('parseQuery: sizes', () => {
  it.each([
    ['кросівки 42 розмір', ['42']],
    ['кросівки 42', ['42']],
    ['размер 43', ['43']],
    ['футболка біла L', ['l']],
    ['XXL', ['xxl']],
    ['куртка М', ['m']],
    ['куртка хл', ['xl']],
    ['розмір С', ['s']],
    ['с размер', ['s']],
    ['кепка one size', ['one size']],
  ])('reads "%s"', (text, sizes) => {
    expect(parseQuery(text).sizes).toEqual(sizes);
  });

  it('does not take the Russian preposition "с" for a size', () => {
    expect(parseQuery('кроссовки с белой подошвой').sizes).toEqual([]);
  });
});

describe('parseQuery: dresses, belts, bags and accessories', () => {
  it.each([
    ['Dresses', 'Сукні', 'сукня сукні суконь сукню сукнею платье платья платьев платьем плаття'],
    ['Belts', 'Ремені', 'ремінь ремені ременів ременя ремень ремня ремни ремней пояс пояси поясов'],
    ['Bags', 'Сумки', 'сумка сумки сумок сумку сумкою сумочка'],
    ['Accessories', 'Аксесуари', 'аксесуар аксесуари аксесуарів аксессуар аксессуары'],
  ])('reads the words for %s', (stored, ukrainian, words) => {
    for (const word of words.split(' ')) {
      expect({ word, kinds: parseQuery(word).kinds }).toEqual({ word, kinds: [kind([stored, ukrainian])] });
    }
  });

  it.each([
    'з поясом',
    'із поясом',
    'зі сумкою',
    'с ремнем',
    'со сумкой',
    'на ремені',
    'по пояс',
    'під пояс',
    'до сукні',
    'без пояса',
  ])('ignores "%s", which names an attribute', (phrase) => {
    expect(parseQuery(`парка ${phrase}`)).toMatchObject({ kinds: [kind('Outerwear', 'парка', 'parka')], words: [] });
  });

  it('ignores an attribute of a thing the dictionary does not know', () => {
    expect(parseQuery('спідниця з поясом')).toMatchObject({ kinds: [], words: ['спідниця'] });
  });

  it('ignores an attribute after the Russian "из"', () => {
    expect(parseQuery('куртка из сумки').kinds).toEqual([kind('Outerwear')]);
  });

  it.each([
    ['що є з суконь?', ['Dresses']],
    ['щось з аксесуарів', ['Accessories']],
    ['что есть из сумок', ['Bags']],
    ['до сукні', ['Dresses']],
    ['чорне з суконь', ['Dresses']],
    ['з поясом', ['Belts']],
  ])('asks for the thing in "%s", which names nothing before the preposition', (text, stored) => {
    expect(parseQuery(text).kinds.map((k) => k.categories[0])).toEqual(stored);
  });

  it.each([
    ['ремінь', ['Belts']],
    ['є пояси?', ['Belts']],
    ['сумка і ремінь', ['Bags', 'Belts']],
    ['сумка на ремені', ['Bags']],
    ['сумка з ремнем', ['Bags']],
  ])('asks for the things "%s" names itself', (text, stored) => {
    expect(parseQuery(text).kinds.map((k) => k.categories[0])).toEqual(stored);
  });

  it.each(['сума', 'суми', 'сумніваюсь', 'платити', 'платёж', 'платить', 'пояснення', 'поясница', 'ремонт', 'сукно'])(
    'reads no product from "%s"',
    (word) => {
      expect(parseQuery(word).kinds).toEqual([]);
    },
  );
});

describe('parseQuery: prices', () => {
  it.each([
    ['до 1000', { maxPrice: 1000 }],
    ['дешевше 2000', { maxPrice: 2000 }],
    ['дешевле 2000 грн', { maxPrice: 2000 }],
    ['не дорожче 1500', { maxPrice: 1500 }],
    ['від 500', { minPrice: 500 }],
    ['дороже 3000', { minPrice: 3000 }],
    ['от 500 до 900 грн', { minPrice: 500, maxPrice: 900 }],
    ['500-900 грн', { minPrice: 500, maxPrice: 900 }],
    ['1200₴', { maxPrice: 1200 }],
    ['за 800 гривень', { maxPrice: 800 }],
    ['до 4 000', { maxPrice: 4000 }],
    ['до 2 тисяч', { maxPrice: 2000 }],
    ['до 90 грн', { maxPrice: 90 }],
    ['дешевше за 2000', { maxPrice: 2000 }],
    ['дешевше ніж 2000', { maxPrice: 2000 }],
    ['дешевше, ніж 2000', { maxPrice: 2000 }],
    ['дорожче за 2000 грн', { minPrice: 2000 }],
    ['дорожче ніж 2000 грн', { minPrice: 2000 }],
    ['дороже чем 2000 грн', { minPrice: 2000 }],
    ['не дорожче ніж 2000', { maxPrice: 2000 }],
    ['менше 1000', { maxPrice: 1000 }],
    ['меньше 1000', { maxPrice: 1000 }],
    ['не менее 1000', { minPrice: 1000 }],
    ['больше 2000', { minPrice: 2000 }],
    ['больше 2000 грн', { minPrice: 2000 }],
    ['больше, чем 2000 грн', { minPrice: 2000 }],
    ['не больше 2000', { maxPrice: 2000 }],
  ])('reads "%s"', (text, price) => {
    const query = parseQuery(text);
    expect({ minPrice: query.minPrice, maxPrice: query.maxPrice }).toEqual(price);
    expect(query.sizes).toEqual([]);
  });

  it.each(['до 2 тисяч', 'до 2 тыс грн', 'дешевше ніж 2000', 'дороже чем 2000', 'больше 2000', '42 розмірів', 'без размеров'])(
    'leaves no words to match against names in "%s"',
    (text) => {
      expect(parseQuery(text).words).toEqual([]);
    },
  );

  it('takes "до 42" without a currency for a size, as no product costs that little', () => {
    const query = parseQuery('взуття до 42');
    expect(query.sizes).toEqual(['42']);
    expect(query.maxPrice).toBeUndefined();
  });

  it('ignores a number with no price word that is not a size', () => {
    expect(parseQuery('куртка 2024')).toMatchObject({ sizes: [] });
    expect(parseQuery('куртка 2024').maxPrice).toBeUndefined();
  });

  it.each(['що є в наявності', 'есть в наличии'])('reads stock from "%s"', (text) => {
    expect(parseQuery(text).inStock).toBe(true);
  });
});
