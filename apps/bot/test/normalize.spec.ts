import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { normalize } from '@shop-ai/types';

describe('normalize', () => {
  it('lowercases and trims', () => {
    expect(normalize('  Де Моє ЗАМОВЛЕННЯ  ')).toBe('де моє замовлення');
  });

  it('removes punctuation and emoji', () => {
    expect(normalize('Скільки коштує доставка?! 🙂')).toBe('скільки коштує доставка');
  });

  it('turns hyphens and underscores into spaces', () => {
    expect(normalize('будь-ласка_допоможіть')).toBe('будь ласка допоможіть');
  });

  it('collapses runs of whitespace', () => {
    expect(normalize('де\n\tмоє   замовлення')).toBe('де моє замовлення');
  });

  it.each(['\u2019', '\u02bc', '`', '\u2018', '\u00b4'])('treats %s as the same apostrophe', (mark) => {
    expect(normalize(`м${mark}яч`)).toBe("м'яч");
  });

  it('drops apostrophes that are not inside a word', () => {
    expect(normalize("'привіт'")).toBe('привіт');
  });

  it('keeps digits and Latin letters', () => {
    expect(normalize('Розмір M, 42')).toBe('розмір m 42');
  });

  it('returns an empty string for text without letters', () => {
    expect(normalize('?!...')).toBe('');
  });

  it.each([
    ["'так", 'так'],
    ["так'", 'так'],
    ["''так''", 'так'],
    ["так ' ні", 'так ні'],
    ["так', 'ні'!", 'так ні'],
    ["п'ять", "п'ять"],
    ["об'єм", "об'єм"],
    ["'п'ять'", "п'ять"],
    ["п''ять", 'пять'],
    ["п'я'т'ь", "п'я'т'ь"],
    ["'''", ''],
    ["а ''' б", 'а б'],
  ])('keeps an apostrophe only between two letters or digits: %s', (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });

  it.each(['й', 'ї', 'Й', 'Ї'])('treats decomposed %s as the composed letter', (letter) => {
    const composed = letter.normalize('NFC');

    expect(normalize(`мо${letter.normalize('NFD')}`)).toBe(`мо${composed.toLowerCase()}`);
  });

  it('uses no regex lookbehind, which Safari before 16.4 cannot parse', () => {
    const sources = join(__dirname, '../../../packages/types/src');
    const files = readdirSync(sources).filter((file) => file.endsWith('.ts'));
    const withLookbehind = files.filter((file) => /\(\?<[=!]/.test(readFileSync(join(sources, file), 'utf8')));

    expect(withLookbehind).toEqual([]);
  });
});
