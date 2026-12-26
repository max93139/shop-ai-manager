import { askGemini, geminiConfig } from '../src/assistant/gemini';

const config = { apiKey: 'test-key-123', model: 'gemini-3.5-flash-lite' };
const request = { systemInstruction: 'instruction', input: '{"question":"q"}' };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const completed = (text: string) =>
  json(200, {
    status: 'completed',
    steps: [
      { type: 'thought', content: [{ type: 'text', text: 'ignored' }] },
      { type: 'model_output', content: [{ type: 'text', text }] },
    ],
  });

let errorLog: jest.SpyInstance;
beforeEach(() => {
  errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('geminiConfig', () => {
  it('is off without a key', () => {
    expect(geminiConfig({})).toBeNull();
    expect(geminiConfig({ GEMINI_API_KEY: '  ' })).toBeNull();
  });

  it('uses the default model unless one is set', () => {
    expect(geminiConfig({ GEMINI_API_KEY: ' k ' })).toEqual({ apiKey: 'k', model: 'gemini-3.5-flash-lite' });
    expect(geminiConfig({ GEMINI_API_KEY: 'k', GEMINI_MODEL: 'gemini-x' })).toEqual({ apiKey: 'k', model: 'gemini-x' });
  });
});

describe('askGemini', () => {
  it('posts the request with the key in a header, not stored, and returns the model text', async () => {
    const fetch = jest.fn().mockResolvedValue(completed('{"inScope":true}'));

    await expect(askGemini(config, request, { fetch })).resolves.toEqual({ ok: true, text: '{"inScope":true}' });

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(url).not.toContain(config.apiKey);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'content-type': 'application/json', 'x-goog-api-key': config.apiKey });
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      model: 'gemini-3.5-flash-lite',
      system_instruction: 'instruction',
      input: '{"question":"q"}',
      store: false,
      response_format: { type: 'text', mime_type: 'application/json' },
      generation_config: { thinking_level: 'minimal' },
    });
    expect(body.response_format.schema.required).toEqual(['inScope', 'answer', 'productIds', 'needsManager']);
    expect(body.response_format.schema.properties.needsManager).toEqual({ type: 'boolean' });
    expect(body.generation_config.max_output_tokens).toBeGreaterThan(0);
    expect(body).not.toHaveProperty('generation_config.temperature');
    expect(body).not.toHaveProperty('generation_config.top_k');
  });

  it.each([
    [429, 'rate_limit'],
    [400, 'http_400'],
    [401, 'auth'],
    [403, 'auth'],
    [500, 'unavailable'],
    [503, 'unavailable'],
    [404, 'http_404'],
  ])('maps HTTP %i to %s', async (status, reason) => {
    const fetch = jest.fn().mockResolvedValue(json(status, { error: { code: status, message: 'Taras +380671234567' } }));
    await expect(askGemini(config, request, { fetch })).resolves.toEqual({ ok: false, reason });
  });

  it.each(['incomplete', 'failed', 'in_progress', 'requires_action', 'cancelled', 'requires_continuation'])(
    'fails on status %s',
    async (status) => {
      const fetch = jest.fn().mockResolvedValue(json(200, { status, steps: [] }));
      await expect(askGemini(config, request, { fetch })).resolves.toEqual({ ok: false, reason: 'incomplete' });
    },
  );

  it('fails on a body that is not JSON or has no model text', async () => {
    const notJson = jest.fn().mockResolvedValue(new Response('<html>', { status: 200 }));
    const noText = jest.fn().mockResolvedValue(json(200, { status: 'completed', steps: [{ type: 'model_output', content: [] }] }));

    await expect(askGemini(config, request, { fetch: notJson })).resolves.toEqual({ ok: false, reason: 'invalid_body' });
    await expect(askGemini(config, request, { fetch: noText })).resolves.toEqual({ ok: false, reason: 'invalid_body' });
  });

  it('fails on a network error', async () => {
    const fetch = jest.fn().mockRejectedValue(new TypeError('fetch failed'));
    await expect(askGemini(config, request, { fetch })).resolves.toEqual({ ok: false, reason: 'network' });
  });

  it('times out when the response does not come', async () => {
    const fetch = jest.fn(() => new Promise<Response>(() => undefined));
    await expect(askGemini(config, request, { fetch, timeoutMs: 20 })).resolves.toEqual({ ok: false, reason: 'timeout' });
  });

  it('times out when the body does not finish, and aborts the request', async () => {
    let signal: AbortSignal | undefined;
    const fetch = jest.fn(async (_url: string, init: RequestInit) => {
      signal = init.signal ?? undefined;
      const stalled = new ReadableStream({ start: () => undefined });
      return new Response(stalled, { status: 200 });
    });

    await expect(askGemini(config, request, { fetch, timeoutMs: 20 })).resolves.toEqual({ ok: false, reason: 'timeout' });
    expect(signal?.aborted).toBe(true);
  });

  it('fails without calling fetch when no stub is given in a test', async () => {
    await expect(askGemini(config, request)).resolves.toEqual({ ok: false, reason: 'network' });
  });

  it('never logs the key, the request or the response', async () => {
    const fetch = jest.fn().mockResolvedValue(json(400, { error: { code: 400, message: 'Taras +380671234567' } }));
    await askGemini(config, { systemInstruction: 's', input: 'Taras +380671234567' }, { fetch });

    const logged = JSON.stringify(errorLog.mock.calls);
    expect(logged).not.toContain(config.apiKey);
    expect(logged).not.toContain('380671234567');
  });
});
