import { PrismaClient, prisma } from '@shop-ai/database';
import { UNANSWERED_RETENTION_DAYS } from '@shop-ai/types';
import { deleteExpiredQuestions, saveUnanswered } from '../src/assistant/unanswered';

const NOW = new Date('2026-12-26T12:00:00.000Z');
const daysBefore = (days: number, ms = 0) => new Date(NOW.getTime() - days * 86_400_000 - ms);
const EDGE = daysBefore(UNANSWERED_RETENTION_DAYS);
const PAST_EDGE = daysBefore(UNANSWERED_RETENTION_DAYS, 1);

const rows = () => prisma.unansweredQuestion.findMany({ orderBy: { normalized: 'asc' } });

beforeEach(() => prisma.unansweredQuestion.deleteMany());
afterAll(() => prisma.$disconnect());

describe('saveUnanswered', () => {
  it('never stores a phone, an email or a username', async () => {
    await saveUnanswered('Чи є подарункова упаковка? +380 67 123 45 67, ivan@mail.test, @ivan_shop', NOW);

    const [row, ...others] = await rows();
    expect(others).toEqual([]);
    expect(row).toMatchObject({ text: 'Чи є подарункова упаковка? [номер], [email], [нік]', count: 1, createdAt: NOW, lastAskedAt: NOW });
    expect(`${row.text} ${row.normalized}`).not.toMatch(/67|ivan|mail\.test/);
  });

  it('stores nothing for a question that is only personal data, too long or without words', async () => {
    for (const question of ['0671234567 @ivan_shop', 'а'.repeat(501), '?!']) await saveUnanswered(question, NOW);
    expect(await rows()).toEqual([]);
  });

  it('counts a repeated question in one row and moves its last date', async () => {
    await saveUnanswered('Чи є подарункова упаковка?', daysBefore(2));
    await saveUnanswered('  чи є ПОДАРУНКОВА упаковка', NOW);

    expect(await rows()).toEqual([
      expect.objectContaining({ text: 'Чи є подарункова упаковка?', count: 2, createdAt: daysBefore(2), lastAskedAt: NOW }),
    ]);
  });

  it('counts parallel saves of a new question in one row', async () => {
    await Promise.all(Array.from({ length: 8 }, () => saveUnanswered('Чи є подарункова упаковка?', NOW)));
    expect(await rows()).toEqual([expect.objectContaining({ count: 8 })]);
  });

  it('stores UTC times when the database session has another time zone', async () => {
    const shared = globalThis as unknown as { prisma?: PrismaClient };
    const realUrl = process.env.DATABASE_URL!;
    process.env.DATABASE_URL = `${realUrl}${realUrl.includes('?') ? '&' : '?'}options=-c%20timezone%3DAmerica%2FNew_York`;
    shared.prisma = undefined;
    try {
      await jest.isolateModulesAsync(async () => {
        const isolated = await import('../src/assistant/unanswered');
        const { prisma: client } = await import('@shop-ai/database');
        await isolated.saveUnanswered('Чи є подарункова упаковка?', EDGE);
        await isolated.saveUnanswered('Чи є подарункова упаковка?', NOW);
        expect(await client.$queryRaw`SHOW timezone`).toEqual([{ TimeZone: 'America/New_York' }]);
        await client.$disconnect();
      });
    } finally {
      process.env.DATABASE_URL = realUrl;
      shared.prisma = prisma;
    }
    expect(await rows()).toEqual([expect.objectContaining({ count: 2, createdAt: EDGE, lastAskedAt: NOW })]);
  });

  it('starts again after the retention and still counts on its last day', async () => {
    await saveUnanswered('Стара упаковка', PAST_EDGE);
    await saveUnanswered('Стара упаковка', PAST_EDGE);
    await saveUnanswered('Упаковка на межі', EDGE);

    await saveUnanswered('стара упаковка?', NOW);
    await saveUnanswered('Упаковка на межі', NOW);

    expect(await rows()).toEqual([
      expect.objectContaining({ text: 'стара упаковка?', count: 1, createdAt: NOW, lastAskedAt: NOW }),
      expect.objectContaining({ text: 'Упаковка на межі', count: 2, createdAt: EDGE, lastAskedAt: NOW }),
    ]);
  });
});

describe('deleteExpiredQuestions', () => {
  it('deletes only the questions last asked before the retention', async () => {
    await saveUnanswered('прострочене', PAST_EDGE);
    await saveUnanswered('на межі', EDGE);
    await saveUnanswered('нове', NOW);

    await deleteExpiredQuestions(NOW);

    expect((await rows()).map((row) => row.text)).toEqual(['на межі', 'нове']);
  });
});
