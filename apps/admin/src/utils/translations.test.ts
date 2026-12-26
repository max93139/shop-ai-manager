import { translateCategory } from './translations';

describe('translateCategory', () => {
  it('names a category in Ukrainian with the dictionary shared with the bot', () => {
    expect(translateCategory(' Belts ', 'uk')).toBe('Ремені');
  });

  it('keeps the stored name in English, an unknown one and an empty one', () => {
    expect(translateCategory('Belts', 'en')).toBe('Belts');
    expect(translateCategory('constructor', 'uk')).toBe('constructor');
    expect(translateCategory('', 'uk')).toBe('');
  });
});
