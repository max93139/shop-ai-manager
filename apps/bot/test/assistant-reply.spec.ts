import { InlineKeyboard } from 'grammy';
import type { InlineKeyboardButton } from 'grammy/types';
import {
  AssistantDeps,
  AssistantService,
  FreeTextContext,
  LIMIT_DAY_TEXT,
  LIMIT_MINUTE_TEXT,
  REFUSAL_TEXT,
  SHORTEN_TEXT,
  handleFreeText,
} from '../src/assistant/free-text';
import type { AssistantOutcome } from '../src/assistant/pipeline';

type Reply = { text: string; other?: { reply_markup?: InlineKeyboard; parse_mode?: string } };
const NOW = Date.UTC(2026, 11, 24, 12);

function makeCtx(text = 'чорна куртка до 4000', session: FreeTextContext['session'] = { checkoutStep: 'IDLE' }) {
  const replies: Reply[] = [];
  const ctx: FreeTextContext = {
    chat: { type: 'private' },
    message: { text },
    session,
    reply: async (t, other) => {
      replies.push({ text: t, other });
    },
    replyWithChatAction: jest.fn().mockResolvedValue(true),
  };
  return { ctx, replies };
}

const answer = (over: Partial<Extract<AssistantOutcome, { kind: 'answer' }>> = {}): AssistantOutcome => ({
  kind: 'answer',
  text: 'Є чорна парка.',
  productIds: ['p1', 'p2', 'p3'],
  exact: true,
  dropped: [],
  needsManager: false,
  ...over,
});

function makeService(outcome: AssistantOutcome | Error = answer(), over: Partial<AssistantService> = {}): AssistantService {
  return {
    run: outcome instanceof Error ? jest.fn().mockRejectedValue(outcome) : jest.fn().mockResolvedValue(outcome),
    offers: jest.fn().mockResolvedValue([
      { id: 'p1', name: 'Парка Arctic', minPrice: 3999, maxPrice: 3999, sizesInStock: ['M', 'L'], colours: [{ color: 'Black', sizesInStock: ['M', 'L'] }] },
      { id: 'p3', name: 'Куртка Wind', minPrice: 1200, maxPrice: 1500, sizesInStock: [], colours: [] },
    ]),
    now: () => NOW,
    ...over,
  };
}

function makeDeps(assistant?: AssistantService, over: Partial<AssistantDeps<FreeTextContext>> = {}) {
  const deps: AssistantDeps<FreeTextContext> = {
    matchFaq: jest.fn().mockResolvedValue(null),
    showMyOrders: jest.fn().mockResolvedValue(undefined),
    saveUnanswered: jest.fn().mockResolvedValue(undefined),
    getContacts: jest.fn().mockResolvedValue({ supportPhone: '+380501112233', supportEmail: 'help@shop.test' }),
    listTopics: jest.fn().mockResolvedValue([]),
    findAnswer: jest.fn().mockResolvedValue(null),
    assistant,
    ...over,
  };
  return deps;
}

const buttons = (keyboard?: InlineKeyboard): InlineKeyboardButton.CallbackButton[] =>
  (keyboard?.inline_keyboard ?? []).flat() as InlineKeyboardButton.CallbackButton[];

