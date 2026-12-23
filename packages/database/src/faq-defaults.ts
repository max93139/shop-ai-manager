import type { PrismaClient } from '@prisma/client';

export interface FaqDefault {
  slug: string;
  question: string;
  phrases: string[];
  answer: string;
}

/**
 * Built-in entries. The phrases are tuned against pg_trgm `similarity()` with the bot's matching rules
 * (threshold 0.7, margin 0.15): common Ukrainian and Russian ways to ask must land on the right entry,
 * and unrelated questions that share a word ("скільки коштує футболка", "як скасувати замовлення") must not.
 * Change them together with the e2e test in apps/bot.
 */
export const FAQ_DEFAULTS: FaqDefault[] = [
  {
    slug: 'delivery',
    question: 'Як відбувається доставка',
    phrases: [
      'скільки коштує доставка',
      'вартість доставки',
      'умови доставки',
      'терміни доставки',
      'як працює доставка',
      'як ви доставляєте',
      'як відправляєте замовлення',
      'доставка по україні',
      'скільки йде доставка',
      'сколько стоит доставка',
      'как работает доставка',
      'как вы доставляете',
      'сроки доставки',
    ],
    answer:
      'Відправляємо Новою Поштою у відділення по всій Україні. Замовлення передаємо перевізнику за 1–2 робочі дні, ' +
      'доставка триває 1–3 дні. Вартість доставки визначається за тарифами перевізника. ' +
      'Номер накладної надішлемо в цьому чаті.',
  },
  {
    slug: 'payment',
    question: 'Як можна оплатити замовлення',
    phrases: [
      'як оплатити',
      'як можна оплатити',
      'як оплатити замовлення',
      'способи оплати',
      'чи можна оплатити карткою',
      'чи є накладений платіж',
      'оплата при отриманні',
      'как оплатить',
      'как оплатить заказ',
      'способы оплаты',
      'можно ли оплатить картой',
      'наложенный платеж',
    ],
    answer:
      'Оплатити можна двома способами: карткою онлайн за посиланням, яке бот надішле після оформлення замовлення, ' +
      'або готівкою при отриманні на пошті (накладений платіж).',
  },
  {
    slug: 'returns',
    question: 'Як повернути або обміняти товар',
    phrases: [
      'умови повернення',
      'політика повернення',
      'чи можна повернути товар',
      'як обміняти товар',
      'можна обміняти товар',
      'обмін і повернення',
      'как вернуть товар',
      'условия возврата',
      'можно ли обменять товар',
    ],
    answer:
      'Обмін і повернення можливі протягом 14 днів після отримання. Товар має бути без слідів носіння, з бирками. ' +
      'Щоб оформити повернення, напишіть менеджеру.',
  },
  {
    slug: 'sizes',
    question: 'Який розмір обрати',
    phrases: [
      'як обрати розмір',
      'як підібрати розмір',
      'який мені розмір обрати',
      'допоможіть з розміром',
      'розмірна сітка',
      'какой размер выбрать',
      'как выбрать размер',
      'таблица размеров',
    ],
    answer:
      'Доступні розміри видно в картці товару. Якщо вагаєтесь між двома розмірами, беріть більший ' +
      'або напишіть менеджеру, і ми підкажемо.',
  },
];

/**
 * Creates the built-in entries that are missing. Existing ones are left as they are, so answers a manager
 * edited or disabled survive a repeated seed.
 */
export async function seedFaq(prisma: Pick<PrismaClient, 'faqEntry'>): Promise<void> {
  for (const entry of FAQ_DEFAULTS) {
    await prisma.faqEntry.upsert({ where: { slug: entry.slug }, update: {}, create: entry });
  }
}
