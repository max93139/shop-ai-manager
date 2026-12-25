import { BotError, GrammyError, HttpError } from 'grammy';

/**
 * Describes an error without personal data: a request payload holds the text sent to the customer, and the
 * message of an unknown error may quote its input, so only the error's type and stack frames are kept.
 */
export function describeError(error: unknown): string {
  if (error instanceof GrammyError) return `${error.method} ${error.error_code} ${error.description}`;
  if (error instanceof HttpError) return error.message;
  if (!(error instanceof Error)) return `thrown ${typeof error}`;
  const code = 'code' in error ? ` ${String(error.code)}` : '';
  const frames = error.stack?.split('\n').filter((line) => /^\s+at /.test(line)) ?? [];
  return [`${error.name}${code}`, ...frames].join('\n');
}

/** Logs a failed update and, in a private chat, asks the customer to try again. Never throws. */
export async function handleBotError({ ctx, error }: BotError): Promise<void> {
  console.error(`Update ${ctx.update.update_id} failed:`, describeError(error));
  if (ctx.chat?.type !== 'private') return;
  try {
    await ctx.reply('Сталася помилка, спробуйте ще раз.');
  } catch (err) {
    console.error('Failed to tell the customer about the error:', describeError(err));
  }
}
