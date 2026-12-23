import { getStoreSettings } from '@shop-ai/database';
import { findFaqAnswer, listFaqTopics, matchFaq } from './faq';
import {
  AssistantDeps,
  FreeTextContext,
  TopicContext,
  answerFaqTopic,
  handleFreeText,
  sendFaqTopics,
} from './free-text';

/** Binds the assistant's handlers to the database and to the bot's own "my orders" view. */
export function createAssistant<C extends FreeTextContext>(showMyOrders: (ctx: C) => Promise<unknown>) {
  const deps: AssistantDeps<C> = {
    matchFaq,
    showMyOrders,
    getContacts: () => getStoreSettings().catch(() => null),
    listTopics: listFaqTopics,
    findAnswer: findFaqAnswer,
  };

  return {
    handleText: (ctx: C) => handleFreeText(ctx, deps),
    sendTopics: (ctx: Pick<TopicContext, 'reply'>) => sendFaqTopics(ctx, deps),
    answerTopic: (ctx: TopicContext, slug: string) => answerFaqTopic(ctx, slug, deps),
  };
}
