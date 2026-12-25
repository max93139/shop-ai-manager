const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const USERNAME = /(?<![\p{L}\p{N}_])@[A-Za-z0-9_]{3,}/gu;
/**
 * A profile link names a person as a nickname does: "t.me/ivan_petrenko", "web.facebook.com/ivan.p", on any
 * subdomain of the sites, and a Telegram name of its own: "ivan.t.me".
 */
const SOCIAL_LINK =
  /(?<![\p{L}\p{N}.-])(?:https?:\/\/)?(?:(?:[\p{L}\p{N}-]+\.)*(?:t\.me|telegram\.(?:me|dog)|instagram\.com|instagr\.am|facebook\.com|fb\.com|vk\.com|tiktok\.com|x\.com|twitter\.com|threads\.net|wa\.me|viber\.click|youtube\.com|linkedin\.com)\/[^\s,;!?()]*[^\s,;!?().]|(?:[\p{L}\p{N}_-]+\.)+t\.me(?![\p{L}\p{N}_.\/-]))/giu;
/** Every space and every dash Unicode has, so a phone written with U+202F or "–" reads as one written plainly. */
const ANY_SPACE = /[\p{Zs}\t]/gu;
const ANY_DASH = /[\p{Pd}\u2212]/gu;
/** Digits and the separators a phone, a card or a list of prices is written with, as one run. */
const DIGIT_RUN = /\+?\(?\d(?:[ .,\-/_()]{0,3}\d)*/g;
const SPLIT_PHONE = /^\d{3}[ .,\-/_]\d{2}[ .,\-/_]\d{2}$/;
/** Separators that may stand between prices or sizes of a list or a range: "40, 41", "42/43", "3000 - 10000". */
const LIST_SEPARATORS = new Set(['', ',', '/', '-']);

/** The same text with every space and dash as an ASCII one; each character keeps its place. */
const normalizeSeparators = (text: string) => text.replace(ANY_SPACE, ' ').replace(ANY_DASH, '-');

/** Prices or sizes in a rising list with at most one range dash: "40 41 42", "1500, 2000", "1500 - 10000". */
function risingList(numbers: string[], separators: string[]): boolean {
  if (!numbers.every((n) => /^[1-9]\d{1,5}$/.test(n))) return false;
  const kinds = separators.map((s) => s.replace(/ /g, ''));
  if (!kinds.every((s) => LIST_SEPARATORS.has(s)) || kinds.filter((s) => s === '-').length > 1) return false;
  return numbers.every((n, i) => i === 0 || Number(numbers[i - 1]) < Number(n));
}

/** The groups of a run read with thousands joined, as in "1 500 - 10 000", and read as they are. */
function looksLikePrices(run: string): boolean {
  const parts = run.split(/(\D+)/);
  const groups = parts.filter((_, i) => i % 2 === 0);
  const separators = parts.filter((_, i) => i % 2 === 1);
  if (groups.some((g) => !g)) return false;

  const joined: string[] = [];
  const joinedSeparators: string[] = [];
  let first = '';
  groups.forEach((group, i) => {
    const separator = separators[i - 1];
    if (i > 0 && separator === ' ' && group.length === 3 && first.length <= 3) {
      joined[joined.length - 1] += group;
      return;
    }
    if (i > 0) joinedSeparators.push(separator);
    joined.push(group);
    first = group;
  });
  return risingList(groups, separators) || risingList(joined, joinedSeparators);
}

/**
 * A run is personal when it can be a phone, a card, an order or a Telegram id: 7 digits in a row, a phone
 * starting with + or 0, a split local phone, 13 or more digits, or 9 or more that are not a list of prices or sizes.
 */
function personalNumber(run: string): boolean {
  const digits = run.replace(/\D/g, '').length;
  if (/\d{7,}/.test(run)) return true;
  if (/^\(?[+0]/.test(run) && digits >= 7) return true;
  if (SPLIT_PHONE.test(run)) return true;
  if (digits >= 13) return true;
  return digits >= 9 && !looksLikePrices(run);
}

/** Personal digit runs found in the normalized text, put back over the original characters. */
function redactNumbers(text: string): string {
  const normalized = normalizeSeparators(text);
  let result = '';
  let last = 0;
  for (const match of normalized.matchAll(DIGIT_RUN)) {
    if (!personalNumber(match[0])) continue;
    const start = match.index ?? 0;
    result += `${text.slice(last, start)}[номер]`;
    last = start + match[0].length;
  }
  return result + text.slice(last);
}

/**
 * Removes what identifies a customer from a question before it leaves the process or reaches a log: emails,
 * Telegram usernames, profile links, phones, cards and other long numbers, however they are spaced. Prices,
 * sizes and ranges like "1000-2000" or "1 500 - 10 000" stay.
 */
export function redact(text: string): string {
  return redactNumbers(text.replace(EMAIL, '[email]').replace(SOCIAL_LINK, '[нік]').replace(USERNAME, '[нік]'));
}

const PLACEHOLDER = /\[(?:email|нік|номер)\]/gu;

/** The text without personal data and without the placeholders `redact` puts in its place, for the search. */
export function withoutPersonalData(text: string): string {
  return redact(text).replace(PLACEHOLDER, ' ');
}
