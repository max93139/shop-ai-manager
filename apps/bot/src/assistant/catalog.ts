import { prisma } from '@shop-ai/database';
import type { Offer } from './free-text';
import { MAX_FAQ, type AssistantContext } from './prompt';

/** The enabled FAQ entries, oldest first and no more than the prompt takes, with every category name. */
export async function loadAssistantContext(): Promise<AssistantContext> {
  const [faq, categories] = await Promise.all([
    prisma.faqEntry.findMany({
      where: { enabled: true },
      orderBy: { createdAt: 'asc' },
      take: MAX_FAQ,
      select: { question: true, answer: true },
    }),
    prisma.category.findMany({ orderBy: { name: 'asc' }, select: { name: true } }),
  ]);
  return { faq, categories: categories.map((category) => category.name) };
}

type Stocked = { color: string; size: string; stock: number };

const sizesInStock = (variants: Stocked[]) => [
  ...new Set(variants.filter((variant) => variant.stock > 0).map((variant) => variant.size)),
];

/** Variants of each colour under its first spelling; "Black" and "black" are one colour. */
function byColour<V extends Stocked>(variants: V[]): [string, V[]][] {
  const colours = new Map<string, [string, V[]]>();
  for (const variant of variants) {
    const key = variant.color.toLowerCase();
    const colour = colours.get(key) ?? [variant.color, []];
    colour[1].push(variant);
    colours.set(key, colour);
  }
  return [...colours.values()];
}

/**
 * Price range and the sizes in stock read now, after the model answered; deleted products and those without
 * variants are left out.
 */
export async function loadOffers(ids: string[]): Promise<Offer[]> {
  const products = await prisma.product.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      name: true,
      variants: { orderBy: { createdAt: 'asc' }, select: { color: true, size: true, price: true, stock: true } },
    },
  });
  return products
    .filter((product) => product.variants.length > 0)
    .map((product) => {
      const prices = product.variants.map((variant) => Number(variant.price));
      return {
        id: product.id,
        name: product.name,
        minPrice: Math.min(...prices),
        maxPrice: Math.max(...prices),
        sizesInStock: sizesInStock(product.variants),
        colours: byColour(product.variants).map(([color, variants]) => ({ color, sizesInStock: sizesInStock(variants) })),
      };
    });
}
