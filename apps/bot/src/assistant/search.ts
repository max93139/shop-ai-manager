import { brandOf, prisma } from '@shop-ai/database';
import type { Prisma } from '@shop-ai/database';
import { descriptionOf } from '../product-caption';
import { ATTRIBUTE_PREPOSITIONS, WHOLE_CATEGORY_WORDS } from './dictionary';
import { normalize } from '@shop-ai/types';
import { ProductKind, ProductQuery, parseQuery } from './query';

const MAX_PRODUCTS = 8;
/** Places kept for products named outside the asked kinds when both sets are long. */
const OUTSIDE_PLACES = 4;
/** Lowest pg_trgm word similarity between a customer's word and a product's name or brand. */
const NAME_THRESHOLD = 0.5;

export interface FoundProduct {
  id: string;
  name: string;
  category: string;
  brand: string;
  description: string;
  variants: { color: string; size: string; price: number; stock: number }[];
}

export interface SearchResult {
  /** False when the products only come close to what was asked, or when there are none. */
  exact: boolean;
  products: FoundProduct[];
  /** Words of the question that matched nothing in the dictionary or the catalogue. */
  unmatched: string[];
}

/** One condition on a variant, as a database filter and as a check of a loaded variant. */
interface Condition {
  where: Prisma.ProductVariantWhereInput;
  holds: (variant: FoundProduct['variants'][number]) => boolean;
}

