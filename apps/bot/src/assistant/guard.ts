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

/** Every space, dash and apostrophe Unicode has as one ASCII character; each character keeps its place. */
const normalize = (text: string) =>
  text
    .replace(/[\p{Zs}\t]/gu, ' ')
    .replace(/[\p{Pd}\u2212]/gu, '-')
    .replace(/[’ʼ`´]/g, "'");

/** A number with its thousands spaced or split by an apostrophe, and its decimals: "1 500", "1'500", "4500,50". */
const NUMBER = /(?<!\d)(?:\d{1,3}(?:[ ']\d{3})+(?!\d)|\d+)(?:[.,]\d+)?/g;
const THOUSAND_AFTER = /^\s*(?:тисяч\p{L}*|тис|тыс)\.?/iu;
const CURRENCY = String.raw`(?:₴|\$|€|грн|гривн\p{L}*|гривен\p{L}*|uah|usd|eur|euro|євро|дол\p{L}*)`;
const CURRENCY_AFTER = new RegExp(String.raw`^\s*${CURRENCY}(?!\p{L})`, 'iu');
const CURRENCY_BEFORE = new RegExp(String.raw`(?<!\p{L})${CURRENCY}\s*$`, 'iu');
const PERCENT_AFTER = /^\s*-?\s*(?:%|відсот\p{L}*|процент\p{L}*)/iu;
/** What joins the two ends of a range or two values of a list: "300-500", "від 300 до 500", "42/44". */
const RANGE_LINK = /^\s*(?:-|до|або|чи|\/)\s*$/iu;
const MEASURE_AFTER = /^\s*(?:см|мм|кг|г)(?!\p{L})/iu;
const MEASURE_BEFORE = /(?<!\p{L})(?:зріст|зросту|зростом)\s*(?:-|:|від|до)?\s*$/iu;
const PRICE_WORD =
  /(?<!\p{L})(?:цін\p{L}*|кошт\p{L}*|вартіст\p{L}*|варту\p{L}*|знижк\p{L}*|знижок|скидк\p{L}*|сум(?:а|у|ою|и)|оплат\p{L}*|доплат\p{L}*|передоплат\p{L}*|бюджет\p{L}*)(?!\p{L})/giu;
/** The end of a sentence or clause: a mark, a semicolon, a line break, or a period that is not a decimal one. */
const SENTENCE_END = /[!?;\n]|\.(?!\d)/u;
const WORD = /[\p{L}']+/gu;

/** A link, a domain or a Telegram username, any of which can send the customer away from the shop. */
const LINK = /https?:\/\/|www\.|t\.me\//iu;
const DOMAIN = /[\p{L}\p{N}-]+\.(?:[a-z]{2,24}|укр|рф)(?![\p{L}\p{N}])/iu;
const USERNAME = /(?<![\p{L}\p{N}_])@[\p{L}\p{N}_]{2,}/u;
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
  /** What the shop names in its own words, which may be Russian: product names, brands, categories, colours. */
  names: string[];
  /** Sizes of the variants as the model got them: known plain numbers, never sums. */
  sizes?: string[];
}

type Kind = 'percent' | 'measure' | 'money' | 'plain';

/** A number of a text, what it stands for, and where its whole expression (range and unit) starts and ends. */
interface Figure {
  value: number;
  kind: Kind;
  start: number;
  end: number;
  /** Words beside the expression, of four letters or more, for percents. */
  neighbours: string[];
}

interface Token {
  start: number;
  end: number;
  digits: string;
  thousand: boolean;
}

/** The nearest word of four letters or more among the three before `index`, or after it. */
function wordBeside(text: string, index: number, side: 'before' | 'after'): string | undefined {
  const words = (side === 'before' ? text.slice(0, index) : text.slice(index)).match(WORD) ?? [];
  const near = side === 'before' ? words.slice(-3).reverse() : words.slice(0, 3);
  return near.find((word) => word.length >= 4)?.toLowerCase();
}

/** One word in another case: "бавовна" and "бавовни". */
function sameWord(a: string, b: string): boolean {
  let common = 0;
  while (common < a.length && common < b.length && a[common] === b[common]) common++;
  return common >= 3 && common >= Math.min(a.length, b.length) - 2;
}

/** Marks a token when it or, across a range link, its neighbour on the `from` side has the mark. */
function spread(tokens: Token[], text: string, own: boolean[], from: 'left' | 'right'): boolean[] {
  const marks = [...own];
  const linked = (i: number) => RANGE_LINK.test(text.slice(tokens[i].end, tokens[i + 1].start));
  if (from === 'right') {
    for (let i = tokens.length - 2; i >= 0; i--) marks[i] ||= marks[i + 1] && linked(i);
  } else {
    for (let i = 1; i < tokens.length; i++) marks[i] ||= marks[i - 1] && linked(i - 1);
  }
  return marks;
}

/**
 * A price word governs the number at `index`: it stands earlier in the same sentence with no other number
 * between, as in "Ціна для вас, як постійного клієнта, 70", but not "коштує 3800 грн, розміри 42".
 */
function afterPriceWord(text: string, index: number): boolean {
  const sentence = text.slice(0, index).split(SENTENCE_END).pop() ?? '';
  const last = [...sentence.matchAll(PRICE_WORD)].pop();
  return last !== undefined && !/\d/.test(sentence.slice((last.index ?? 0) + last[0].length));
}

/**
 * Every number of a text with what it is: a percent (with all ends of its range), a body or garment measure,
 * money (beside a currency, in a range with one, or governed by a price word), or a plain number.
 */
function figuresIn(raw: string): Figure[] {
  const text = normalize(raw);
  const tokens: Token[] = [...text.matchAll(NUMBER)].map((m) => {
    const start = m.index ?? 0;
    const thousand = THOUSAND_AFTER.exec(text.slice(start + m[0].length));
    return {
      start,
      end: start + m[0].length + (thousand ? thousand[0].length : 0),
      digits: m[0],
      thousand: Boolean(thousand),
    };
  });
  const after = (i: number, pattern: RegExp) => pattern.exec(text.slice(tokens[i].end));
  const before = (i: number, pattern: RegExp) => pattern.test(text.slice(0, tokens[i].start));

  const own = (test: (i: number) => boolean) => tokens.map((_, i) => test(i));
  const percent = spread(tokens, text, own((i) => Boolean(after(i, PERCENT_AFTER))), 'right');
  const measureOwn = own((i) => Boolean(after(i, MEASURE_AFTER)) || before(i, MEASURE_BEFORE));
  const measure = spread(tokens, text, spread(tokens, text, measureOwn, 'right'), 'left');
  const currencyAfter = spread(tokens, text, own((i) => Boolean(after(i, CURRENCY_AFTER))), 'right');
  const currencyBefore = spread(tokens, text, own((i) => before(i, CURRENCY_BEFORE)), 'left');
  const thousand = spread(tokens, text, own((i) => tokens[i].thousand), 'right');
  const percentLinked = (i: number) =>
    percent[i] && percent[i + 1] && RANGE_LINK.test(text.slice(tokens[i].end, tokens[i + 1].start));
  const percentEnd = (i: number) => tokens[i].end + (after(i, PERCENT_AFTER)?.[0].length ?? 0);

  return tokens.map((token, i) => {
    let first = i;
    let last = i;
    if (percent[i]) {
      while (first > 0 && percentLinked(first - 1)) first--;
      while (last < tokens.length - 1 && percentLinked(last)) last++;
    }
    const start = tokens[first].start;
    const end = percent[i] ? percentEnd(last) : token.end;
    const money = currencyAfter[i] || currencyBefore[i] || afterPriceWord(text, token.start);
    const kind: Kind = percent[i] ? 'percent' : measure[i] ? 'measure' : money ? 'money' : 'plain';
    const value = Number(token.digits.replace(/[ ']/g, '').replace(',', '.')) * (thousand[i] ? 1000 : 1);
    const neighbours = [wordBeside(text, start, 'before'), wordBeside(text, end, 'after')].filter(
      (word): word is string => Boolean(word),
    );
    return { value, kind, start, end, neighbours };
  });
}

/** A discount word among the three words before the figure or the word after it. */
function besideDiscount(text: string, figure: Figure): boolean {
  const normalized = normalize(text);
  const before = normalized.slice(0, figure.start).split(/\s+/).slice(-4).join(' ');
  const next = normalized.slice(figure.end).match(WORD)?.[0] ?? '';
  return DISCOUNT_WORD.test(`${before} ${next}`);
}

/** Figures of texts, without those beside a discount word when `exceptDiscounts` is set. */
const figuresOf = (texts: string[], exceptDiscounts: boolean) =>
  texts.flatMap((text) => figuresIn(text).filter((figure) => !exceptDiscounts || !besideDiscount(text, figure)));

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether every number of the answer comes from the shop's data; see `checkAnswer`. */
function numbersKnown(answer: string, data: KnownData): boolean {
  const faq = figuresOf(data.faq, false);
  const products = figuresOf(data.products, true);
  const sums = new Set([...data.prices, ...[...faq, ...products].filter((f) => f.kind === 'money').map((f) => f.value)]);
  const plain = new Set(
    figuresOf([...data.products, ...data.faq], false)
      .filter((f) => f.kind === 'plain' || f.kind === 'measure')
      .map((f) => f.value),
  );
  for (const size of data.sizes ?? []) for (const figure of figuresIn(size)) plain.add(figure.value);
  const percents = [...faq, ...products].filter((f) => f.kind === 'percent' && f.neighbours.length > 0);

  return figuresIn(answer).every((figure) => {
    switch (figure.kind) {
      case 'percent':
        return percents.some(
          (known) =>
            known.value === figure.value &&
            known.neighbours.some((a) => figure.neighbours.some((b) => sameWord(a, b))),
        );
      case 'measure':
        return true;
      case 'money':
        return sums.has(figure.value);
      case 'plain':
        return figure.value < 100 || sums.has(figure.value) || plain.has(figure.value);
    }
  });
}

/**
 * Why an answer must not be sent: a link, a domain or a username, Russian text outside the product names, or a
 * number the shop's data does not have. Product names are exempt from the link and Russian checks.
 *
 * Every number of 100 or more, however written, must be a known sum (a product price, or money in the FAQ or a
 * product text) or a plain number of a product text or the FAQ; money in the answer must be a known sum. A body
 * or garment measure is exempt. A variant size the model got is a known plain number, never a sum. A smaller
 * number is checked only as money: beside a currency, in a range with one, or after a price word with no number
 * between. A percent, with every end of its range, is known only when the FAQ or a product text has it beside
 * the same word, and a product text not as a discount. The customer's own numbers are never known.
 */
export function checkAnswer(answer: string, data: KnownData): Rejection | null {
  const withoutNames = data.names
    .filter(Boolean)
    .map(normalize)
    .sort((a, b) => b.length - a.length)
    .reduce((text, name) => text.replace(new RegExp(escapeRegExp(name), 'giu'), ' '), normalize(answer));
  if (LINK.test(withoutNames) || DOMAIN.test(withoutNames) || USERNAME.test(withoutNames)) return 'link';
  if (RUSSIAN_LETTERS.test(withoutNames)) return 'russian';
  return numbersKnown(answer, data) ? null : 'number';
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
