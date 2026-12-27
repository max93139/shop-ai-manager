import { InlineKeyboard } from 'grammy';
import { describeError } from '../bot-error';
import type { FaqMatch } from './faq';
import { checkLimit, recordQuestion } from './limits';
import { normalize } from '@shop-ai/types';
import type { AssistantOutcome } from './pipeline';
import { parseQuery } from './query';
import { withoutPersonalData } from './redact';
import { MAX_QUESTION } from './unanswered';

const MESSAGE_LIMIT = 4096;
const CALLBACK_LIMIT = 64;
const LINE_NAME_LIMIT = 80;
const BUTTON_NAME_LIMIT = 40;
const SHOWN_SIZES = 6;

export const SHORTEN_TEXT = 'Питання задовге. Напишіть, будь ласка, коротше: до 500 символів.';
export const REFUSAL_TEXT =
  'Я відповідаю лише на питання про товари та умови нашого магазину. Перегляньте каталог або оберіть тему в «Допомога».';
export const LIMIT_MINUTE_TEXT = 'Забагато питань за хвилину, спробуйте трохи згодом.';
export const LIMIT_DAY_TEXT = 'На сьогодні ліміт питань до асистента вичерпано.';
export const NO_MATCH_TEXT = 'Не знайшов готової відповіді на це питання.';

export interface Offer {
  id: string;
  name: string;
  minPrice: number;
  maxPrice: number;
  /** Sizes with stock, without repeats, in the order the variants were added; empty when nothing is in stock. */
  sizesInStock: string[];
  /** Every colour of the product, spelled as first stored, with its sizes in stock. */
  colours: { color: string; sizesInStock: string[] }[];
}

export interface AssistantService {
  run(question: string): Promise<AssistantOutcome>;
  offers(ids: string[]): Promise<Offer[]>;
  now(): number;
}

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
  session: { checkoutStep: string; assistant?: { asked: number[] } };
  replyWithChatAction?(action: 'typing'): Promise<unknown>;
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
  /** Keeps a question the bot could not answer for the manager. */
  saveUnanswered(question: string): Promise<unknown>;
  assistant?: AssistantService;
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
async function sendFallback(ctx: Pick<TopicContext, 'reply'>, deps: TopicDeps, intro = NO_MATCH_TEXT): Promise<void> {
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
    `${intro}\n\n${manager}\n\nАбо оберіть тему чи відкрийте каталог.`,
    { reply_markup: keyboard },
  );
}

const cut = (text: string, limit: number) => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);

/** "друкує…" while the model answers; it is only a hint, so its failure is ignored. */
function showTyping(ctx: FreeTextContext): void {
  Promise.resolve()
    .then(() => ctx.replyWithChatAction?.('typing'))
    .catch(() => undefined);
}

/** "M, L" with at most `SHOWN_SIZES` sizes. */
function sizeList(sizes: string[]): string {
  return `${sizes.slice(0, SHOWN_SIZES).join(', ')}${sizes.length > SHOWN_SIZES ? '…' : ''}`;
}

const TURNS_AWAY = new Set(['не', 'крім', 'окрім', 'кроме']);
/**
 * Colour names, as the shop may store them, that the question asks for; none when it turns anything away
 * ("крім чорної"), so the line never narrows to a refused colour.
 */
function askedColours(question: string): Set<string> {
  const text = withoutPersonalData(question);
  if (normalize(text).split(' ').some((token) => TURNS_AWAY.has(token))) return new Set();
  // Colour names only the database knows are left among the unknown words.
  const { colors, words } = parseQuery(text);
  return new Set([...colors, ...words]);
}

/**
 * The stock of the asked colours the product has, each named. Otherwise the only colour in stock is named, and
 * sizes of several colours are marked as such.
 */
function stockLine({ sizesInStock, colours }: Offer, asked: Set<string>): string {
  const none = 'немає в наявності';
  const matched = colours.filter((colour) => asked.has(colour.color.toLowerCase()));
  if (matched.length > 0) {
    return matched.map((c) => `${c.color}: ${c.sizesInStock.length > 0 ? sizeList(c.sizesInStock) : none}`).join('; ');
  }
  if (sizesInStock.length === 0) return none;
  const stocked = colours.filter((colour) => colour.sizesInStock.length > 0);
  if (stocked.length === 1) return `${stocked[0].color}: ${sizeList(sizesInStock)}`;
  return `в наявності (в різних кольорах): ${sizeList(sizesInStock)}`;
}

