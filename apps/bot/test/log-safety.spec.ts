import { inspect } from 'util';
import { GrammyError, HttpError } from 'grammy';
import { handleFreeText } from '../src/assistant/free-text';
import { createMonobankInvoice } from '../src/monobank';
import { searchNpSettlements } from '../src/nova-poshta';
import { sendStaffMessage } from '../src/staff-message';

const SECRET = 'Taras +380671234567';
const realFetch = globalThis.fetch;
const realEnv = { ...process.env };
let errorLog: jest.SpyInstance;

beforeEach(() => {
  errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  errorLog.mockRestore();
  globalThis.fetch = realFetch;
  process.env = { ...realEnv };
});

/** Everything the logger would print, including the properties of logged error objects. */
const logged = () => errorLog.mock.calls.map((args: unknown[]) => args.map((a) => (typeof a === 'string' ? a : inspect(a))).join(' ')).join('\n');

const failingFetch = () => {
  globalThis.fetch = (async () => {
    throw new TypeError(`invalid value "${SECRET}"`);
  }) as typeof fetch;
};

describe('error logs', () => {
  it('keeps the order text out of a refused manager message', async () => {
    const refused = new GrammyError(
      'Call to sendMessage failed!',
      { ok: false, error_code: 400, description: 'Bad Request: chat not found' },
      'sendMessage',
      { chat_id: '1', text: SECRET },
    );

    await sendStaffMessage({ sendMessage: () => Promise.reject(refused) }, '1', SECRET);

    expect(logged()).toContain('sendMessage 400 Bad Request: chat not found');
    expect(logged()).not.toContain(SECRET);
  });

  it('keeps the bot token out of a network failure', async () => {
    const offline = new HttpError(
      "Network request for 'sendMessage' failed!",
      new Error('request to https://api.telegram.org/bot123:TOKEN/sendMessage failed'),
    );

    await sendStaffMessage({ sendMessage: () => Promise.reject(offline) }, '1', SECRET);

    expect(logged()).toContain('Failed to notify the manager chat');
    expect(logged()).not.toContain('123:TOKEN');
  });

  it('keeps the searched city out of a Nova Poshta failure', async () => {
    process.env.NOVA_POSHTA_API_KEY = 'key';
    failingFetch();

    await searchNpSettlements(SECRET);

    expect(logged()).toContain('Nova Poshta error');
    expect(logged()).not.toContain(SECRET);
  });

  it('keeps the request values out of a Monobank failure', async () => {
    process.env.MONOBANK_TOKEN = 'token';
    failingFetch();

    await createMonobankInvoice({ orderId: '1', orderNumber: '#1', total: 1 });

    expect(logged()).toContain('Monobank invoice request failed');
    expect(logged()).not.toContain(SECRET);
  });

  it('keeps the customer question out of an FAQ lookup failure', async () => {
    const ctx = { chat: { type: 'private' }, message: { text: SECRET }, session: { checkoutStep: 'IDLE' }, reply: async () => true };

    await handleFreeText(ctx, {
      matchFaq: async (text) => {
        throw new Error(`Raw query failed for "${text}"`);
      },
      showMyOrders: async () => true,
      saveUnanswered: async () => undefined,
      getContacts: async () => null,
      listTopics: async () => [],
      findAnswer: async () => null,
    });

    expect(logged()).toContain('FAQ lookup failed');
    expect(logged()).not.toContain(SECRET);
  });

  it('keeps the customer question out of a failed save', async () => {
    const ctx = { chat: { type: 'private' }, message: { text: SECRET }, session: { checkoutStep: 'IDLE' }, reply: async () => true };

    await handleFreeText(ctx, {
      matchFaq: async () => null,
      showMyOrders: async () => true,
      saveUnanswered: async (question) => {
        throw new Error(`Raw query failed for "${question}"`);
      },
      getContacts: async () => null,
      listTopics: async () => [],
      findAnswer: async () => null,
    });

    expect(logged()).toContain('Failed to save an unanswered question');
    expect(logged()).not.toContain(SECRET);
  });
});
