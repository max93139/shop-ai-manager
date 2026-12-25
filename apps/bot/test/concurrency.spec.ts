import { Bot, Context, GrammyError, HttpError, MemorySessionStorage, SessionFlavor } from 'grammy';
import { BotHandle, launchBot } from '../src/launch';
import { handleBotError } from '../src/bot-error';
import { useChatSession } from '../src/chat-session';

interface TestSession {
  steps: string[];
}
type TestContext = Context & SessionFlavor<TestSession>;
type Respond = (payload: any, signal?: AbortSignal) => Promise<unknown>;

const BOT_INFO = { id: 1, is_bot: true, first_name: 'Test', username: 'test_bot' };

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(condition: () => boolean, timeout = 1500) {
  const deadline = Date.now() + timeout;
  while (!condition() && Date.now() < deadline) await tick(5);
}

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, opened };
}

function textUpdate(updateId: number, chatId: number, text: string) {
  const chat = { id: chatId, type: 'private', first_name: 'Buyer' };
  return { update_id: updateId, message: { message_id: updateId, date: 0, chat, from: { ...chat, is_bot: false }, text } };
}

/** A real bot whose API calls are all answered here: `updates` come in one batch, then long polling hangs. */
function createTestBot(updates: unknown[], overrides: Record<string, Respond> = {}) {
  const bot = new Bot<TestContext>('1:test', { botInfo: BOT_INFO as any });
  const calls: { method: string; payload: any }[] = [];
  let delivered = false;

  const getUpdates: Respond = (_payload, signal) => {
    if (!delivered) {
      delivered = true;
      return Promise.resolve(updates);
    }
    return new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  };

  bot.api.config.use(async (_prev, method, payload, signal) => {
    calls.push({ method, payload });
    const respond = overrides[method] ?? (method === 'getUpdates' ? getUpdates : async () => true);
    return { ok: true, result: (await respond(payload, signal as any)) as any };
  });

  const storage = new MemorySessionStorage<TestSession>();
  useChatSession(bot, { initial: () => ({ steps: [] }), storage });
  return { bot, calls, storage };
}

let handle: BotHandle | undefined;
let errorLog: jest.SpyInstance;

beforeEach(() => {
  errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  await handle?.stop(100);
  handle = undefined;
  errorLog.mockRestore();
});

describe('update processing', () => {
  it('does not let a slow handler in one chat delay another chat', async () => {
    const slow = gate();
    const done: number[] = [];
    const { bot } = createTestBot([textUpdate(1, 100, 'slow'), textUpdate(2, 200, 'fast')]);
    bot.on('message:text', async (ctx) => {
      if (ctx.message.text === 'slow') await slow.opened;
      done.push(ctx.chat.id);
    });

    handle = launchBot(bot);
    await waitFor(() => done.length > 0, 300);
    const beforeRelease = [...done];
    slow.open();
    await waitFor(() => done.length === 2);

    expect(beforeRelease).toEqual([200]);
    expect(done).toEqual([200, 100]);
  });

  it('runs the updates of one chat in order, each seeing the previous session changes', async () => {
    const seen: string[][] = [];
    const { bot, storage } = createTestBot([textUpdate(1, 100, 'first'), textUpdate(2, 100, 'second')]);
    bot.on('message:text', async (ctx) => {
      if (ctx.message.text === 'first') await tick(50);
      seen.push([...ctx.session.steps]);
      ctx.session.steps.push(ctx.message.text);
    });

    handle = launchBot(bot);
    await waitFor(() => seen.length === 2 && storage.read('100')?.steps.length === 2, 500);

    expect(seen).toEqual([[], ['first']]);
    expect(storage.read('100')).toEqual({ steps: ['first', 'second'] });
  });

  it('keeps handling updates after a handler throws', async () => {
    const handled: string[] = [];
    const { bot } = createTestBot([textUpdate(1, 100, 'broken'), textUpdate(2, 100, 'ok'), textUpdate(3, 200, 'ok')]);
    bot.catch(handleBotError);
    bot.on('message:text', (ctx) => {
      if (ctx.message.text === 'broken') throw new Error('handler failed');
      handled.push(`${ctx.chat.id}:${ctx.message.text}`);
    });

    handle = launchBot(bot);
    await waitFor(() => handled.length === 2);

    expect(handled.sort()).toEqual(['100:ok', '200:ok']);
    expect(errorLog).toHaveBeenCalledTimes(1);
  });
});

describe('launchBot', () => {
  it('deletes a webhook before the first poll and asks for the default update types', async () => {
    const { bot, calls } = createTestBot([]);

    handle = launchBot(bot);
    await waitFor(() => calls.length >= 2);

    expect(calls.slice(0, 2).map((call) => call.method)).toEqual(['deleteWebhook', 'getUpdates']);
    expect(calls[1].payload.allowed_updates).toEqual([]);
  });

  it('retries the webhook removal after a network error', async () => {
    let attempts = 0;
    const { bot, calls } = createTestBot([], {
      deleteWebhook: async () => {
        attempts += 1;
        if (attempts === 1) throw new HttpError('offline', new Error('offline'));
        return true;
      },
    });

    handle = launchBot(bot, { retryMs: 1 });
    await waitFor(() => calls.some((call) => call.method === 'getUpdates'));

    expect(attempts).toBe(2);
    expect(calls.map((call) => call.method)).toContain('getUpdates');
  });

  it('reports an invalid token through `finished`', async () => {
    const unauthorized = new GrammyError('failed', { ok: false, error_code: 401, description: 'Unauthorized' }, 'getUpdates', {});
    const { bot } = createTestBot([], { getUpdates: () => Promise.reject(unauthorized) });

    handle = launchBot(bot);

    await expect(handle.finished).rejects.toBe(unauthorized);
  });

  it('waits for running handlers when stopped, but not longer than the limit', async () => {
    const slow = gate();
    let started = false;
    let finished = false;
    const { bot } = createTestBot([textUpdate(1, 100, 'slow')]);
    bot.on('message:text', async () => {
      started = true;
      await slow.opened;
      finished = true;
    });
    handle = launchBot(bot);
    await waitFor(() => started);

    await handle.stop(30);
    expect(finished).toBe(false);

    const stopped = handle.stop(1000);
    slow.open();
    await stopped;
    expect(finished).toBe(true);
  });
});

describe('handleBotError', () => {
  it('logs neither the message text, the request payload nor the text of an unknown error', async () => {
    const { bot } = createTestBot([textUpdate(1, 100, 'broken'), textUpdate(2, 200, 'rejected')]);
    bot.catch(handleBotError);
    bot.on('message:text', (ctx) => {
      if (ctx.message.text === 'broken') throw new Error('invalid value: +380501112233');
      const reason = { ok: false as const, error_code: 400, description: 'Bad Request: chat not found' };
      throw new GrammyError('failed', reason, 'sendMessage', { text: 'Тарас Шевченко' });
    });

    handle = launchBot(bot);
    await waitFor(() => errorLog.mock.calls.length === 2);

    const logged = JSON.stringify(errorLog.mock.calls);
    expect(logged).toContain('sendMessage');
    expect(logged).toContain('Bad Request: chat not found');
    expect(logged).toContain('concurrency.spec.ts');
    expect(logged).not.toMatch(/broken|rejected|380501112233|Шевченко|Buyer/);
  });
});