let errorLog: jest.SpyInstance;
beforeEach(() => {
  errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('assistant replies', () => {
  it('answers in plain text with fresh prices and stock and a button per product, skipping deleted ones', async () => {
    const { ctx, replies } = makeCtx();
    const service = makeService();

    await handleFreeText(ctx, makeDeps(service));

    expect(service.run).toHaveBeenCalledWith('чорна куртка до 4000');
    expect(service.offers).toHaveBeenCalledWith(['p1', 'p2', 'p3']);
    expect(replies).toHaveLength(1);
    const [reply] = replies;
    expect(reply.other?.parse_mode).toBeUndefined();
    expect(reply.text.startsWith('Є чорна парка.')).toBe(true);
    expect(reply.text).toContain('Парка Arctic — 3999 ₴, Black: M, L');
    expect(reply.text).toContain('Куртка Wind — від 1200 ₴, немає в наявності');
    expect(reply.text).not.toContain('Точного збігу');
    expect(buttons(reply.other?.reply_markup).map((b) => b.callback_data)).toEqual(['prod_sel_p1', 'prod_sel_p3']);
  });

  it('lists at most six sizes in stock', async () => {
    const { ctx, replies } = makeCtx();
    const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL'];
    const offers = [{ id: 'p1', name: 'Парка Arctic', minPrice: 3999, maxPrice: 3999, sizesInStock: sizes, colours: [{ color: 'Black', sizesInStock: sizes }] }];
    await handleFreeText(ctx, makeDeps(makeService(answer({ productIds: ['p1'] }), { offers: jest.fn().mockResolvedValue(offers) })));
    expect(replies[0].text).toContain('Парка Arctic — 3999 ₴, Black: XS, S, M, L, XL, XXL…');
  });

  const twoColours = {
    id: 'p1',
    name: 'Парка Arctic',
    minPrice: 3999,
    maxPrice: 3999,
    sizesInStock: ['L', 'M', 'S'],
    colours: [
      { color: 'Black', sizesInStock: ['L', 'S'] },
      { color: 'White', sizesInStock: ['M'] },
      { color: 'Mustard', sizesInStock: [] },
    ],
  };
  const oneColour = { ...twoColours, sizesInStock: ['M'], colours: [{ color: 'White', sizesInStock: ['M'] }] };

  const oneInStock = {
    ...oneColour,
    colours: [
      { color: 'White', sizesInStock: ['M'] },
      { color: 'Olive', sizesInStock: [] },
    ],
  };
  const soldOut = { ...oneInStock, sizesInStock: [], colours: [{ color: 'White', sizesInStock: [] }] };
  const blackOnly = { ...oneColour, colours: [{ color: 'Black', sizesInStock: ['M'] }] };
  const mixed = 'в наявності (в різних кольорах): L, M, S';

  it.each([
    ['парка', oneInStock, 'White: M'],
    ['чорна парка', oneInStock, 'White: M'],
    ['чорна парка', soldOut, 'немає в наявності'],
    ['не чорна парка', twoColours, mixed],
    ['парка крім чорної', twoColours, mixed],
    ['куртка кроме черной', twoColours, mixed],
    ['парка окрім чорної', twoColours, mixed],
    ['не темно-синя парка', oneColour, 'White: M'],
    ['не чорна, а біла парка', twoColours, mixed],
    ['парка крім mustard', twoColours, mixed],
    ['не чорна парка', oneInStock, 'White: M'],
    ['не дорожче 4000 чорна парка', twoColours, mixed],
    ['парка, мій нік @black_fox', twoColours, mixed],
    ['є рожева парка?', blackOnly, 'Black: M'],
    ['є парка pink?', blackOnly, 'Black: M'],
    ['не чорна, а біла є?', blackOnly, 'Black: M'],
    ['не хочу чорну парку', twoColours, mixed],
    ['чорна парка M', twoColours, 'Black: L, S'],
    ['белая парка', twoColours, 'White: M'],
    ['парка mustard', twoColours, 'Mustard: немає в наявності'],
    ['чорна чи біла парка', twoColours, 'Black: L, S; White: M'],
    ['парка', twoColours, 'в наявності (в різних кольорах): L, M, S'],
    ['червона парка', twoColours, 'в наявності (в різних кольорах): L, M, S'],
    ['парка', oneColour, 'White: M'],
    ['чорна парка', oneColour, 'White: M'],
  ])('shows the stock of the colour "%s" asks about', async (question, offer, stock) => {
    const { ctx, replies } = makeCtx(question);
    const offers = jest.fn().mockResolvedValue([offer]);

    await handleFreeText(ctx, makeDeps(makeService(answer({ text: 'Білої немає.', productIds: ['p1'] }), { offers })));

    expect(replies[0].text.split('\n').at(-1)).toBe(`• Парка Arctic — 3999 ₴, ${stock}`);
  });

  it('says plainly that the shown products are only close to what was asked', async () => {
    const { ctx, replies } = makeCtx();
    await handleFreeText(ctx, makeDeps(makeService(answer({ exact: false }))));
    expect(replies[0].text).toContain('Точного збігу немає');
  });

  it('keeps the message and the buttons within Telegram limits', async () => {
    const { ctx, replies } = makeCtx();
    const id = 'f'.repeat(36);
    const offers = Array.from({ length: 5 }, (_, i) => ({
      id: `${id.slice(1)}${i}`,
      name: 'Дуже довга назва товару '.repeat(20),
      minPrice: 1,
      maxPrice: 1,
      sizesInStock: ['M'],
      colours: [],
    }));
    const service = makeService(answer({ text: 'а'.repeat(1500), productIds: offers.map((o) => o.id) }), { offers: jest.fn().mockResolvedValue(offers) });

    await handleFreeText(ctx, makeDeps(service));

    expect(replies[0].text.length).toBeLessThanOrEqual(4096);
    expect(buttons(replies[0].other?.reply_markup)).toHaveLength(5);
    for (const button of buttons(replies[0].other?.reply_markup)) {
      expect(Buffer.byteLength(button.callback_data)).toBeLessThanOrEqual(64);
      expect(button.text.length).toBeLessThanOrEqual(64);
    }
  });

  it('sends the fixed refusal with the catalog button', async () => {
    const { ctx, replies } = makeCtx('яка погода');
    await handleFreeText(ctx, makeDeps(makeService({ kind: 'refusal', dropped: [] })));

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toBe(REFUSAL_TEXT);
    expect(buttons(replies[0].other?.reply_markup).map((b) => b.callback_data)).toEqual(['cat_list']);
  });

  it.each([
    ['a failed request', makeService({ kind: 'failed', reason: 'timeout' })],
    ['an error in the assistant', makeService(new Error('Taras 0671234567'))],
    ['a failed fresh read', makeService(answer(), { offers: jest.fn().mockRejectedValue(new Error('db down')) })],
  ])('falls back to the manager contacts after %s, logging no text', async (_, service) => {
    const { ctx, replies } = makeCtx('куртка для Тараса 0671234567');

    await handleFreeText(ctx, makeDeps(service));

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain('+380501112233');
    const logged = JSON.stringify(errorLog.mock.calls);
    expect(logged).not.toContain('0671234567');
    expect(logged).not.toContain('Тараса');
  });

  it('logs a rejected answer by its reason only', async () => {
    const { ctx } = makeCtx();
    await handleFreeText(ctx, makeDeps(makeService({ kind: 'failed', reason: 'number' })));
    expect(errorLog).toHaveBeenCalledWith('Assistant answer not used:', 'number');
  });

  it('answers even when "typing" cannot be shown', async () => {
    const { ctx, replies } = makeCtx();
    ctx.replyWithChatAction = jest.fn().mockRejectedValue(new Error('403'));
    await handleFreeText(ctx, makeDeps(makeService()));

    const throwing = makeCtx();
    throwing.ctx.replyWithChatAction = () => {
      throw new Error('sync');
    };
    await handleFreeText(throwing.ctx, makeDeps(makeService()));

    expect(replies).toHaveLength(1);
    expect(throwing.replies).toHaveLength(1);
  });

  it('falls back without the assistant when there is no key', async () => {
    const { ctx, replies } = makeCtx();
    await handleFreeText(ctx, makeDeps(undefined));

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain('+380501112233');
  });

  it('asks to shorten a question over 500 characters without asking anyone', async () => {
    const { ctx, replies } = makeCtx('куртка '.repeat(80));
    const deps = makeDeps(makeService());

    await handleFreeText(ctx, deps);

    expect(replies).toEqual([{ text: SHORTEN_TEXT, other: undefined }]);
    expect(deps.matchFaq).not.toHaveBeenCalled();
    expect(deps.assistant?.run).not.toHaveBeenCalled();
  });

  it('gives a question over 500 characters the fallback with contacts when the assistant is off', async () => {
    const { ctx, replies } = makeCtx('куртка '.repeat(80));
    await handleFreeText(ctx, makeDeps(undefined));

    expect(replies).toHaveLength(1);
    expect(replies[0].text).not.toBe(SHORTEN_TEXT);
    expect(replies[0].text).toContain('+380501112233');
  });

  it('falls back when the answer is empty without its Markdown', async () => {
    const { ctx, replies } = makeCtx();
    await handleFreeText(ctx, makeDeps(makeService(answer({ text: '' }))));

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain('+380501112233');
  });
});

describe('unanswered questions', () => {
  const QUESTION = 'чи є подарункова упаковка';
  const brokenOffers = { offers: jest.fn().mockRejectedValue(new Error('db down')) };
  const failedLookup = { matchFaq: jest.fn().mockRejectedValue(new Error('db down')) };

  it.each<[string, AssistantService | undefined]>([
    ['there is no match and the assistant is off', undefined],
    ['the request fails', makeService({ kind: 'failed', reason: 'timeout' })],
    ['the guards reject the answer', makeService({ kind: 'failed', reason: 'number' })],
    ['the assistant throws', makeService(new Error('boom'))],
    ['the fresh read of the products fails', makeService(answer(), brokenOffers)],
    ['the answer is empty', makeService(answer({ text: ' ' }))],
    ['the answer needs a manager', makeService(answer({ needsManager: true, productIds: [] }))],
  ])('saves the question once, after the reply, when %s', async (_, service) => {
    const { ctx, replies } = makeCtx(` ${QUESTION} `);
    const repliesAtSave: number[] = [];
    const saveUnanswered = jest.fn(async () => repliesAtSave.push(replies.length));

    await handleFreeText(ctx, makeDeps(service, { saveUnanswered }));

    expect(saveUnanswered.mock.calls).toEqual([[QUESTION]]);
    expect(repliesAtSave).toEqual([1]);
  });

  const matched = (match: unknown) => ({ matchFaq: jest.fn().mockResolvedValue(match) });
  const limited = { checkoutStep: 'IDLE', assistant: { asked: Array.from({ length: 5 }, () => NOW) } };

  it.each<[string, AssistantService | undefined, Partial<AssistantDeps<FreeTextContext>>, Partial<FreeTextContext>]>([
    ['an answer from the data', makeService(), {}, {}],
    ['a refusal', makeService({ kind: 'refusal', dropped: [] }), {}, {}],
    ['a ready answer', undefined, matched({ kind: 'faq', entry: { answer: 'НП' } }), {}],
    ['the orders', undefined, matched({ kind: 'orders' }), {}],
    ['a failed lookup with the assistant off', undefined, failedLookup, {}],
    ['a failed lookup and a failed assistant', makeService({ kind: 'failed', reason: 'timeout' }), failedLookup, {}],
    ['a failed lookup and an answer that needs a manager', makeService(answer({ needsManager: true })), failedLookup, {}],
    ['a question over the limit', makeService(), {}, { session: limited }],
    ['an order being placed', undefined, {}, { session: { checkoutStep: 'AWAITING_PHONE' } }],
    ['a group chat', undefined, {}, { chat: { type: 'group' } }],
    ['a command', undefined, {}, { message: { text: '/unknown' } }],
    ['a too long question', makeService(), {}, { message: { text: 'а'.repeat(501) } }],
    ['a too long question with the assistant off', undefined, {}, { message: { text: 'а'.repeat(501) } }],
  ])('does not save after %s', async (_, service, over, ctxOver) => {
    const deps = makeDeps(service, over);
    await handleFreeText({ ...makeCtx(QUESTION).ctx, ...ctxOver }, deps);
    expect(deps.saveUnanswered).not.toHaveBeenCalled();
  });

  it('saves at most five questions a minute with the assistant off and still sends the fallback', async () => {
    const { ctx, replies } = makeCtx(QUESTION);
    const deps = makeDeps(undefined);

    for (let i = 0; i < 6; i++) await handleFreeText(ctx, deps);

    expect(deps.saveUnanswered).toHaveBeenCalledTimes(5);
    expect(ctx.session.assistant?.asked).toHaveLength(5);
    expect(replies).toHaveLength(6);
    expect(replies[5]).toEqual(replies[0]);
  });

  it('saves nothing after 30 questions in 24 hours with the assistant off', async () => {
    const asked = Array.from({ length: 30 }, (_, i) => Date.now() - (i + 1) * 30 * 60_000);
    const { ctx, replies } = makeCtx(QUESTION, { checkoutStep: 'IDLE', assistant: { asked } });
    const deps = makeDeps(undefined);

    await handleFreeText(ctx, deps);

    expect(deps.saveUnanswered).not.toHaveBeenCalled();
    expect(replies).toHaveLength(1);
  });

  it('does not save when the reply was not sent', async () => {
    const { ctx } = makeCtx(QUESTION);
    ctx.reply = jest.fn().mockRejectedValue(new Error('403'));
    const deps = makeDeps(undefined);

    await expect(handleFreeText(ctx, deps)).rejects.toThrow('403');
    expect(deps.saveUnanswered).not.toHaveBeenCalled();
  });

  it.each([undefined, makeService(answer({ needsManager: true, productIds: [] }))])('keeps the reply when the save fails', async (service) => {
    const { ctx, replies } = makeCtx(QUESTION);
    const saveUnanswered = jest.fn().mockRejectedValue(new Error('db down'));

    await expect(handleFreeText(ctx, makeDeps(service, { saveUnanswered }))).resolves.toBeUndefined();

    expect(saveUnanswered).toHaveBeenCalledTimes(1);
    expect(replies).toHaveLength(1);
  });

  it('sends the same text whether or not the answer needs a manager', async () => {
    const [plain, manager] = [makeCtx(QUESTION), makeCtx(QUESTION)];
    await handleFreeText(plain.ctx, makeDeps(makeService(answer())));
    await handleFreeText(manager.ctx, makeDeps(makeService(answer({ needsManager: true }))));
    expect(manager.replies).toEqual(plain.replies);
  });
});

describe('assistant limits', () => {
  it('counts a question when the request is made, even if it fails', async () => {
    const { ctx } = makeCtx();
    await handleFreeText(ctx, makeDeps(makeService({ kind: 'failed', reason: 'timeout' })));
    expect(ctx.session.assistant).toEqual({ asked: [NOW] });
  });

  it('does not count ready answers', async () => {
    const { ctx } = makeCtx('доставка');
    const deps = makeDeps(makeService(), { matchFaq: jest.fn().mockResolvedValue({ kind: 'faq', entry: { answer: 'НП' } }) });

    await handleFreeText(ctx, deps);

    expect(ctx.session.assistant).toBeUndefined();
    expect(deps.assistant?.run).not.toHaveBeenCalled();
  });

  it('refuses the sixth question in a minute without counting it, also after a restart', async () => {
    const service = makeService();
    let stored = JSON.stringify({ checkoutStep: 'IDLE' });
    for (let i = 0; i < 5; i++) {
      const { ctx } = makeCtx('куртка', JSON.parse(stored));
      await handleFreeText(ctx, makeDeps(service));
      stored = JSON.stringify(ctx.session);
    }

    const { ctx, replies } = makeCtx('куртка', JSON.parse(stored));
    await handleFreeText(ctx, makeDeps(service));

    expect(service.run).toHaveBeenCalledTimes(5);
    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain(LIMIT_MINUTE_TEXT);
    expect(replies[0].text).toContain('+380501112233');
    expect(buttons(replies[0].other?.reply_markup).at(-1)?.callback_data).toBe('cat_list');
    expect(ctx.session.assistant?.asked).toHaveLength(5);
  });

  it('refuses after 30 questions in 24 hours', async () => {
    const asked = Array.from({ length: 30 }, (_, i) => NOW - (i + 1) * 30 * 60_000);
    const { ctx, replies } = makeCtx('куртка', { checkoutStep: 'IDLE', assistant: { asked } });
    const service = makeService();

    await handleFreeText(ctx, makeDeps(service));

    expect(service.run).not.toHaveBeenCalled();
    expect(replies[0].text).toContain(LIMIT_DAY_TEXT);
  });

  it('still gives ready answers after the limit', async () => {
    const asked = Array.from({ length: 5 }, () => NOW);
    const { ctx, replies } = makeCtx('доставка', { checkoutStep: 'IDLE', assistant: { asked } });
    const deps = makeDeps(makeService(), { matchFaq: jest.fn().mockResolvedValue({ kind: 'faq', entry: { answer: 'НП' } }) });

    await handleFreeText(ctx, deps);

    expect(replies).toEqual([{ text: 'НП', other: undefined }]);
  });
});
