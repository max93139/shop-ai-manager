import { BotError, GrammyError, HttpError } from 'grammy';

/**
 * Logs a failed update without personal data: a request payload holds the text sent to the customer, and the
 * message of an unknown error may quote its input, so only the error's type and stack frames are logged.
 */
export function logBotError({ ctx, error }: BotError): void {
  const prefix = `Update ${ctx.update.update_id} failed:`;
  if (error instanceof GrammyError) {
    console.error(prefix, `${error.method} ${error.error_code} ${error.description}`);
  } else if (error instanceof HttpError) {
    console.error(prefix, error.message);
  } else if (error instanceof Error) {
    const code = 'code' in error ? ` ${String(error.code)}` : '';
    const frames = error.stack?.split('\n').filter((line) => /^\s+at /.test(line)) ?? [];
    console.error(prefix, [`${error.name}${code}`, ...frames].join('\n'));
  } else {
    console.error(prefix, `thrown ${typeof error}`);
  }
}
