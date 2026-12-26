import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { prisma } from '@shop-ai/database';
import { FAQ_LIMITS, ORDER_PHRASES, UNANSWERED_RETENTION_DAYS, normalize } from '@shop-ai/types';
import { createApp, loginAsAdmin, resetDatabase } from './helpers';

const MISSING_ID = '00000000-0000-0000-0000-000000000000';
const DAY_MS = 24 * 60 * 60 * 1000;

describe('faq', () => {
  let app: INestApplication;
  let auth: { Authorization: string };

  beforeAll(async () => {
    await resetDatabase();
    app = await createApp();
    auth = { Authorization: `Bearer ${await loginAsAdmin(app)}` };
  });
  afterAll(() => app.close());
  beforeEach(async () => {
    await prisma.faqEntry.deleteMany();
    await prisma.unansweredQuestion.deleteMany();
  });

  const server = () => app.getHttpServer();
  const body = (overrides: Record<string, unknown> = {}) => ({
    question: 'Чи є подарункова упаковка?',
    phrases: ['подарункове пакування'],
    answer: 'Так, безкоштовно.',
    ...overrides,
  });
  const create = (overrides: Record<string, unknown> = {}) =>
    request(server()).post('/faq').set(auth).send(body(overrides));
  const patch = (id: string, data: Record<string, unknown>) =>
    request(server()).patch(`/faq/${id}`).set(auth).send(data);
  const question = (text: string, extra: { count?: number; lastAskedAt?: Date } = {}) =>
    prisma.unansweredQuestion.create({ data: { text, normalized: normalize(text), ...extra } });
  const seedEnabled = (amount: number) =>
    prisma.faqEntry.createMany({
      data: Array.from({ length: amount }, (_, i) => ({ question: `питання ${i}`, phrases: [], answer: 'так' })),
    });

  it.each([
    ['get', '/faq'],
    ['post', '/faq'],
    ['patch', `/faq/${MISSING_ID}`],
    ['delete', `/faq/${MISSING_ID}`],
    ['get', '/faq/questions'],
    ['delete', `/faq/questions/${MISSING_ID}`],
  ] as const)('requires a token: %s %s', async (method, path) => {
    await request(server())[method](path).expect(401);
  });

  it('creates, lists oldest first, updates and deletes entries', async () => {
    const first = await create().expect(201);
    expect(first.body).toMatchObject({ slug: null, enabled: true, phrases: ['подарункове пакування'] });
    const second = await create({ question: 'Інше питання', phrases: [], enabled: false }).expect(201);

    const list = await request(server()).get('/faq').set(auth).expect(200);
    expect(list.body.map((e: { id: string }) => e.id)).toEqual([first.body.id, second.body.id]);

    const updated = await patch(first.body.id, { answer: ' Нова відповідь ', enabled: false }).expect(200);
    expect(updated.body).toMatchObject({ answer: 'Нова відповідь', enabled: false, question: first.body.question });

    await request(server()).delete(`/faq/${first.body.id}`).set(auth).expect(200);
    expect(await prisma.faqEntry.count()).toBe(1);
  });

  it('trims and drops blank and repeated phrases', async () => {
    const res = await create({
      question: '  Є упаковка?  ',
      phrases: [' пакування ', 'Пакування!', 'є упаковка', '  ', '???'],
      answer: '  Так.  ',
    }).expect(201);
    expect(res.body).toMatchObject({ question: 'Є упаковка?', phrases: ['пакування'], answer: 'Так.' });
  });

  it.each([
    ['a blank question', { question: '   ' }],
    ['a question of punctuation only', { question: '???' }],
    ['a blank answer', { answer: '  ' }],
    ['a long question', { question: 'а'.repeat(FAQ_LIMITS.question + 1) }],
    ['a long answer', { answer: 'а'.repeat(FAQ_LIMITS.answer + 1) }],
    ['a long phrase', { phrases: ['а'.repeat(FAQ_LIMITS.phrase + 1)] }],
    ['too many phrases', { phrases: Array.from({ length: FAQ_LIMITS.phrases + 1 }, (_, i) => `фраза ${i}`) }],
    ['a phrase that is not text', { phrases: [1] }],
    ['phrases that are not a list', { phrases: 'фраза' }],
    ['a null question', { question: null }],
    ['null phrases', { phrases: null }],
    ['a null answer', { answer: null }],
    ['a null enabled', { enabled: null }],
    ['an unknown field', { extra: 1 }],
    ['a slug', { slug: 'delivery' }],
  ])('rejects %s on create and update', async (_, overrides) => {
    await create(overrides).expect(400);
    const entry = await prisma.faqEntry.create({ data: { question: 'наявне', phrases: [], answer: 'так' } });
    await patch(entry.id, overrides).expect(400);
    expect(await prisma.faqEntry.findMany()).toEqual([entry]);
  });

  it.each(['question', 'answer'])('requires %s on create', async (field) => {
    await create({ [field]: undefined }).expect(400);
  });

  it('defaults phrases to none and leaves omitted ones unchanged', async () => {
    const bare = await create({ phrases: undefined }).expect(201);
    expect(bare.body.phrases).toEqual([]);
    await patch(bare.body.id, { phrases: ['пакування'] }).expect(200);
    const updated = await patch(bare.body.id, { answer: 'інакше' }).expect(200);
    expect(updated.body.phrases).toEqual(['пакування']);
  });

  it('rejects a null or malformed sourceQuestionId', async () => {
    await create({ sourceQuestionId: null }).expect(400);
    await create({ sourceQuestionId: 'abc' }).expect(400);
  });

  it.each([
    ['question against question', { question: 'ДОСТАВКА!', phrases: [] }, 'ДОСТАВКА!'],
    ['question against phrase', { question: 'Скільки їде посилка', phrases: [] }, 'Скільки їде посилка'],
    ['phrase against question', { question: 'нове', phrases: ['доставка?'] }, 'доставка?'],
    ['phrase against phrase', { question: 'нове', phrases: ['скільки їде посилка?'] }, 'скільки їде посилка?'],
  ])('refuses a duplicate: %s, disabled entries included', async (_, overrides, text) => {
    await create({ question: 'Доставка', phrases: ['скільки їде посилка'], enabled: false }).expect(201);
    const res = await create(overrides).expect(409);
    expect(res.body).toMatchObject({ code: 'FAQ_DUPLICATE', text });

    const other = await create({ question: 'окреме', phrases: [] }).expect(201);
    const updated = await patch(other.body.id, overrides).expect(409);
    expect(updated.body).toMatchObject({ code: 'FAQ_DUPLICATE', text });
  });

  it('lets an entry keep its own question and phrases on update', async () => {
    const entry = await create().expect(201);
    await patch(entry.body.id, { question: body().question, phrases: body().phrases }).expect(200);
  });

  it('refuses the phrases that mean "my orders"', async () => {
    const taken = `${ORDER_PHRASES[0].toUpperCase()}?`;
    expect((await create({ question: taken }).expect(409)).body).toMatchObject({ code: 'FAQ_DUPLICATE', text: taken });
    expect((await create({ phrases: [taken] }).expect(409)).body).toMatchObject({ code: 'FAQ_DUPLICATE', text: taken });
  });

  it('limits enabled entries but still edits them at the limit', async () => {
    await seedEnabled(FAQ_LIMITS.enabledEntries);
    expect((await create().expect(409)).body.code).toBe('FAQ_LIMIT');

    const disabled = await create({ enabled: false }).expect(201);
    expect((await patch(disabled.body.id, { enabled: true }).expect(409)).body.code).toBe('FAQ_LIMIT');

    const [enabled] = await prisma.faqEntry.findMany({ where: { enabled: true }, take: 1 });
    await patch(enabled.id, { answer: 'інакше', enabled: true }).expect(200);
    await patch(disabled.body.id, { answer: 'інакше' }).expect(200);
  });

  it('keeps parallel creates of one question to a single entry', async () => {
    const statuses = (await Promise.all(Array.from({ length: 5 }, () => create()))).map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409]);
    expect(await prisma.faqEntry.count()).toBe(1);
  });

  it('keeps parallel creates within the enabled limit', async () => {
    await seedEnabled(FAQ_LIMITS.enabledEntries - 1);
    const results = await Promise.all(
      Array.from({ length: 4 }, (_, i) => create({ question: `паралельне ${i}`, phrases: [] })),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    expect(await prisma.faqEntry.count({ where: { enabled: true } })).toBe(FAQ_LIMITS.enabledEntries);
  });

  it('drops a stored phrase that the new question repeats', async () => {
    const entry = await create({ phrases: ['пакування', 'коробка'] }).expect(201);
    const updated = await patch(entry.body.id, { question: 'Пакування?' }).expect(200);
    expect(updated.body.phrases).toEqual(['коробка']);
  });

  it.each([
    ['another entry', 'Доставка'],
    ['the "my orders" phrases', ORDER_PHRASES[0]],
  ])('edits and disables an entry that clashes with %s, but does not enable it', async (_, text) => {
    await prisma.faqEntry.create({ data: { question: 'Доставка', phrases: [], answer: 'так' } });
    const clashing = await prisma.faqEntry.create({ data: { question: 'окреме', phrases: [text], answer: 'так' } });

    await patch(clashing.id, { answer: 'інакше', enabled: true }).expect(200);
    await patch(clashing.id, { enabled: false }).expect(200);
    await patch(clashing.id, { answer: 'ще раз' }).expect(200);
    const res = await patch(clashing.id, { enabled: true }).expect(409);
    expect(res.body).toMatchObject({ code: 'FAQ_DUPLICATE', text });

    await patch(clashing.id, { phrases: [], enabled: true }).expect(200);
  });

  it('answers 200 or 404 when an update races a delete', async () => {
    for (let round = 0; round < 20; round++) {
      const entry = await prisma.faqEntry.create({ data: { question: `гонка ${round}`, phrases: [], answer: 'так' } });
      const [updated, removed] = await Promise.all([
        patch(entry.id, { question: `нова гонка ${round}` }),
        request(server()).delete(`/faq/${entry.id}`).set(auth),
      ]);
      expect([200, 404]).toContain(updated.status);
      expect(removed.status).toBe(200);
    }
  });

  it('makes a delete wait for the FAQ write lock', async () => {
    const entry = await create().expect(201);
    let settled = false;
    let removal: Promise<{ status: number }> | undefined;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('faq_entries'))`;
      removal = request(server())
        .delete(`/faq/${entry.body.id}`)
        .set(auth)
        .then((res) => {
          settled = true;
          return res;
        });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(settled).toBe(false);
    });
    expect((await removal)?.status).toBe(200);
  });

  it('keeps parallel enables within the enabled limit', async () => {
    await seedEnabled(FAQ_LIMITS.enabledEntries - 1);
    const disabled = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        prisma.faqEntry.create({ data: { question: `вимкнене ${i}`, phrases: [], answer: 'так', enabled: false } }),
      ),
    );
    const results = await Promise.all(disabled.map((entry) => patch(entry.id, { enabled: true })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409, 409]);
    expect(await prisma.faqEntry.count({ where: { enabled: true } })).toBe(FAQ_LIMITS.enabledEntries);
  });

  it('creates an entry from a question and removes the question', async () => {
    const source = await question('Чи є подарункова упаковка');
    const kept = await question('інше питання');
    await create({ sourceQuestionId: source.id }).expect(201);
    expect((await prisma.unansweredQuestion.findMany()).map((q) => q.id)).toEqual([kept.id]);

    await create({ question: 'ще одне', phrases: [], sourceQuestionId: source.id }).expect(201);
  });

  it('keeps the question when the entry is refused', async () => {
    const source = await question('нове');
    await create({ question: ORDER_PHRASES[0], sourceQuestionId: source.id }).expect(409);
    expect(await prisma.unansweredQuestion.count()).toBe(1);
  });

  it('lists recent questions, most asked first, then latest', async () => {
    const ago = (days: number) => new Date(Date.now() - days * DAY_MS);
    await question('рідке старіше', { count: 1, lastAskedAt: ago(2) });
    await question('рідке новіше', { count: 1, lastAskedAt: ago(1) });
    await question('часте', { count: 5, lastAskedAt: ago(UNANSWERED_RETENTION_DAYS - 1) });
    await question('прострочене', { count: 9, lastAskedAt: ago(UNANSWERED_RETENTION_DAYS + 1) });

    const res = await request(server()).get('/faq/questions').set(auth).expect(200);
    expect(res.body.map((q: { text: string }) => q.text)).toEqual(['часте', 'рідке новіше', 'рідке старіше']);
    expect(Object.keys(res.body[0]).sort()).toEqual(['count', 'id', 'lastAskedAt', 'text']);
  });

  it('returns at most 100 questions', async () => {
    await prisma.unansweredQuestion.createMany({
      data: Array.from({ length: 101 }, (_, i) => ({ text: `q${i}`, normalized: `q${i}` })),
    });
    const res = await request(server()).get('/faq/questions').set(auth).expect(200);
    expect(res.body).toHaveLength(100);
  });

  it('removes a question', async () => {
    const source = await question('зайве');
    await request(server()).delete(`/faq/questions/${source.id}`).set(auth).expect(200);
    expect(await prisma.unansweredQuestion.count()).toBe(0);
  });

  it('answers 404 for unknown ids', async () => {
    await patch(MISSING_ID, { answer: 'так' }).expect(404);
    await request(server()).delete(`/faq/${MISSING_ID}`).set(auth).expect(404);
    await request(server()).delete(`/faq/questions/${MISSING_ID}`).set(auth).expect(404);
  });
});
