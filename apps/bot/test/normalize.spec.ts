import { normalize } from '../src/assistant/normalize';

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
});
