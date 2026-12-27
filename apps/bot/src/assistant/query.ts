import { ATTRIBUTE_PREPOSITIONS, COLOURS, KINDS, STOP_WORDS, WHOLE_CATEGORY_WORDS } from './dictionary';
import { normalize } from '@shop-ai/types';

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
const THOUSANDS = /^(тис|тыс)(яч\p{L}*)?$/u;
const MAX_WORDS = new Set(['до', 'дешевше', 'дешевле', 'менше', 'меньше', 'менее', 'максимум']);
const MIN_WORDS = new Set(['від', 'от', 'дорожче', 'дороже', 'більше', 'больше', 'более', 'мінімум', 'минимум']);
/** Words that may stand between a comparison and its number: "дешевше за", "дороже чем". */
const COMPARISON_LINKS = new Set(['за', 'ніж', 'чем']);
/** Below this a number without a currency is never a price here; it can only be a shoe or trouser size. */
const LOWEST_BARE_PRICE = 100;

const isNumberSize = (n: number) => (n >= 30 && n <= 36) || (n >= 40 && n <= 46);

function prepare(text: string): string {
  return normalize(
    text
      .toLowerCase()
      // A listing comma separates two items like "і"; the one in "дешевше, ніж" does not.
      .replace(/,(?!\d|\s*(?:ніж|чем))/g, ' і ')
      .replace(/ё/g, 'е')
      .replace(/₴/g, ' грн ')
      .replace(/(?<!\d)(\d{1,3})[ \u00a0](?=000(?!\d)|500(?!\d))/g, '$1')
      .replace(/(\d{3,})\s*[-–—]\s*(\d{3,})/g, 'від $1 до $2')
      .replace(/\bt[- ]?shirts?\b/g, 'футболка'),
  );
}

function boundBefore(tokens: string[], i: number): 'min' | 'max' | undefined {
  const at = COMPARISON_LINKS.has(tokens[i - 1]) ? i - 2 : i - 1;
  const word = tokens[at];
  const bound = MAX_WORDS.has(word) ? 'max' : MIN_WORDS.has(word) ? 'min' : undefined;
  if (!bound || tokens[at - 1] !== 'не') return bound;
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

  const kinds: { at: number; kind: ProductKind }[] = [];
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
    if (kind) {
      // After a preposition such a word describes the thing named before it; with none named it asks for itself.
      const described = kinds.length > 0 || query.words.length > 0;
      if (described && WHOLE_CATEGORY_WORDS.has(kind.categories[0]) && ATTRIBUTE_PREPOSITIONS.has(tokens[i - 1])) return;
      return void kinds.push({ at: i, kind: { categories: kind.categories, names: kind.names } });
    }

    if (token.length >= 3 && !STOP_WORDS.has(token) && !CURRENCY.test(token) && !MAX_WORDS.has(token) && !MIN_WORDS.has(token) && !THOUSANDS.test(token) && !SIZE_WORD.test(token)) {
      query.words.push(token);
    }
  });

  // A general word right next to a specific one of its category names the same item: "куртка пуховик".
  query.kinds = kinds
    .filter(
      ({ at, kind }) =>
        kind.names.length > 0 ||
        !kinds.some(
          (other) =>
            Math.abs(other.at - at) === 1 &&
            other.kind.names.length > 0 &&
            other.kind.categories.some((c) => kind.categories.includes(c)),
        ),
    )
    .map(({ kind }) => kind);
  query.colors = [...new Set(query.colors)];
  query.sizes = [...new Set(query.sizes)];
  return query;
}
