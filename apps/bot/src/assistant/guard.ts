/** Longest model text the customer gets; the product list follows it within Telegram's 4096 characters. */
export const ANSWER_LIMIT = 1500;
/** Most products listed under an answer. */
export const MAX_SHOWN = 5;

export interface ModelAnswer {
  inScope: boolean;
  answer: string;
  productIds: string[];
}

/** Why an answer is not sent; logged as is, never with the text. */
export type Rejection = 'link' | 'russian' | 'number';

/** The structured answer, or `null` for anything that does not follow the schema. */
export function parseModelAnswer(text: string): ModelAnswer | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const { inScope, answer, productIds } = value as Record<string, unknown>;
  if (typeof inScope !== 'boolean' || typeof answer !== 'string') return null;
  if (!Array.isArray(productIds) || !productIds.every((id) => typeof id === 'string')) return null;
  if (inScope && !answer.trim()) return null;
  return { inScope, answer, productIds };
}

/** Ids the search returned, in the model's order, at most `MAX_SHOWN`; the others are reported as dropped. */
export function keepFound(ids: string[], found: string[]): { kept: string[]; dropped: string[] } {
  const known = new Set(found);
  const unique = [...new Set(ids)];
  return {
    kept: unique.filter((id) => known.has(id)).slice(0, MAX_SHOWN),
    dropped: unique.filter((id) => !known.has(id)),
  };
}

const NUMBER = String.raw`(?<![\d.,])(\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?)`;
const THOUSAND = String.raw`(?:\s*(тис\.?|тисяч\p{L}*|тыс\.?))?`;
const CURRENCY = String.raw`(?:₴|грн\.?|гривн\p{L}*|гривен\p{L}*|uah|usd|eur|дол\p{L}*|\$|€)`;
const MONEY_AFTER = new RegExp(`${NUMBER}${THOUSAND}\\s*${CURRENCY}`, 'giu');
const MONEY_BEFORE = new RegExp(`(?:₴|\\$|€)\\s*${NUMBER}`, 'giu');
const PERCENT = new RegExp(`${NUMBER}\\s*(?:%|відсот\\p{L}*|процент\\p{L}*)`, 'giu');
/** A whole number that is not a percent, so "знижка 10%" is checked as a percent only. */
const NOT_PERCENT = String.raw`(?!\d|[.,]\d|\s*(?:%|відсот|процент))`;
const PRICE_WORD = new RegExp(
  `(?:цін\\p{L}*|кошту\\p{L}*|вартіст\\p{L}*|знижк\\p{L}*|скидк\\p{L}*)\\s+(?:(?:від|до|лише|всього|усього|—|-|:)\\s+)?${NUMBER}${NOT_PERCENT}${THOUSAND}`,
  'giu',
);
const NEXT_WORD = /^\s*(\p{L}+)/u;
const LINK = /(https?:\/\/|www\.|t\.me\/|\b[\p{L}\d-]+\.(com|ua|net|org|shop|store|ru|io|me|info|biz)\b)/iu;
/** Letters Russian has and Ukrainian does not. */
const RUSSIAN_LETTERS = /[ыэъё]/iu;

/** Words that make a sum or percent of a product text a discount, which only the FAQ may promise. */
const DISCOUNT_WORD = /(знижк|знижок|скидк|скидок|акці|акци|дешевш|дешевл|розпрод|discount|sale)/iu;

/** What the sums and percents of an answer may come from: the shop's data, never the question or the ids. */
export interface KnownData {
  /** Product names, brands and descriptions as the model got them. */
  products: string[];
  prices: number[];
  /** FAQ questions and answers as the model got them. */
  faq: string[];
  /** Product names and brands, which may be written in Russian. */
  names: string[];
}

/** A percent and the word after it, as in "100% бавовна". */
interface Percent {
  value: number;
  next?: string;
}

const valueOf = (digits: string, thousand?: string) =>
  Number(digits.replace(/[ \u00a0\u202f]/g, '').replace(',', '.')) * (thousand ? 1000 : 1);

