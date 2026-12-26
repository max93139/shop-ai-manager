import type { GeminiFailure, GeminiRequest, GeminiResult } from './gemini';
import { KnownData, Rejection, checkAnswer, keepFound, parseModelAnswer, plainText } from './guard';
import { AssistantContext, PromptInput, buildPrompt } from './prompt';
import { withoutPersonalData } from './redact';
import type { SearchResult } from './search';

export type AssistantOutcome =
  | { kind: 'answer'; text: string; productIds: string[]; exact: boolean; dropped: string[]; needsManager: boolean }
  | { kind: 'refusal'; dropped: string[] }
  | { kind: 'failed'; reason: GeminiFailure | Rejection | 'invalid_json' | 'database' };

export interface PipelineDeps {
  search(question: string): Promise<SearchResult>;
  loadContext(): Promise<AssistantContext>;
  ask(request: GeminiRequest): Promise<GeminiResult>;
}

/**
 * Numbers the answer may use: the fields of the shop's data the model got, sizes included, not its ids or the
 * question. Names, brands, categories (of the products and of the context) and colours may be stored in Russian and
 * are exempt from the Russian guard.
 */
function knownData(input: PromptInput, found: SearchResult): KnownData {
  return {
    products: input.products.flatMap((product) => [product.name, product.brand, product.description]),
    prices: input.products.flatMap((product) => product.variants.map((variant) => variant.price)),
    faq: input.faq.flatMap((entry) => [entry.question, entry.answer]),
    sizes: input.products.flatMap((product) => product.variants.map((variant) => variant.size)),
    names: [
      ...found.products.flatMap((product) => [
        product.name,
        product.brand,
        product.category,
        ...product.variants.map((variant) => variant.color),
      ]),
      ...input.categories,
    ],
  };
}

/**
 * One question through the model: the code finds the products, the model only words the answer, and the
 * guards decide whether that answer may be sent. The search gets the question without personal data, so no
 * word of it can return in the unmatched words; only redacted text leaves.
 */
export async function runAssistant(question: string, deps: PipelineDeps): Promise<AssistantOutcome> {
  const searched = withoutPersonalData(question);
  let found: SearchResult;
  let context: AssistantContext;
  try {
    [found, context] = await Promise.all([deps.search(searched), deps.loadContext()]);
  } catch {
    return { kind: 'failed', reason: 'database' };
  }

  const { request, input } = buildPrompt(question, found, context);
  const result = await deps.ask(request);
  if (!result.ok) return { kind: 'failed', reason: result.reason };

  const parsed = parseModelAnswer(result.text);
  if (!parsed) return { kind: 'failed', reason: 'invalid_json' };

  const { kept, dropped } = keepFound(
    parsed.productIds,
    found.products.map((product) => product.id),
  );
  if (!parsed.inScope) return { kind: 'refusal', dropped };

  const text = plainText(parsed.answer);
  const rejection = checkAnswer(text, knownData(input, found));
  if (rejection) return { kind: 'failed', reason: rejection };

  return { kind: 'answer', text, productIds: kept, exact: found.exact, dropped, needsManager: parsed.needsManager };
}
