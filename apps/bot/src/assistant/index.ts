import { getStoreSettings } from '@shop-ai/database';
import { UNANSWERED_RETENTION_DAYS } from '@shop-ai/types';
import { loadAssistantContext, loadOffers } from './catalog';
import { findFaqAnswer, listFaqTopics, matchFaq } from './faq';
import {
  AssistantDeps,
  AssistantService,
  FreeTextContext,
  TopicContext,
  answerFaqTopic,
  handleFreeText,
  sendFaqTopics,
} from './free-text';
import { GeminiConfig, askGemini, geminiConfig } from './gemini';
import { PipelineDeps, runAssistant } from './pipeline';
import { searchProducts } from './search';
import { saveUnanswered } from './unanswered';

/** Line of the help message about personal data; it names the AI assistant only while that is on. */
export function privacyNote(assistantOn: boolean): string {
  const reason = assistantOn ? ': відповіді може готувати AI-асистент' : '';
  return (
    `Не пишіть у питаннях особисті дані (телефон, адресу, номер картки)${reason}. ` +
    `Питання без відповіді зберігаємо до ${UNANSWERED_RETENTION_DAYS} днів.`
  );
}

/** The database and Gemini behind one question; read-only, so the question set can use it too. */
export function pipelineDeps(config: GeminiConfig): PipelineDeps {
  return {
    search: searchProducts,
    loadContext: loadAssistantContext,
    ask: (request) => askGemini(config, request),
  };
}

function assistantService(config: GeminiConfig): AssistantService {
  const deps = pipelineDeps(config);
  return { run: (question) => runAssistant(question, deps), offers: loadOffers, now: Date.now };
}

/**
 * Binds the assistant's handlers to the database and to the bot's own "my orders" view. Gemini answers the
 * questions without a ready answer only when `GEMINI_API_KEY` is set.
 */
export function createAssistant<C extends FreeTextContext>(
  showMyOrders: (ctx: C) => Promise<unknown>,
  env: Record<string, string | undefined> = process.env,
) {
  const config = geminiConfig(env);
  const deps: AssistantDeps<C> = {
    matchFaq,
    showMyOrders,
    saveUnanswered,
    getContacts: () => getStoreSettings().catch(() => null),
    listTopics: listFaqTopics,
    findAnswer: findFaqAnswer,
    assistant: config ? assistantService(config) : undefined,
  };

  return {
    enabled: config !== null,
    handleText: (ctx: C) => handleFreeText(ctx, deps),
    sendTopics: (ctx: Pick<TopicContext, 'reply'>) => sendFaqTopics(ctx, deps),
    answerTopic: (ctx: TopicContext, slug: string) => answerFaqTopic(ctx, slug, deps),
  };
}
