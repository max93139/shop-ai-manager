import type { Api } from 'grammy';
import { describeError } from './bot-error';

/** Sends a plain-text message to the staff chat; a failure is logged and never breaks checkout. */
export async function sendStaffMessage(api: Pick<Api, 'sendMessage'>, chatId: string, text: string): Promise<void> {
  try {
    await api.sendMessage(chatId, text);
  } catch (err) {
    console.error('Failed to notify the manager chat:', describeError(err));
  }
}
