import { CaptionProduct, descriptionOf, productCaption } from '../src/product-caption';

const product = (overrides: Partial<CaptionProduct> = {}): CaptionProduct => ({
  name: 'Hoodie',
  brand: 'Acme',
  description: null,
  category: { name: 'Одяг' },
  variants: [
    { size: 'M', price: 900 },
    { size: 'L', price: 800 },
  ],
  ...overrides,
});

const head = [
  '🛍 **Hoodie**',
  '🏷️ Бренд: **Acme**',
  '📂 Категорія: **Одяг**',
  '📏 Доступні розміри: **M, L**',
  '💰 Ціна: **800 ₴**',
  '',
  '',
].join('\n');
const footer = '🎨 **Оберіть колір для замовлення:**';
const withDescription = (text: string) => `${head}${text}\n\n${footer}`;
const descriptionPart = (caption: string) => caption.slice(head.length, -`\n\n${footer}`.length);

describe('productCaption', () => {
  it.each([null, '', '  \n '])('keeps the caption as before for the description %p', (description) => {
    expect(productCaption(product({ description }))).toBe(head + footer);
  });

  it('shows the description after the price', () => {
    expect(productCaption(product({ description: ' Теплий худі.\nБавовна. ' }))).toBe(
      withDescription('Теплий худі.\nБавовна.'),
    );
  });

  it('escapes Markdown control characters', () => {
    expect(productCaption(product({ description: 'a*b_c`d[e]' }))).toBe(withDescription('a\\*b\\_c\\`d\\[e]'));
  });

  it('truncates a 2000 character description to the 1024 character limit', () => {
    const caption = productCaption(product({ description: 'я'.repeat(2000) }));

    expect(caption).toHaveLength(1024);
    expect(descriptionPart(caption)).toMatch(/^я+…$/);
    expect(caption.endsWith(footer)).toBe(true);
  });

  it.each([
    ['an escape sequence', '_', /^a?(\\_)+…$/],
    ['a surrogate pair', '🧵', /^a?(🧵)+…$/u],
  ])('never cuts %s in half', (_case, char, expected) => {
    for (const prefix of ['', 'a']) {
      const caption = productCaption(product({ description: prefix + char.repeat(1000) }));

      expect(caption.length).toBeLessThanOrEqual(1024);
      expect(caption.length).toBeGreaterThanOrEqual(1023);
      expect(descriptionPart(caption)).toMatch(expected);
    }
  });

  it('keeps "Brand: ..." text in the description of a branded product', () => {
    expect(productCaption(product({ description: 'Brand: Zeta\nSoft cotton.' }))).toBe(
      withDescription('Brand: Zeta\nSoft cotton.'),
    );
  });

  it('does not repeat the legacy brand line in the description', () => {
    const legacy = product({ brand: null, description: 'Brand: Acme\nSoft cotton.' });

    expect(productCaption(legacy)).toBe(withDescription('Soft cotton.'));
  });

  it('shows no description when it holds only the legacy brand line', () => {
    expect(productCaption(product({ brand: null, description: 'Brand: Acme' }))).toBe(head + footer);
  });
});

describe('descriptionOf', () => {
  it.each(['Acme', ''])('keeps "Brand: ..." text when the brand is %p', (brand) => {
    expect(descriptionOf(product({ brand, description: 'Brand: Zeta\nSoft cotton.' }))).toBe(
      'Brand: Zeta\nSoft cotton.',
    );
  });
});
