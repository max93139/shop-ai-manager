import { COLOURS, KINDS, STOP_WORDS } from './dictionary';
import { normalize } from './normalize';

/** One thing the customer asks for: its categories and, when the word is more specific, names to narrow by. */
export interface ProductKind {
  categories: string[];
  names: string[];
}

export interface ProductQuery {
  kinds: ProductKind[];
  colors: string[];
  sizes: string[];
  minPrice?: number;
  maxPrice?: number;
  inStock: boolean;
  /** Words the dictionary does not know; they may be a name, a brand or a value only the database has. */
  words: string[];
}

const LETTER_SIZES: Record<string, string> = {
  xs: 'xs', s: 's', m: 'm', l: 'l', xl: 'xl', xxl: 'xxl', xxxl: 'xxxl', м: 'm', л: 'l', хл: 'xl', ххл: 'xxl',
};
const SIZE_WORD = /^(розмір|размер)/;
const STOCK_WORD = /^(наявн|налич)/;
const CURRENCY = /^(грн|гривн|гривен|uah|руб)/;
const THOUSANDS = /^(тис|тыс)/;
const MAX_WORDS = new Set(['до', 'дешевше', 'дешевле', 'максимум']);
const MIN_WORDS = new Set(['від', 'от', 'дорожче', 'дороже', 'більше', 'более', 'мінімум', 'минимум']);
/** Below this a number without a currency is never a price here; it can only be a shoe or trouser size. */
const LOWEST_BARE_PRICE = 100;

const isNumberSize = (n: number) => (n >= 30 && n <= 36) || (n >= 40 && n <= 46);

function prepare(text: string): string {
  return normalize(
    text
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/₴/g, ' грн ')
      .replace(/(?<!\d)(\d{1,3})[ \u00a0](?=000(?!\d)|500(?!\d))/g, '$1')
      .replace(/(\d{3,})\s*[-–—]\s*(\d{3,})/g, 'від $1 до $2')
      .replace(/\bt[- ]?shirts?\b/g, 'футболка'),
  );
}

function boundBefore(tokens: string[], i: number): 'min' | 'max' | undefined {
  const word = tokens[i - 1];
  const bound = MAX_WORDS.has(word) ? 'max' : MIN_WORDS.has(word) ? 'min' : undefined;
  if (!bound || tokens[i - 2] !== 'не') return bound;
  return bound === 'max' ? 'min' : 'max';
}

function readNumber(tokens: string[], i: number, query: ProductQuery): void {
  const [, digits, glued] = /^(\d+)(\D*)$/.exec(tokens[i]) ?? [];
  if (!digits || (glued && !CURRENCY.test(glued))) return;

  const thousands = THOUSANDS.test(tokens[i + 1] ?? '');
  const value = Number(digits) * (thousands ? 1000 : 1);
  const currency = Boolean(glued) || CURRENCY.test(tokens[i + (thousands ? 2 : 1)] ?? '');
  const sizeContext = SIZE_WORD.test(tokens[i - 1] ?? '') || SIZE_WORD.test(tokens[i + 1] ?? '');
  const bound = boundBefore(tokens, i);

  if (sizeContext && !currency && isNumberSize(value)) query.sizes.push(String(value));
  else if (bound && (currency || value >= LOWEST_BARE_PRICE)) query[bound === 'min' ? 'minPrice' : 'maxPrice'] = value;
  else if (currency) query.maxPrice = value;
  else if (isNumberSize(value)) query.sizes.push(String(value));
}

/** "с" is also the Russian "with", so it is a size only right next to the word "size". */
function letterSize(tokens: string[], i: number): string | undefined {
  const token = tokens[i];
  if (token !== 'с') return LETTER_SIZES[token];
  const after = SIZE_WORD.test(tokens[i - 1] ?? '');
  const before = /^(розмір|размер)$/.test(tokens[i + 1] ?? '') && !/^\d/.test(tokens[i + 2] ?? '');
  return after || before ? 's' : undefined;
}

/** Product criteria of a customer's question in Ukrainian or Russian. */
export function parseQuery(text: string): ProductQuery {
  const query: ProductQuery = { kinds: [], colors: [], sizes: [], inStock: false, words: [] };

  let prepared = prepare(text);
  const oneSize = /(one size|(універсальн|универсальн)\p{L}*( (розмір|размер)\p{L}*)?)/u;
  if (oneSize.test(prepared)) {
    query.sizes.push('one size');
    prepared = prepared.replace(oneSize, ' ').trim();
  }
  const tokens = prepared.split(/\s+/).filter(Boolean);

  tokens.forEach((token, i) => {
    if (/^\d/.test(token)) return readNumber(tokens, i, query);

    const size = letterSize(tokens, i);
    if (size) return void query.sizes.push(size);
    if (STOCK_WORD.test(token)) return void (query.inStock = true);

    const colour = COLOURS.find((c) => c.pattern.test(token));
    if (colour) {
      const darkBlue = colour.values.includes('navy') && /^темн/.test(tokens[i - 1] ?? '');
      return void query.colors.push(...(darkBlue ? ['navy'] : colour.values));
    }

    const kind = KINDS.find((k) => k.pattern.test(token));
    if (kind) return void query.kinds.push({ categories: kind.categories, names: kind.names });

    if (token.length >= 3 && !STOP_WORDS.has(token) && !CURRENCY.test(token) && !MAX_WORDS.has(token) && !MIN_WORDS.has(token)) {
      query.words.push(token);
    }
  });

  const specific = new Set(query.kinds.filter((k) => k.names.length > 0).flatMap((k) => k.categories));
  query.kinds = query.kinds.filter((k) => k.names.length > 0 || !k.categories.some((c) => specific.has(c)));
  query.colors = [...new Set(query.colors)];
  query.sizes = [...new Set(query.sizes)];
  return query;
}