/** Ids of products whose name or brand, including the legacy "Brand: X" one, is close to any of the forms. */
async function idsByName(forms: string[]): Promise<string[]> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT p.id FROM products p
    WHERE EXISTS (
      SELECT 1 FROM unnest(${forms}::text[]) AS f(form)
      WHERE word_similarity(
        f.form,
        concat_ws(' ', p.name, coalesce(p.brand, substring(p.description from '(?i)brand:\\s*([^\\n\\r]+)')))
      ) >= ${NAME_THRESHOLD}
    )`;
  return rows.map((row) => row.id);
}

const categoryIn = (names: string[]): Prisma.ProductWhereInput => ({
  category: { name: { in: names, mode: 'insensitive' } },
});

/** Moves words that are exactly a category or colour of the database into the query's criteria. */
async function useDatabaseValues(query: ProductQuery): Promise<void> {
  if (query.words.length === 0) return;
  const [categories, colors] = await Promise.all([
    prisma.category.findMany({ select: { name: true } }),
    prisma.productVariant.findMany({ distinct: ['color'], select: { color: true } }),
  ]);
  const categoryNames = new Set(categories.map((c) => c.name.toLowerCase()));
  const colorNames = new Set(colors.map((v) => v.color.toLowerCase()));

  query.words = query.words.filter((word) => {
    if (categoryNames.has(word)) query.kinds.push({ categories: [word], names: [] });
    else if (colorNames.has(word)) query.colors.push(word);
    else return true;
    return false;
  });
}

/** Ids of products whose own name or category name has the word, other than as an attribute. */
async function idsCalled(word: RegExp): Promise<string[]> {
  const called = (name: string) =>
    normalize(name)
      .replace(/ё/g, 'е')
      .split(' ')
      .some((token, i, tokens) => word.test(token) && !ATTRIBUTE_PREPOSITIONS.has(tokens[i - 1]));
  const products = await prisma.product.findMany({
    select: { id: true, name: true, category: { select: { name: true } } },
  });
  return products.filter((p) => called(p.name) || called(p.category.name)).map((p) => p.id);
}

/** Ids of one asked thing; `loose` when the whole category stands in for its name, or the shop has none of it. */
async function kindScope({ categories, names }: ProductKind) {
  const idsOf = async (where: Prisma.ProductWhereInput) =>
    (await prisma.product.findMany({ where, select: { id: true } })).map((product) => product.id);

  if (names.length === 0) {
    let ids = await idsOf(categoryIn(categories));
    const word = WHOLE_CATEGORY_WORDS.get(categories[0]);
    if (ids.length === 0 && word) ids = await idsCalled(word);
    return { ids, loose: ids.length === 0 };
  }

  const named = await idsOf({ ...categoryIn(categories), id: { in: await idsByName(names) } });
  if (named.length > 0) return { ids: named, loose: false };
  return { ids: await idsOf(categoryIn(categories)), loose: true };
}

/** Products that all the words name; when there is none, those any of them names, which is `loose`. */
function meet(matches: string[][]) {
  const all = matches.reduce((met, next) => met.filter((id) => next.includes(id)));
  return all.length > 0 ? { ids: all, loose: false } : { ids: [...new Set(matches.flat())], loose: true };
}

/**
 * Products the question is about, before colour, size, price and stock: `filters` for what was asked, `kinds`
 * with the ids of each asked thing and `outside` for products that words name beyond the asked kinds.
 */
async function scopeOf(query: ProductQuery) {
  const kinds = (await Promise.all(query.kinds.map(kindScope))).map((kind) => ({
    ...kind,
    matches: [] as string[][],
  }));
  let loose = kinds.some((kind) => kind.loose);

  const matches: string[][] = [];
  const outside = new Set<string>();
  const unmatched: string[] = [];
  for (const word of new Set(query.words)) {
    const ids = await idsByName([word]);
    if (ids.length === 0) {
      unmatched.push(word);
      // An unknown Latin word is most likely a brand or model the shop does not carry.
      if (/^[a-z]+$/.test(word)) loose = true;
    } else if (kinds.length === 0) {
      matches.push(ids);
    } else {
      // A word narrows only the kinds it names a product of; the other kinds stay whole.
      let named = false;
      for (const kind of kinds) {
        const inside = kind.ids.filter((id) => ids.includes(id));
        if (inside.length === 0) continue;
        kind.matches.push(inside);
        named = true;
      }
      if (!named) ids.forEach((id) => outside.add(id));
    }
  }

  for (const kind of kinds) {
    if (kind.matches.length === 0) continue;
    const met = meet(kind.matches);
    kind.ids = met.ids;
    loose ||= met.loose;
  }
  const filters: Prisma.ProductWhereInput[] = kinds.length
    ? [{ id: { in: [...new Set(kinds.flatMap((kind) => kind.ids))] } }]
    : [];
  if (matches.length > 0) {
    const met = meet(matches);
    filters.push({ id: { in: met.ids } });
    loose ||= met.loose;
  }
  if (outside.size > 0) loose = true;
  // Colour, size or price alone must not pass for an answer about a thing the shop could not identify.
  if (kinds.length === 0 && matches.length === 0 && unmatched.length > 0) loose = true;

  return { filters, kinds: kinds.map((kind) => new Set(kind.ids)), outside: [...outside], loose, unmatched };
}

function conditionsOf({ colors, sizes, minPrice, maxPrice, inStock }: ProductQuery): Condition[] {
  const conditions: Condition[] = [];
  if (colors.length > 0) {
    conditions.push({
      where: { color: { in: colors, mode: 'insensitive' } },
      holds: (v) => colors.includes(v.color.toLowerCase()),
    });
  }
  if (sizes.length > 0) {
    conditions.push({
      where: { size: { in: sizes, mode: 'insensitive' } },
      holds: (v) => sizes.includes(v.size.toLowerCase()),
    });
  }
  if (minPrice !== undefined || maxPrice !== undefined) {
    conditions.push({
      where: { price: { gte: minPrice, lte: maxPrice } },
      holds: (v) => v.price >= (minPrice ?? 0) && v.price <= (maxPrice ?? Infinity),
    });
  }
  if (inStock) conditions.push({ where: { stock: { gt: 0 } }, holds: (v) => v.stock > 0 });
  return conditions;
}

async function load(where: Prisma.ProductWhereInput): Promise<FoundProduct[]> {
  const products = await prisma.product.findMany({
    where,
    include: { category: true, variants: { orderBy: [{ color: 'asc' }, { size: 'asc' }, { sku: 'asc' }] } },
  });
  return products.map((product) => ({
    id: product.id,
    name: product.name,
    category: product.category.name,
    brand: brandOf(product),
    description: descriptionOf(product),
    variants: product.variants.map(({ color, size, price, stock }) => ({ color, size, price: Number(price), stock })),
  }));
}

/** Closest first: most conditions met by one variant, then in stock, then by name. */
function ranked(products: FoundProduct[], conditions: Condition[]): FoundProduct[] {
  const rank = (product: FoundProduct) =>
    Math.max(
      0,
      ...product.variants.map((v) => conditions.filter((c) => c.holds(v)).length * 2 + (v.stock > 0 ? 1 : 0)),
    );
  return products
    .map((product) => ({ product, rank: rank(product) }))
    .sort(
      (a, b) =>
        b.rank - a.rank ||
        a.product.name.localeCompare(b.product.name, 'uk') ||
        a.product.id.localeCompare(b.product.id),
    )
    .map(({ product }) => product);
}

/** The first `limit` products in their order, with a place kept for every asked kind among them. */
function withinLimit(products: FoundProduct[], kinds: Set<string>[], limit: number): FoundProduct[] {
  const kept = new Set<FoundProduct>();
  for (const kind of kinds) {
    if (kept.size === limit) break;
    if ([...kept].some((product) => kind.has(product.id))) continue;
    const best = products.find((product) => kind.has(product.id));
    if (best) kept.add(best);
  }
  for (const product of products) {
    if (kept.size === limit) break;
    kept.add(product);
  }
  return products.filter((product) => kept.has(product));
}

/** Products of the scope that meet the conditions in one variant; when none does, the closest ones. */
async function pick(filters: Prisma.ProductWhereInput[], conditions: Condition[]) {
  const oneVariant: Prisma.ProductWhereInput = conditions.length
    ? { variants: { some: { AND: conditions.map((c) => c.where) } } }
    : {};
  const found = await load({ AND: [...filters, oneVariant] });
  if (found.length > 0) return { met: true, products: ranked(found, conditions) };

  // Without a named product, "close" means meeting at least one condition; stock alone says nothing about it.
  const nearest = filters.length
    ? { AND: filters }
    : { variants: { some: { OR: conditions.filter((c) => !('stock' in c.where)).map((c) => c.where) } } };
  return { met: false, products: ranked(await load(nearest), conditions) };
}

/**
 * Products for a customer's question. Colour, size, price and stock must hold for one variant; when nothing
 * does, the closest products of the same scope are returned as not exact. Products named outside the asked kinds
 * follow them. A question that names nothing about a product gets none.
 */
export async function searchProducts(question: string): Promise<SearchResult> {
  const query = parseQuery(question);
  await useDatabaseValues(query);

  const { filters, kinds, outside, loose, unmatched } = await scopeOf(query);
  const conditions = conditionsOf(query);
  if (filters.length === 0 && conditions.length === 0) return { exact: false, products: [], unmatched };

  const asked = await pick(filters, conditions);
  const others = outside.length ? (await pick([{ id: { in: outside } }], conditions)).products : [];
  const room = Math.max(MAX_PRODUCTS - others.length, MAX_PRODUCTS - OUTSIDE_PLACES);
  const products = [...withinLimit(asked.products, kinds, room), ...others].slice(0, MAX_PRODUCTS);
  return { exact: asked.met && !loose, products, unmatched };
}
