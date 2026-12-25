import { sequentialize } from '@grammyjs/runner';
import { Bot, Context, SessionFlavor, StorageAdapter, session } from 'grammy';

/** Same key as grammY's default, so the sessions already stored stay valid. */
export function chatSessionKey(ctx: Context): string | undefined {
  return ctx.chatId?.toString();
}

/**
 * Installs the session and, before it, a queue with the same key: updates of one chat run one after another,
 * so no update reads a session that an earlier one has not saved yet.
 */
export function useChatSession<S, C extends Context & SessionFlavor<S>>(
  bot: Bot<C>,
  options: { initial: () => S; storage: StorageAdapter<S> },
): void {
  bot.use(sequentialize(chatSessionKey));
  bot.use(session<S, C>({ ...options, getSessionKey: chatSessionKey }));
}
