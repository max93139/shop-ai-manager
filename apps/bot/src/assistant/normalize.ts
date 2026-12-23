const APOSTROPHES = /[\u2019\u02bc\u2018\u02b9\u02bb`\u00b4]/g;
const NOT_WORD_CHARS = /[^\p{L}\p{N}\s']/gu;
const LONE_APOSTROPHE = /(?<![\p{L}\p{N}])'|'(?![\p{L}\p{N}])/gu;

/** Lowercase text with one kind of apostrophe, no punctuation and single spaces, so equal questions compare equal. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(APOSTROPHES, "'")
    .replace(NOT_WORD_CHARS, ' ')
    .replace(LONE_APOSTROPHE, '')
    .replace(/\s+/g, ' ')
    .trim();
}
