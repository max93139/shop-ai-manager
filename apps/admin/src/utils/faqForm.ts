import { FAQ_LIMITS, normalize, type FaqEntryResponse } from '@shop-ai/types';
import type { Language, TranslationDictionary } from './translations';

/** The AI assistant is given only this much of an answer when it writes its own reply. */
export const ASSISTANT_ANSWER_PREVIEW = 400;

export interface FaqFormState {
  question: string;
  /** One phrase per line. */
  phrases: string;
  answer: string;
  enabled: boolean;
}

export interface FaqBody {
  question: string;
  phrases: string[];
  answer: string;
  enabled: boolean;
}

export type FaqFormErrors = Partial<Record<'question' | 'phrases' | 'answer', string>>;

export const emptyFaqForm: FaqFormState = { question: '', phrases: '', answer: '', enabled: true };

export class FaqApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`HTTP ${status}`);
  }
}

export const isNotFound = (error: unknown): boolean => error instanceof FaqApiError && error.status === 404;

/**
 * Wraps a loader so that only the newest call reports its result.
 * An overtaken call resolves together with the newest one, so awaiting it still means the data is fresh.
 */
export function latestOnly<T>(load: () => Promise<T>, onDone: (value: T) => void, onFail: () => void) {
  let generation = 0;
  let newest = Promise.resolve();
  return (): Promise<void> => {
    const own = ++generation;
    const settle = (report: () => void) => (own === generation ? report() : newest);
    newest = load().then(
      (value) => settle(() => onDone(value)),
      () => settle(onFail),
    );
    return newest;
  };
}

/** Length as the API counts it: an emoji is one character. */
export const textLength = (text: string): number => [...text.replace(/[\uFE0E\uFE0F]/g, '')].length;

export const parsePhrases = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

export const toFaqForm = ({ question, phrases, answer, enabled }: FaqEntryResponse): FaqFormState => ({
  question,
  phrases: phrases.join('\n'),
  answer,
  enabled,
});

const toBody = (form: FaqFormState): FaqBody => ({
  question: form.question.trim(),
  phrases: parsePhrases(form.phrases),
  answer: form.answer.trim(),
  enabled: form.enabled,
});

export const buildCreateBody = (
  form: FaqFormState,
  sourceQuestionId?: string,
): FaqBody & { sourceQuestionId?: string } => ({
  ...toBody(form),
  ...(sourceQuestionId ? { sourceQuestionId } : {}),
});

export function buildUpdateBody(form: FaqFormState, original: FaqEntryResponse): Partial<FaqBody> {
  const body = toBody(form);
  const changed = (Object.keys(body) as (keyof FaqBody)[]).filter(
    (key) => JSON.stringify(body[key]) !== JSON.stringify(original[key]),
  );
  return Object.fromEntries(changed.map((key) => [key, body[key]]));
}

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

/** The bot replaces personal data in stored questions with these marks; a customer never types them. */
const PLACEHOLDER = /\[(номер|email|нік)\]/i;

export function validateFaqForm(form: FaqFormState, t: TranslationDictionary): FaqFormErrors {
  const { question, phrases, answer } = toBody(form);
  const tooLong = (text: string, max: number) =>
    textLength(text) > max ? fill(t.faqErrTooLong, { max }) : undefined;

  const questionError = () => {
    if (!question) return t.faqErrRequired;
    if (PLACEHOLDER.test(question)) return t.faqErrPlaceholder;
    if (!normalize(question)) return t.faqErrNoWords;
    return tooLong(question, FAQ_LIMITS.question);
  };
  const phrasesError = () => {
    if (phrases.some((phrase) => PLACEHOLDER.test(phrase))) return t.faqErrPlaceholder;
    if (phrases.length > FAQ_LIMITS.phrases) return fill(t.faqErrPhrasesCount, { max: FAQ_LIMITS.phrases });
    if (phrases.some((phrase) => textLength(phrase) > FAQ_LIMITS.phrase)) {
      return fill(t.faqErrPhraseLength, { max: FAQ_LIMITS.phrase });
    }
    if (phrases.some((phrase) => !normalize(phrase))) return t.faqErrNoWords;
    return undefined;
  };

  const errors: FaqFormErrors = {
    question: questionError(),
    phrases: phrasesError(),
    answer: answer ? tooLong(answer, FAQ_LIMITS.answer) : t.faqErrRequired,
  };
  return Object.fromEntries(Object.entries(errors).filter(([, error]) => error));
}

/** The API's own messages are English, so only its error codes are used. */
export function faqErrorMessage(error: unknown, t: TranslationDictionary): string {
  if (isNotFound(error)) return t.faqErrNotFound;
  const body = error instanceof FaqApiError ? (error.body as { code?: string; text?: string } | null) : null;
  if (body?.code === 'FAQ_DUPLICATE') return fill(t.faqErrDuplicate, { text: body.text ?? '' });
  if (body?.code === 'FAQ_LIMIT') return fill(t.faqErrLimit, { max: FAQ_LIMITS.enabledEntries });
  return t.faqErrGeneric;
}

export function formatAskedTimes(count: number, language: Language): string {
  if (language === 'en') return `asked ${count} ${count === 1 ? 'time' : 'times'}`;
  const form = new Intl.PluralRules('uk-UA').select(count);
  const word = form === 'one' ? 'раз' : form === 'few' ? 'рази' : 'разів';
  return `запитали ${count} ${word}`;
}