const nextWord = (text: string, end: number) => NEXT_WORD.exec(text.slice(end))?.[1].toLowerCase();

/** One word in another case: "бавовна" and "бавовни". */
function sameWord(a: string, b: string): boolean {
  let common = 0;
  while (common < a.length && common < b.length && a[common] === b[common]) common++;
  return common >= 3 && common >= Math.min(a.length, b.length) - 2;
}

/** A discount word among the three words before the match or the word after it. */
function besideDiscount(text: string, match: RegExpMatchArray): boolean {
  const start = match.index ?? 0;
  const before = text.slice(0, start).split(/\s+/).slice(-4).join(' ');
  return DISCOUNT_WORD.test(`${before} ${nextWord(text, start + match[0].length) ?? ''}`);
}

/** Sums with a currency in the texts; with `exceptDiscounts`, none that stands beside a discount word. */
function moneyIn(texts: string[], exceptDiscounts: boolean): number[] {
  return texts.flatMap((text) => [
    ...[...text.matchAll(MONEY_AFTER)]
      .filter((m) => !exceptDiscounts || !besideDiscount(text, m))
      .map((m) => valueOf(m[1], m[2])),
    ...[...text.matchAll(MONEY_BEFORE)]
      .filter((m) => !exceptDiscounts || !besideDiscount(text, m))
      .map((m) => valueOf(m[1])),
  ]);
}

const percentsIn = (text: string) =>
  [...text.matchAll(PERCENT)].map((m) => ({ match: m, value: valueOf(m[1]), next: nextWord(text, (m.index ?? 0) + m[0].length) }));

/**
 * Sums and percents of an answer: a number next to a currency, a percent sign or a price word. A bare number
 * ("42", "-20 °C") may be a size or a temperature and is not checked.
 */
function claimedNumbers(answer: string): { sums: number[]; percents: Percent[] } {
  return {
    sums: [
      ...moneyIn([answer], false),
      ...[...answer.matchAll(PRICE_WORD)].map((m) => valueOf(m[1], m[2])),
    ],
    percents: percentsIn(answer),
  };
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Why an answer must not be sent: a link, Russian text outside the product names, or a sum or percent the
 * shop's data does not have. A sum is known as a product price or a sum with a currency in the FAQ or a product
 * text. A percent is known when the FAQ has it, or a product text has it before the same word and not as a
 * discount. The customer's own numbers are never known.
 */
export function checkAnswer(answer: string, data: KnownData): Rejection | null {
  if (LINK.test(answer)) return 'link';

  const withoutNames = data.names
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .reduce((text, name) => text.replace(new RegExp(escapeRegExp(name), 'giu'), ' '), answer);
  if (RUSSIAN_LETTERS.test(withoutNames)) return 'russian';

  const sums = new Set([...data.prices, ...moneyIn(data.faq, false), ...moneyIn(data.products, true)]);
  const faqPercents = new Set(data.faq.flatMap((text) => percentsIn(text).map(({ value }) => value)));
  const productPercents = data.products.flatMap((text) =>
    percentsIn(text).filter(({ match, next }) => next && !besideDiscount(text, match)),
  );
  const knownPercent = ({ value, next }: Percent) =>
    faqPercents.has(value) ||
    productPercents.some((known) => known.value === value && next !== undefined && sameWord(known.next ?? '', next));

  const claims = claimedNumbers(answer);
  return claims.sums.every((sum) => sums.has(sum)) && claims.percents.every(knownPercent) ? null : 'number';
}

/** The answer as plain text, without Markdown marks, cut at a word to `ANSWER_LIMIT`. */
export function plainText(answer: string): string {
  const text = answer
    .replace(/\*\*|__|`/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.length <= ANSWER_LIMIT) return text;
  const cut = text.slice(0, ANSWER_LIMIT - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > ANSWER_LIMIT / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
