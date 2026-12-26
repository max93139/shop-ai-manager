import type { BotHandle } from './launch';
import { describeError } from './bot-error';

export const CLEANUP_MS = 1000;

/**
 * Stops the bot on SIGINT and SIGTERM, runs `cleanup` and ends the process. Repeated signals are ignored, because
 * Ctrl+C under turbo reaches the process more than once.
 */
export function stopOnSignals(handle: BotHandle, cleanup: () => Promise<void>): void {
  let stopping = false;

  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    try {
      await handle.stop();
      await Promise.race([cleanup(), new Promise((resolve) => setTimeout(resolve, CLEANUP_MS))]);
    } catch (err) {
      console.error('Failed to stop the bot cleanly:', describeError(err));
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
