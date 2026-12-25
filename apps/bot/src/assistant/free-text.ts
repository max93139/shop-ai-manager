import { InlineKeyboard } from 'grammy';
import { describeError } from '../bot-error';
import type { FaqMatch } from './faq';

export interface FaqTopic {
  slug: string;
  label: string;
}

export interface TopicContext {
  answerCallbackQuery(): Promise<unknown>;
  reply(text: string, other?: { reply_markup?: InlineKeyboard }): Promise<unknown>;
}

export interface FreeTextContext {
  chat?: { type: string };
  message?: { text?: string };
  session: { checkoutStep: string };
  reply(text: string, other?: { reply_markup?: InlineKeyboard }): Promise<unknown>;
}

export interface TopicDeps {
  getContacts(): Promise<{ supportPhone: string; supportEmail: string } | null>;
  listTopics(): Promise<FaqTopic[]>;
  findAnswer(slug: string): Promise<string | null>;
}

export interface AssistantDeps<C> extends TopicDeps {
  matchFaq(text: string): Promise<FaqMatch | null>;
  showMyOrders(ctx: C): Promise<unknown>;
}

const TOPICS_PER_ROW = 2;

function topicRows(topics: FaqTopic[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  topics.forEach((topic, index) => {
    keyboard.text(topic.label, `faq_${topic.slug}`);
    if ((index + 1) % TOPICS_PER_ROW === 0) keyboard.row();
  });
  return keyboard;
}

/** Topics that can be shown; a database failure only hides the buttons. */
async function safeTopics(deps: TopicDeps): Promise<FaqTopic[]> {
  try {
    return await deps.listTopics();
  } catch (err) {
    console.error('Failed to load FAQ topics:', err);
    return [];
  }
}

/** Reply for a question without a ready answer: how to reach a manager, the topic buttons and the catalog. */
async function sendFallback(ctx: Pick<TopicContext, 'reply'>, deps: TopicDeps): Promise<void> {
  const contacts = await deps.getContacts().catch(() => null);
  const lines = [contacts?.supportPhone && `📞 ${contacts.supportPhone}`, contacts?.supportEmail && `✉️ ${contacts.supportEmail}`].filter(
    Boolean,
  );
  const manager = lines.length
    ? `Це питання краще уточнити в менеджера:\n${lines.join('\n')}`
    : "Це питання краще уточнити в менеджера: наш менеджер на зв'язку.";

  const topics = await safeTopics(deps);
  const keyboard = topicRows(topics);
  if (topics.length % TOPICS_PER_ROW !== 0) keyboard.row();
  keyboard.text('🛍 Каталог', 'cat_list');

  await ctx.reply(
    `Не знайшов готової відповіді на це питання.\n\n${manager}\n\nАбо оберіть тему чи відкрийте каталог.`,
    { reply_markup: keyboard },
  );
}

/**
 * Answers a free-text message from a customer who is not placing an order: a ready answer, their orders,
 * or the fallback. Silent in group chats, during checkout and for commands.
 */
export async function handleFreeText<C extends FreeTextContext>(ctx: C, deps: AssistantDeps<C>): Promise<void> {
  if (ctx.chat?.type !== 'private' || ctx.session.checkoutStep !== 'IDLE') return;
  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return;

  let match: FaqMatch | null = null;
  try {
    match = await deps.matchFaq(text);
  } catch (err) {
    console.error('FAQ lookup failed:', describeError(err));
  }

  if (match?.kind === 'faq') {
    await ctx.reply(match.entry.answer);
  } else if (match?.kind === 'orders') {
    await deps.showMyOrders(ctx);
  } else {
    await sendFallback(ctx, deps);
  }
}

/** Sends the topic buttons as their own message; nothing when no topic is enabled. */
export async function sendFaqTopics(ctx: Pick<TopicContext, 'reply'>, deps: TopicDeps): Promise<void> {
  const topics = await safeTopics(deps);
  if (topics.length === 0) return;
  await ctx.reply('Часті питання. Оберіть тему:', { reply_markup: topicRows(topics) });
}

/** Answers a topic button; an entry disabled or deleted since the button was shown leads to the fallback. */
export async function answerFaqTopic(ctx: TopicContext, slug: string, deps: TopicDeps): Promise<void> {
  await ctx.answerCallbackQuery().catch(() => undefined);

  let answer: string | null = null;
  try {
    answer = await deps.findAnswer(slug);
  } catch (err) {
    console.error('FAQ topic lookup failed:', err);
  }

  if (answer) {
    await ctx.reply(answer);
  } else {
    await sendFallback(ctx, deps);
  }
}
