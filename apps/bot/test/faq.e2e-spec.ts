import { FAQ_DEFAULTS, prisma, seedFaq } from '@shop-ai/database';
import { FaqMatch, findFaqAnswer, listFaqTopics, matchFaq } from '../src/assistant/faq';

/** Slug of the matched FAQ entry, `orders` for the order lookup, or `null` when there is no ready answer. */
async function answerFor(text: string): Promise<string | null> {
  const match: FaqMatch | null = await matchFaq(text);
  if (!match) return null;
  return match.kind === 'faq' ? match.entry.slug : match.kind;
}

async function resetFaq() {
  await prisma.faqEntry.deleteMany();
  await seedFaq(prisma);
}

beforeAll(resetFaq);
afterEach(resetFaq);
afterAll(() => prisma.$disconnect());

describe('seedFaq', () => {
  it('creates the built-in entries', async () => {
    const slugs = (await prisma.faqEntry.findMany({ orderBy: { slug: 'asc' } })).map((e) => e.slug);
    expect(slugs).toEqual(['delivery', 'payment', 'returns', 'sizes']);
    expect(FAQ_DEFAULTS.map((e) => e.slug).sort()).toEqual(slugs);
  });

  it('does not overwrite an answer the manager changed', async () => {
    await prisma.faqEntry.update({ where: { slug: 'delivery' }, data: { answer: 'Свій текст менеджера', enabled: false } });

    await seedFaq(prisma);

    const entry = await prisma.faqEntry.findUniqueOrThrow({ where: { slug: 'delivery' } });
    expect(entry.answer).toBe('Свій текст менеджера');
    expect(entry.enabled).toBe(false);
    expect(await prisma.faqEntry.count()).toBe(4);
  });

  it('writes answers in Ukrainian and Russian paraphrases into phrases', () => {
    expect(FAQ_DEFAULTS).toHaveLength(4);
    for (const entry of FAQ_DEFAULTS) {
      expect(entry.answer).toMatch(/[іїєґ]/i);
      expect(entry.phrases.some((phrase) => /[ыэъё]|(^|\s)(как|сколько|где|можно)(\s|$)/i.test(phrase))).toBe(true);
    }
  });
});

describe('matchFaq', () => {
  it('matches the question and every phrase of each entry exactly', async () => {
    expect(FAQ_DEFAULTS).toHaveLength(4);
    for (const entry of FAQ_DEFAULTS) {
      for (const text of [entry.question, ...entry.phrases]) {
        expect({ text, slug: await answerFor(text) }).toEqual({ text, slug: entry.slug });
      }
    }
  });

  it('ignores case and punctuation in an exact match', async () => {
    const [entry] = FAQ_DEFAULTS;
    expect(await answerFor(`  ${entry.question.toUpperCase()}?!  `)).toBe(entry.slug);
  });

  it.each([
    ['скільки коштує доставка у львів', 'delivery'],
    ['скіки коштує доставка', 'delivery'],
    ['сколько стоит доставка', 'delivery'],
    ['який мені розмір обрати', 'sizes'],
    ['де мое замовлення', 'orders'],
    ['де моє замовлення?', 'orders'],
    ['де моя посилка', 'orders'],
    ['где мой заказ', 'orders'],
  ])('answers the similar question "%s" with %s', async (text, expected) => {
    expect(await answerFor(text)).toBe(expected);
  });

  it.each([
    'чи можна оплатити криптою',
    'як скасувати замовлення',
    'доставка і оплата',
    'скільки коштує товар',
    'скільки коштує футболка',
    'як обміняти валюту',
    'чи можна повернути і обміняти оплату',
    'як повернути гроші за замовлення',
    'чи є доставка за кордон',
    'чи є чорна футболка розмір m',
    'який розмір футболки є в наявності',
    'розкажи анекдот',
    'привіт',
    'яка погода у києві',
  ])('gives no ready answer to "%s"', async (text) => {
    expect(await answerFor(text)).toBeNull();
  });

  it('gives no answer to text without letters or text over 500 characters', async () => {
    expect(await answerFor('?!...')).toBeNull();
    expect(await answerFor('доставка '.repeat(100))).toBeNull();
  });

  it('gives no answer when two entries match the text exactly', async () => {
    await prisma.faqEntry.createMany({
      data: [
        { question: 'Графік роботи', phrases: ['коли ви працюєте'], answer: 'Щодня' },
        { question: 'Години роботи', phrases: ['коли ви працюєте'], answer: 'Щодня' },
      ],
    });
    expect(await answerFor('коли ви працюєте')).toBeNull();
  });

  it('gives no answer when two entries are about equally similar', async () => {
    await prisma.faqEntry.createMany({
      data: [
        { question: 'Знижка для студентів', phrases: [], answer: 'Так' },
        { question: 'Знижка для студентки', phrases: [], answer: 'Ні' },
      ],
    });
    expect(await answerFor('знижка для студентам')).toBeNull();
  });

  it('answers when one entry is clearly closer than the other', async () => {
    await prisma.faqEntry.createMany({
      data: [
        { question: 'Знижка для студентів', phrases: [], answer: 'Так' },
        { question: 'Графік роботи магазину', phrases: [], answer: 'Щодня' },
      ],
    });
    expect(await matchFaq('знижка для студентам')).toMatchObject({ kind: 'faq', entry: { answer: 'Так' } });
  });

  it('skips disabled entries', async () => {
    const delivery = FAQ_DEFAULTS.find((e) => e.slug === 'delivery')!;
    await prisma.faqEntry.update({ where: { slug: 'delivery' }, data: { enabled: false } });

    expect(await answerFor(delivery.question)).toBeNull();
    expect(await answerFor('скільки коштує доставка у львів')).toBeNull();
  });

  it('uses an entry added by the manager', async () => {
    await prisma.faqEntry.create({
      data: { question: 'Чи є подарункові сертифікати', phrases: ['подарункова картка'], answer: 'Так, є' },
    });
    const match = await matchFaq('чи є подарункові сертифікати?');
    expect(match).toMatchObject({ kind: 'faq', entry: { answer: 'Так, є' } });
  });
});

