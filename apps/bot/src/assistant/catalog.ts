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
      variants: { orderBy: { createdAt: 'asc' }, select: { size: true, price: true, stock: true } },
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
        sizesInStock: [
          ...new Set(product.variants.filter((variant) => variant.stock > 0).map((variant) => variant.size)),
        ],
      };
    });
}
