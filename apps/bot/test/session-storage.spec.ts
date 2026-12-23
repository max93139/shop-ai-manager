import { Bot, Context, SessionFlavor } from 'grammy';
import { handleBotError } from '../src/bot-error';
import { useChatSession } from '../src/chat-session';
import { createPrismaSessionStorage } from '../src/session-storage';

const mockRows = new Map<string, string>();
const mockFindUnique = jest.fn();
const mockUpsert = jest.fn();

jest.mock('@shop-ai/database', () => ({
  prisma: {
    session: {
      findUnique: (args: unknown) => mockFindUnique(args),
      upsert: (args: unknown) => mockUpsert(args),
    },
  },
}));

interface TestSession {
  cart: string[];
}

const STORED = JSON.stringify({ cart: ['jacket'] });
const ERROR_REPLY = 'Сталася помилка, спробуйте ще раз.';
const botInfo = { id: 1, is_bot: true, first_name: 'Test', username: 'test_bot' } as any;

let errorLog: jest.SpyInstance;
let sent: any[];
let seen: string[][];
let sendMessage: () => Promise<unknown>;
let bot: Bot<Context & SessionFlavor<TestSession>>;

/** Handles one text message the way the runner does: a failure goes to the handler set with `bot.catch`. */
async function receive(chatType = 'private') {
  const chat = { id: 100, type: chatType, first_name: 'Buyer' };
  const message = { message_id: 1, date: 0, chat, from: { ...chat, is_bot: false }, text: 'hello' };
  await bot.handleUpdate({ update_id: 1, message } as any).catch((err) => bot.errorHandler(err));
}

const logged = () => errorLog.mock.calls.flat().map((part) => (part instanceof Error ? part.stack : String(part))).join('\n');

beforeEach(() => {
  errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  sent = [];
  seen = [];
  sendMessage = async () => true;
  mockRows.clear();
  mockFindUnique.mockReset().mockImplementation(async ({ where }) => {
    const value = mockRows.get(where.key);
    return value === undefined ? null : { key: where.key, value };
  });
  mockUpsert.mockReset().mockImplementation(async ({ where, update }) => mockRows.set(where.key, update.value));

  bot = new Bot('1:test', { botInfo });
  bot.api.config.use(async (_prev, _method, payload) => {
    sent.push(payload);
    return { ok: true, result: (await sendMessage()) as any };
  });
  useChatSession(bot, { initial: () => ({ cart: [] }), storage: createPrismaSessionStorage<TestSession>() });
  bot.catch(handleBotError);
  bot.on('message', (ctx) => {
    seen.push([...ctx.session.cart]);
  });
});

afterEach(() => errorLog.mockRestore());

describe('session storage', () => {
  it('keeps the stored cart when reading it fails, and reads it again for the next update', async () => {
    mockRows.set('100', STORED);
    mockFindUnique.mockRejectedValueOnce(new Error('connection pool timeout'));

    await receive();
    expect(mockRows.get('100')).toBe(STORED);
    expect(seen).toEqual([]);

    await receive();
    expect(seen).toEqual([['jacket']]);
  });

  it('starts a new session when there is no record', async () => {
    await receive();
    expect(seen).toEqual([[]]);
    expect(mockRows.get('100')).toBe('{"cart":[]}');
  });

  it('replaces a value that is not valid JSON, without logging it', async () => {
    mockRows.set('100', '+380501112233');
    await receive();
    expect(seen).toEqual([[]]);
    expect(mockRows.get('100')).toBe('{"cart":[]}');
    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(logged()).not.toContain('380501112233');
  });

  it('does not log the session when saving it fails', async () => {
    mockRows.set('100', STORED);
    mockUpsert.mockRejectedValueOnce(new Error(`Invalid upsert invocation: { value: ${STORED} }`));
    await receive();
    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(logged()).not.toContain('jacket');
  });
});

describe('reply to a failed update', () => {
  beforeEach(() => mockFindUnique.mockRejectedValue(new Error('connection pool timeout')));

  it('asks the customer to try again in a private chat', async () => {
    await receive();
    expect(sent).toEqual([{ chat_id: 100, text: ERROR_REPLY }]);
  });

  it('stays silent in a group', async () => {
    await receive('group');
    expect(sent).toEqual([]);
  });

  it('gives up after one attempt when the reply fails too', async () => {
    sendMessage = () => Promise.reject(new Error('blocked by the user'));
    await expect(receive()).resolves.toBeUndefined();
    expect(sent).toHaveLength(1);
  });
});