describe('changes made while the bot runs', () => {
  it('uses an entry created, edited, disabled and deleted on the next question', async () => {
    const question = 'Чи є подарункова упаковка';
    const answer = async () => {
      const match = await matchFaq(question);
      return match?.kind === 'faq' ? match.entry.answer : null;
    };
    expect(await answer()).toBeNull();

    const { id } = await prisma.faqEntry.create({ data: { question, phrases: [], answer: 'Так' } });
    expect(await answer()).toBe('Так');

    await prisma.faqEntry.update({ where: { id }, data: { answer: 'Так, 50 грн' } });
    expect(await answer()).toBe('Так, 50 грн');

    await prisma.faqEntry.update({ where: { id }, data: { enabled: false } });
    expect(await answer()).toBeNull();

    await prisma.faqEntry.update({ where: { id }, data: { enabled: true } });
    expect(await answer()).toBe('Так, 50 грн');

    await prisma.faqEntry.delete({ where: { id } });
    expect(await answer()).toBeNull();
  });
});

describe('topic buttons', () => {
  it('lists the enabled built-in entries in a fixed order', async () => {
    expect((await listFaqTopics()).map((t) => t.slug)).toEqual(['delivery', 'payment', 'returns', 'sizes']);

    await prisma.faqEntry.update({ where: { slug: 'payment' }, data: { enabled: false } });
    await prisma.faqEntry.create({ data: { slug: 'custom', question: 'Інше', phrases: [], answer: 'Текст' } });

    expect((await listFaqTopics()).map((t) => t.slug)).toEqual(['delivery', 'returns', 'sizes']);
  });

  it('finds the answer of an enabled entry only', async () => {
    const delivery = FAQ_DEFAULTS.find((e) => e.slug === 'delivery')!;
    expect(await findFaqAnswer('delivery')).toBe(delivery.answer);

    await prisma.faqEntry.update({ where: { slug: 'delivery' }, data: { enabled: false } });
    expect(await findFaqAnswer('delivery')).toBeNull();

    await prisma.faqEntry.delete({ where: { slug: 'delivery' } });
    expect(await findFaqAnswer('delivery')).toBeNull();
    expect(await findFaqAnswer('no-such-topic')).toBeNull();
  });
});
