import { categoryNameUk } from '@shop-ai/types';
import { categoryLabel } from '../src/assistant/dictionary';

describe('categoryNameUk', () => {
  it.each([
    ['Outerwear', 'Верхній одяг'],
    ['  belts ', 'Ремені'],
    ['DRESSES', 'Сукні'],
  ])('names "%s" in Ukrainian, trimmed and in any case', (stored, name) => {
    expect(categoryNameUk(stored)).toBe(name);
    expect(categoryLabel(stored)).toBe(name);
  });

  it.each(['Skirts', '  Спідниці ', '', 'constructor', 'toString', '__proto__'])(
    'returns the unknown name "%s" exactly as stored',
    (stored) => {
      expect(categoryNameUk(stored)).toBe(stored);
      expect(categoryLabel(stored)).toBe(stored);
    },
  );
});
