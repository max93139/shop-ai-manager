const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_TIMEOUT_MS = 8000;
const MAX_OUTPUT_TOKENS = 700;

export interface GeminiConfig {
  apiKey: string;
  model: string;
}

/** The instruction and the data apart: the data is a JSON string the model must not take orders from. */
export interface GeminiRequest {
  systemInstruction: string;
  input: string;
}

export type GeminiFailure =
  | 'timeout'
  | 'network'
  | 'rate_limit'
  | 'auth'
  | 'unavailable'
  | 'incomplete'
  | 'invalid_body'
  | `http_${number}`;

export type GeminiResult = { ok: true; text: string } | { ok: false; reason: GeminiFailure };

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** The assistant is on only with a key; the model may be changed without a release. */
export function geminiConfig(env: Record<string, string | undefined>): GeminiConfig | null {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return { apiKey, model: env.GEMINI_MODEL?.trim() || DEFAULT_MODEL };
}

/** The shape the model must answer in; anything else is treated as a failure. */
export const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    inScope: { type: 'boolean' },
    answer: { type: 'string' },
    productIds: { type: 'array', items: { type: 'string' } },
    needsManager: { type: 'boolean' },
  },
  required: ['inScope', 'answer', 'productIds', 'needsManager'],
};

/** Request body of the Interactions API; `store: false` keeps Google from storing the request. */
export function geminiBody(model: string, request: GeminiRequest) {
  return {
    model,
    system_instruction: request.systemInstruction,
    input: request.input,
    store: false,
    response_format: { type: 'text', mime_type: 'application/json', schema: ANSWER_SCHEMA },
    generation_config: { max_output_tokens: MAX_OUTPUT_TOKENS, thinking_level: 'minimal' },
  };
}

function failureOf(status: number): GeminiFailure {
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  if (status >= 500) return 'unavailable';
  return `http_${status}`;
}

interface InteractionBody {
  status?: unknown;
  steps?: { type?: unknown; content?: { type?: unknown; text?: unknown }[] }[];
}

function textOf(body: InteractionBody): GeminiResult {
  if (body.status !== 'completed') return { ok: false, reason: 'incomplete' };
  const text = (Array.isArray(body.steps) ? body.steps : [])
    .filter((step) => step?.type === 'model_output')
    .flatMap((step) => (Array.isArray(step.content) ? step.content : []))
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text as string)
    .join('');
  return text ? { ok: true, text } : { ok: false, reason: 'invalid_body' };
}

class Timeout extends Error {}

/**
 * Asks the model once, without retries. The timeout covers the whole request, reading the body included.
 * Neither the key, the request nor the response body ever reaches a log or the result.
 */
export async function askGemini(
  config: GeminiConfig,
  request: GeminiRequest,
  { fetch = globalThis.fetch as Fetch, timeoutMs = GEMINI_TIMEOUT_MS }: { fetch?: Fetch; timeoutMs?: number } = {},
): Promise<GeminiResult> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Timeout());
    }, timeoutMs);
  });

  const call = async (): Promise<GeminiResult> => {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': config.apiKey },
      body: JSON.stringify(geminiBody(config.model, request)),
      signal: controller.signal,
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      return { ok: false, reason: failureOf(response.status) };
    }
    const raw = await response.text();
    try {
      return textOf(JSON.parse(raw) as InteractionBody);
    } catch {
      return { ok: false, reason: 'invalid_body' };
    }
  };

  try {
    return await Promise.race([call(), deadline]);
  } catch (err) {
    return { ok: false, reason: err instanceof Timeout || controller.signal.aborted ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}