/** The model's text with the products under it, their prices and stock read again from the database. */
async function answerReply(
  outcome: Extract<AssistantOutcome, { kind: 'answer' }>,
  question: string,
  assistant: AssistantService,
) {
  const offers = outcome.productIds.length > 0 ? await assistant.offers(outcome.productIds) : [];
  const byId = new Map(offers.map((offer) => [offer.id, offer]));
  // A product deleted since the search is missing from the fresh read and is left out.
  const shown = outcome.productIds.flatMap((id) => byId.get(id) ?? []);

  const asked = askedColours(question);

  const keyboard = new InlineKeyboard();
  const lines = shown.map((offer) => {
    const price = offer.minPrice === offer.maxPrice ? `${offer.minPrice} ₴` : `від ${offer.minPrice} ₴`;
    const stock = stockLine(offer, asked);
    const data = `prod_sel_${offer.id}`;
    if (Buffer.byteLength(data) <= CALLBACK_LIMIT) keyboard.text(`🛍 ${cut(offer.name, BUTTON_NAME_LIMIT)}`, data).row();
    return `• ${cut(offer.name, LINE_NAME_LIMIT)} — ${price}, ${stock}`;
  });

  const parts = [outcome.text];
  if (lines.length > 0) parts.push([outcome.exact ? 'Товари:' : 'Точного збігу немає, ось схожі товари:', ...lines].join('\n'));
  return { text: cut(parts.join('\n\n'), MESSAGE_LIMIT), keyboard };
}

/**
 * Asks the assistant within the customer's limits and sends exactly one reply: the answer, the fixed refusal,
 * or the fallback when the assistant fails. Only the reason of a failure is logged. Returns whether the question
 * is left for a manager: the assistant failed or had no answer in the shop's data.
 */
async function answerWithAssistant<C extends FreeTextContext>(
  ctx: C,
  text: string,
  deps: AssistantDeps<C>,
  assistant: AssistantService,
): Promise<boolean> {
  const now = assistant.now();
  const verdict = checkLimit(ctx.session.assistant?.asked, now);
  if (verdict !== 'ok') {
    await sendFallback(ctx, deps, verdict === 'minute' ? LIMIT_MINUTE_TEXT : LIMIT_DAY_TEXT);
    return false;
  }
  ctx.session.assistant = { asked: recordQuestion(ctx.session.assistant?.asked, now) };
  showTyping(ctx);

  let reply: { text: string; keyboard: InlineKeyboard } | null = null;
  let needsManager = false;
  try {
    const outcome = await assistant.run(text);
    if (outcome.kind !== 'failed' && outcome.dropped.length > 0) {
      console.error('Assistant named products that were not found:', outcome.dropped.length);
    }
    if (outcome.kind === 'refusal') reply = { text: REFUSAL_TEXT, keyboard: new InlineKeyboard().text('🛍 Каталог', 'cat_list') };
    else if (outcome.kind === 'answer' && outcome.text.trim()) {
      reply = await answerReply(outcome, text, assistant);
      needsManager = outcome.needsManager;
    } else if (outcome.kind === 'answer') console.error('Assistant answer not used:', 'empty');
    else console.error('Assistant answer not used:', outcome.reason);
  } catch (err) {
    console.error('Assistant failed:', describeError(err));
  }

  if (reply) await ctx.reply(reply.text, { reply_markup: reply.keyboard });
  else await sendFallback(ctx, deps);
  return !reply || needsManager;
}

/**
 * Answers a free-text message from a customer who is not placing an order: a ready answer, their orders,
 * the assistant when it is on, or the fallback. A question left without an answer is saved after the reply.
 * Silent in group chats, during checkout and for commands.
 */
export async function handleFreeText<C extends FreeTextContext>(ctx: C, deps: AssistantDeps<C>): Promise<void> {
  if (ctx.chat?.type !== 'private' || ctx.session.checkoutStep !== 'IDLE') return;
  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return;
  if (deps.assistant && text.length > MAX_QUESTION) {
    await ctx.reply(SHORTEN_TEXT);
    return;
  }

  let match: FaqMatch | null = null;
  let lookupFailed = false;
  try {
    match = await deps.matchFaq(text);
  } catch (err) {
    lookupFailed = true;
    console.error('FAQ lookup failed:', describeError(err));
  }

  let unanswered = false;
  if (match?.kind === 'faq') {
    await ctx.reply(match.entry.answer);
  } else if (match?.kind === 'orders') {
    await deps.showMyOrders(ctx);
  } else if (deps.assistant) {
    unanswered = await answerWithAssistant(ctx, text, deps, deps.assistant);
  } else {
    await sendFallback(ctx, deps);
    unanswered = text.length <= MAX_QUESTION;
  }

  // After a failed lookup a ready answer may exist.
  if (!unanswered || lookupFailed) return;
  if (!deps.assistant) {
    // The assistant counts its own questions; without it the same limits keep one chat from flooding the table.
    const now = Date.now();
    if (checkLimit(ctx.session.assistant?.asked, now) !== 'ok') return;
    ctx.session.assistant = { asked: recordQuestion(ctx.session.assistant?.asked, now) };
  }
  try {
    await deps.saveUnanswered(text);
  } catch (err) {
    console.error('Failed to save an unanswered question:', describeError(err));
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
