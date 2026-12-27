import { InlineKeyboard } from 'grammy';
import type { InlineKeyboardButton } from 'grammy/types';
import {
  AssistantDeps,
  FaqTopic,
  FreeTextContext,
  TopicContext,
  answerFaqTopic,
  handleFreeText,
  sendFaqTopics,
} from '../src/assistant/free-text';

type Reply = { text: string; other?: { reply_markup?: InlineKeyboard; parse_mode?: string } };

function makeCtx(overrides: Partial<FreeTextContext> = {}) {
  const replies: Reply[] = [];
  const answered: number[] = [];
  const ctx: FreeTextContext & TopicContext = {
    chat: { type: 'private' },
    message: { text: 'скільки коштує доставка' },
    session: { checkoutStep: 'IDLE' },
    reply: async (text, other) => {
      replies.push({ text, other });
    },
    answerCallbackQuery: async () => {
      answered.push(1);
    },
    ...overrides,
  };
  return { ctx, replies, answered };
}

const topics: FaqTopic[] = [
  { slug: 'delivery', label: 'Доставка' },
  { slug: 'payment', label: 'Оплата' },
  { slug: 'returns', label: 'Повернення' },
];

function makeDeps(overrides: Partial<AssistantDeps<FreeTextContext>> = {}) {
  const deps: AssistantDeps<FreeTextContext> = {
    matchFaq: jest.fn().mockResolvedValue(null),
    showMyOrders: jest.fn().mockResolvedValue(undefined),
    saveUnanswered: jest.fn().mockResolvedValue(undefined),
    getContacts: jest.fn().mockResolvedValue({ supportPhone: '+380501112233', supportEmail: 'help@shop.test' }),
    listTopics: jest.fn().mockResolvedValue(topics),
    findAnswer: jest.fn().mockResolvedValue(null),
    ...overrides,
  };
  return deps;
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const buttons = (keyboard?: InlineKeyboard): InlineKeyboardButton[] => (keyboard?.inline_keyboard ?? []).flat();

describe('handleFreeText', () => {
  it('replies with the matched answer as plain text', async () => {
    const { ctx, replies } = makeCtx();
    const entry = { answer: 'Нова Пошта, 1–3 дні *без* Markdown' };
    const deps = makeDeps({ matchFaq: jest.fn().mockResolvedValue({ kind: 'faq', entry }) });

    await handleFreeText(ctx, deps);

    expect(deps.matchFaq).toHaveBeenCalledWith('скільки коштує доставка');
    expect(replies).toHaveLength(1);
    expect(replies[0].text).toBe(entry.answer);
    expect(replies[0].other?.parse_mode).toBeUndefined();
  });

  it('shows the orders when the question is about an order', async () => {
    const { ctx, replies } = makeCtx();
    const deps = makeDeps({ matchFaq: jest.fn().mockResolvedValue({ kind: 'orders' }) });

    await handleFreeText(ctx, deps);

    expect(deps.showMyOrders).toHaveBeenCalledWith(ctx);
    expect(replies).toHaveLength(0);
  });

  it('falls back with the manager contacts, the topic buttons and the catalog', async () => {
    const { ctx, replies } = makeCtx({ message: { text: 'яка погода' } });

    await handleFreeText(ctx, makeDeps());

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain('+380501112233');
    expect(replies[0].text).toContain('help@shop.test');
    expect(replies[0].other?.parse_mode).toBeUndefined();
    expect(buttons(replies[0].other?.reply_markup)).toEqual([
      expect.objectContaining({ text: 'Доставка', callback_data: 'faq_delivery' }),
      expect.objectContaining({ text: 'Оплата', callback_data: 'faq_payment' }),
      expect.objectContaining({ text: 'Повернення', callback_data: 'faq_returns' }),
      expect.objectContaining({ callback_data: 'cat_list' }),
    ]);
  });

  it('says the manager is available when there are no contacts', async () => {
    const { ctx, replies } = makeCtx();
    const deps = makeDeps({ getContacts: jest.fn().mockResolvedValue({ supportPhone: '', supportEmail: '' }) });

    await handleFreeText(ctx, deps);

    expect(replies[0].text).toContain("менеджер на зв'язку");
  });

  it('falls back when the contacts or the topics cannot be loaded', async () => {
    const { ctx, replies } = makeCtx();
    const deps = makeDeps({
      getContacts: jest.fn().mockRejectedValue(new Error('db down')),
      listTopics: jest.fn().mockRejectedValue(new Error('db down')),
    });

    await handleFreeText(ctx, deps);

    expect(replies).toHaveLength(1);
    expect(replies[0].text).toContain("менеджер на зв'язку");
    expect(buttons(replies[0].other?.reply_markup)).toEqual([expect.objectContaining({ callback_data: 'cat_list' })]);
  });

  it('falls back when the database fails during matching', async () => {
    const { ctx, replies } = makeCtx();
    const deps = makeDeps({ matchFaq: jest.fn().mockRejectedValue(new Error('db down')) });

    await handleFreeText(ctx, deps);

    expect(replies).toHaveLength(1);
    expect(deps.showMyOrders).not.toHaveBeenCalled();
    expect(buttons(replies[0].other?.reply_markup).at(-1)).toMatchObject({ callback_data: 'cat_list' });
  });

  it.each(['group', 'supergroup', 'channel'])('stays silent in a %s chat', async (type) => {
    const { ctx, replies } = makeCtx({ chat: { type } });
    const deps = makeDeps();

    await handleFreeText(ctx, deps);

    expect(replies).toHaveLength(0);
    expect(deps.matchFaq).not.toHaveBeenCalled();
  });

  it('stays silent while an order is being placed', async () => {
    const { ctx, replies } = makeCtx({ session: { checkoutStep: 'AWAITING_PHONE' } });
    const deps = makeDeps();

    await handleFreeText(ctx, deps);

    expect(replies).toHaveLength(0);
    expect(deps.matchFaq).not.toHaveBeenCalled();
  });

  it('ignores unknown commands and empty text', async () => {
    const deps = makeDeps();
    for (const text of ['/unknown', '   ', undefined]) {
      const { ctx, replies } = makeCtx({ message: { text } });
      await handleFreeText(ctx, deps);
      expect(replies).toHaveLength(0);
    }
    expect(deps.matchFaq).not.toHaveBeenCalled();
  });
});

describe('sendFaqTopics', () => {
  it('sends the topic buttons in one message', async () => {
    const { ctx, replies } = makeCtx();

    await sendFaqTopics(ctx, makeDeps());

    expect(replies).toHaveLength(1);
    expect(buttons(replies[0].other?.reply_markup).map((b) => 'callback_data' in b && b.callback_data)).toEqual([
      'faq_delivery',
      'faq_payment',
      'faq_returns',
    ]);
  });

  it('sends nothing when no topic is enabled or the database fails', async () => {
    for (const listTopics of [jest.fn().mockResolvedValue([]), jest.fn().mockRejectedValue(new Error('db down'))]) {
      const { ctx, replies } = makeCtx();
      await sendFaqTopics(ctx, makeDeps({ listTopics }));
      expect(replies).toHaveLength(0);
    }
  });
});

describe('answerFaqTopic', () => {
  it('answers the callback query and sends the answer', async () => {
    const { ctx, replies, answered } = makeCtx();
    const deps = makeDeps({ findAnswer: jest.fn().mockResolvedValue('Відповідь про доставку') });

    await answerFaqTopic(ctx, 'delivery', deps);

    expect(deps.findAnswer).toHaveBeenCalledWith('delivery');
    expect(answered).toHaveLength(1);
    expect(replies.map((r) => r.text)).toEqual(['Відповідь про доставку']);
  });

  it('answers the callback query and falls back when the entry was disabled or deleted', async () => {
    const { ctx, replies, answered } = makeCtx();
    const deps = makeDeps({ findAnswer: jest.fn().mockResolvedValue(null) });

    await answerFaqTopic(ctx, 'delivery', deps);

    expect(answered).toHaveLength(1);
    expect(replies).toHaveLength(1);
    expect(deps.saveUnanswered).not.toHaveBeenCalled();
    expect(buttons(replies[0].other?.reply_markup).at(-1)).toMatchObject({ callback_data: 'cat_list' });
  });

  it('does not throw when the database fails', async () => {
    const { ctx, replies, answered } = makeCtx();
    const deps = makeDeps({ findAnswer: jest.fn().mockRejectedValue(new Error('db down')) });

    await expect(answerFaqTopic(ctx, 'delivery', deps)).resolves.toBeUndefined();

    expect(answered).toHaveLength(1);
    expect(replies).toHaveLength(1);
  });
});
