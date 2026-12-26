import { Bot, Context, GrammyError, HttpError } from 'grammy';
import { RunnerHandle, run } from '@grammyjs/runner';

const RETRY_MS = 3000;
/** Longer than a model call (8 s) with the database reads around it; docker-compose.yml gives the bot 20 s. */
export const DRAIN_MS = 15000;

export interface BotHandle {
  /** Settles when polling ends; rejects when Telegram refuses the token or another instance is polling. */
  finished: Promise<void>;
  /** Stops polling, then waits for the running handlers, but not longer than `drainMs`. */
  stop(drainMs?: number): Promise<void>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** `run()` keeps a webhook, unlike `bot.start()`, and Telegram refuses long polling while one is set. */
async function deleteWebhook(api: Bot['api'], retryMs: number): Promise<void> {
  for (;;) {
    try {
      await api.deleteWebhook();
      return;
    } catch (err) {
      const temporary =
        err instanceof HttpError || (err instanceof GrammyError && (err.error_code >= 500 || err.error_code === 429));
      if (!temporary) throw err;
      const retryAfter = err instanceof GrammyError ? err.parameters.retry_after : undefined;
      await sleep(retryAfter ? retryAfter * 1000 : retryMs);
    }
  }
}

/** Starts long polling that handles updates of different chats concurrently. */
export function launchBot<C extends Context>(bot: Bot<C>, { retryMs = RETRY_MS } = {}): BotHandle {
  let runner: RunnerHandle | undefined;
  let stopping = false;

  async function poll() {
    await bot.init();
    await deleteWebhook(bot.api, retryMs);
    if (stopping) return;
    runner = run(bot, {
      runner: {
        // An omitted list would keep the one Telegram remembers from an earlier start.
        fetch: { allowed_updates: [] },
        // The defaults double the pause without a limit and give up after 15 hours.
        retryInterval: retryMs,
        maxRetryTime: Infinity,
        // The runner logs the raw network error, whose address contains the bot token.
        silent: true,
      },
    });
    await runner.task();
  }

  return {
    finished: poll(),
    async stop(drainMs = DRAIN_MS) {
      stopping = true;
      const deadline = Date.now() + drainMs;
      // Not awaited: during a network outage it settles only after the pending retry pause.
      void runner?.stop();
      while (runner && runner.size() > 0 && Date.now() < deadline) await sleep(20);
    },
  };
}
