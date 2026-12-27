const APOSTROPHES = /[\u2019\u02bc\u2018\u02b9\u02bb`\u00b4]/g;
const NOT_WORD_CHARS = /[^\p{L}\p{N}\s']/gu;
// Group 1 is an apostrophe between two letters or digits, which stays; any other apostrophe is dropped.
// No lookbehind: Safari before 16.4 cannot parse it, and the admin ships this file to the browser.
const APOSTROPHE_IN_WORD_OR_LONE = /([\p{L}\p{N}]'(?=[\p{L}\p{N}]))|'/gu;

/** Lowercase text with one kind of apostrophe, no punctuation and single spaces, so equal questions compare equal. */
export function normalize(text: string): string {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(APOSTROPHES, "'")
    .replace(NOT_WORD_CHARS, ' ')
    .replace(APOSTROPHE_IN_WORD_OR_LONE, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
