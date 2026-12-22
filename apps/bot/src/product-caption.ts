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

/** Telegram's limit for a photo caption, in UTF-16 units; counting the raw Markdown stays on the safe side. */
const CAPTION_LIMIT = 1024;

/** Description without the legacy "Brand: X" text, which `brandOf` shows as the brand while the column is `null`. */
export function descriptionOf(product: CaptionProduct): string {
  const description = product.description ?? '';
  return (product.brand === null ? description.replace(/Brand:.*/i, '') : description).trim();
}

/** Escaped text of at most `limit` units, cut between code points so no escape or surrogate pair is split. */
function escapedWithin(text: string, limit: number): string {
  const escaped = plainMarkdown(text);
  if (escaped.length <= limit) return escaped;

  let cut = '';
  for (const char of text) {
    const next = plainMarkdown(char);
    if (cut.length + next.length + '…'.length > limit) break;
    cut += next;
  }
  return cut ? `${cut}…` : '';
}

/** Caption of the product card: name, brand, category, sizes, the lowest price and the description. */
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
  const footer = `🎨 **Оберіть колір для замовлення:**`;

  const room = CAPTION_LIMIT - caption.length - footer.length - '\n\n'.length;
  const description = escapedWithin(descriptionOf(product), room);
  if (description) caption += `${description}\n\n`;

  return caption + footer;
}
