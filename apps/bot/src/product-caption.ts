import { brandOf } from '@shop-ai/database';

export interface CaptionProduct {
  name: string;
  brand: string | null;
  description: string | null;
  category: { name: string } | null;
  variants: { size: string; price: number | { toString(): string } }[];
}

/** Escapes Markdown control characters in text an admin typed, so it cannot break a formatted message. */
export const plainMarkdown = (value: string) => value.replace(/([*_`\[])/g, '\\$1');

/** Caption of the product card: name, brand, category, sizes and the lowest price. */
export function productCaption(product: CaptionProduct): string {
  const brand = brandOf(product);
  const minPrice = product.variants.length > 0
    ? Math.min(...product.variants.map((v) => Number(v.price)))
    : 0;
  const allSizes = Array.from(new Set(product.variants.map((v) => v.size))).join(', ');

  let caption = `🛍 **${product.name}**\n`;
  if (brand) caption += `🏷️ Бренд: **${brand}**\n`;
  caption += `📂 Категорія: **${product.category?.name || 'Загальне'}**\n`;
  caption += `📏 Доступні розміри: **${allSizes || 'One size'}**\n`;
  caption += `💰 Ціна: **${minPrice} ₴**\n\n`;
  caption += `🎨 **Оберіть колір для замовлення:**`;
  return caption;
}
