const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const USERNAME = /(?<![\p{L}\p{N}_])@[A-Za-z0-9_]{3,}/gu;
/** Digits with the separators a phone or a card number is written with, as one run. */
const DIGIT_RUN = /\+?\(?\d[\d \u00a0().-]*\d/g;
const SPLIT_PHONE = /^\d{3}-\d{2}-\d{2}$/;
/** Two prices of 3 to 5 digits joined by one hyphen or dash, as in "3000 - 10000". */
const PRICE_RANGE = /^([1-9]\d{2,4})\s*[-–—]\s*([1-9]\d{2,4})$/;

/** A run of digits is personal when it is long: a phone, a card, an order or a Telegram id. */
function personalNumber(run: string): boolean {
  const range = PRICE_RANGE.exec(run);
  if (range && Number(range[1]) < Number(range[2])) return false;
  const digits = run.replace(/\D/g, '').length;
  if (/\d{7,}/.test(run)) return true;
  if (run.startsWith('+') && digits >= 7) return true;
  if (SPLIT_PHONE.test(run)) return true;
  return digits >= 9;
}

/**
 * Removes what identifies a customer from a question before it leaves the process or reaches a log: emails,
 * Telegram usernames, phones, cards and other long numbers. Prices, sizes and ranges like "1000-2000" stay.
 */
export function redact(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(USERNAME, '[нік]')
    .replace(DIGIT_RUN, (run) => {
      const trimmed = run.replace(/[ \u00a0.-]+$/, '');
      return personalNumber(trimmed) ? `[номер]${run.slice(trimmed.length)}` : run;
    });
}

const PLACEHOLDER = /\[(?:email|нік|номер)\]/gu;

/** The text without personal data and without the placeholders `redact` puts in its place, for the search. */
export function withoutPersonalData(text: string): string {
  return redact(text).replace(PLACEHOLDER, ' ');
}
