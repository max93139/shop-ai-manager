import type { FaqEntryResponse } from '@shop-ai/types';
import {
  FaqApiError,
  buildCreateBody,
  buildUpdateBody,
  emptyFaqForm,
  faqErrorMessage,
  formatAskedTimes,
  isNotFound,
  latestOnly,
  parsePhrases,
  textLength,
  toFaqForm,
  validateFaqForm,
} from './faqForm';
import { translations } from './translations';

const t = translations.uk;

const entry: FaqEntryResponse = {
  id: '1',
  slug: 'delivery',
  question: 'Як доставляєте?',
  phrases: ['доставка', 'нова пошта'],
  answer: 'Новою Поштою.',
  enabled: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const valid = { ...emptyFaqForm, question: 'Чи є примірка?', answer: 'Так.' };

describe('phrases and request bodies', () => {
  it('reads one phrase per line, trimmed, without blank lines', () => {
    expect(parsePhrases(' доставка \r\n\n  нова пошта\n ')).toEqual(['доставка', 'нова пошта']);
  });

  it('builds a create body and adds the source question only when there is one', () => {
    const body = { question: 'Чи є примірка?', phrases: ['примірка'], answer: 'Так.', enabled: true };
    const form = { question: ' Чи є примірка? ', phrases: 'примірка\n', answer: 'Так. ', enabled: true };
    expect(buildCreateBody(form)).toEqual(body);
    expect(buildCreateBody(form, 'q1')).toEqual({ ...body, sourceQuestionId: 'q1' });
  });

  it('sends nothing for an untouched entry and only the changed fields otherwise', () => {
    const form = toFaqForm(entry);
    expect(form.phrases).toBe('доставка\nнова пошта');
    expect(buildUpdateBody(form, entry)).toEqual({});
    expect(buildUpdateBody({ ...form, answer: 'Кур’єром.', enabled: false }, entry)).toEqual({
      answer: 'Кур’єром.',
      enabled: false,
    });
    expect(buildUpdateBody({ ...form, question: 'Доставка?', phrases: 'доставка' }, entry)).toEqual({
      question: 'Доставка?',
      phrases: ['доставка'],
    });
  });
});

describe('update without real changes', () => {
  it('ignores surrounding spaces and blank lines', () => {
    const form = {
      ...toFaqForm(entry),
      question: ` ${entry.question} `,
      answer: `${entry.answer}\n`,
      phrases: '\n доставка \n\nнова пошта  \n',
    };
    expect(buildUpdateBody(form, entry)).toEqual({});
  });
});

describe('latestOnly', () => {
  const setup = () => {
    const calls: { resolve: (value: string) => void; reject: () => void }[] = [];
    const done: string[] = [];
    const onFail = jest.fn();
    const run = latestOnly(
      () => new Promise<string>((resolve, reject) => calls.push({ resolve, reject })),
      (value: string) => done.push(value),
      onFail,
    );
    return { calls, done, onFail, run };
  };

  it('drops the answer of an older call that arrives late', async () => {
    const { calls, done, run } = setup();
    const first = run();
    const second = run();
    calls[1].resolve('new');
    calls[0].resolve('old');
    await Promise.all([first, second]);
    expect(done).toEqual(['new']);
  });

  it('drops the failure of an older call', async () => {
    const { calls, onFail, run } = setup();
    const first = run();
    const second = run();
    calls[1].resolve('new');
    calls[0].reject();
    await Promise.all([first, second]);
    expect(onFail).not.toHaveBeenCalled();
  });

  it('finishes an older call only when the newest one has reported', async () => {
    const { calls, done, run } = setup();
    let seen: string[] = [];
    const first = run().then(() => (seen = [...done]));
    run();
    calls[0].resolve('old');
    setTimeout(() => calls[1].resolve('new'));
    await first;
    expect(seen).toEqual(['new']);
  });

  it('reports the failure of the newest call', async () => {
    const { calls, onFail, run } = setup();
    const only = run();
    calls[0].reject();
    await only;
    expect(onFail).toHaveBeenCalledTimes(1);
  });
});

describe('validateFaqForm', () => {
  it('accepts a filled form', () => {
    expect(validateFaqForm(valid, t)).toEqual({});
  });

  it('requires a question with letters or digits and an answer', () => {
    expect(validateFaqForm(emptyFaqForm, t)).toEqual({ question: t.faqErrRequired, answer: t.faqErrRequired });
    expect(validateFaqForm({ ...valid, question: '?!' }, t)).toEqual({ question: t.faqErrNoWords });
  });

  it('asks to shorten what is over a limit and counts an emoji as one character, like the API', () => {
    expect(textLength('👍❤️')).toBe(2);
    expect(validateFaqForm({ ...valid, question: 'a'.repeat(151), answer: 'a'.repeat(1001) }, t)).toEqual({
      question: 'Скоротіть до 150 символів',
      answer: 'Скоротіть до 1000 символів',
    });
    expect(validateFaqForm({ ...valid, question: 'a'.repeat(150), answer: '👍'.repeat(1000) }, t)).toEqual({});
  });

  it('limits the number and length of phrases', () => {
    const many = Array.from({ length: 31 }, (_, i) => `фраза ${i}`).join('\n');
    expect(validateFaqForm({ ...valid, phrases: many }, t)).toEqual({ phrases: 'Не більше 30 фраз' });
    expect(validateFaqForm({ ...valid, phrases: 'a'.repeat(151) }, t)).toEqual({
      phrases: 'Кожна фраза: не довше 150 символів',
    });
  });

  it('requires more than spaces', () => {
    expect(validateFaqForm({ ...valid, question: '   ', answer: '   ' }, t)).toEqual({
      question: t.faqErrRequired,
      answer: t.faqErrRequired,
    });
  });

  it('accepts phrases exactly at the limits', () => {
    const many = Array.from({ length: 30 }, (_, i) => `фраза ${i}`).join('\n');
    expect(validateFaqForm({ ...valid, phrases: many }, t)).toEqual({});
    expect(validateFaqForm({ ...valid, phrases: `a${'❤\uFE0F'.repeat(149)}` }, t)).toEqual({});
    expect(validateFaqForm({ ...valid, phrases: `a${'✔\uFE0E'.repeat(149)}` }, t)).toEqual({});
  });

  it.each(['???', '👍', '❤\uFE0F'])('rejects the phrase %s, which the API would silently drop', (phrase) => {
    expect(validateFaqForm({ ...valid, phrases: `доставка\n${phrase}` }, t)).toEqual({ phrases: t.faqErrNoWords });
  });

  it('reports one phrase problem at a time: mark, then count, then length', () => {
    const long = Array.from({ length: 31 }, () => 'a'.repeat(151));
    expect(validateFaqForm({ ...valid, phrases: [...long, '[номер]'].join('\n') }, t)).toEqual({
      phrases: t.faqErrPlaceholder,
    });
    expect(validateFaqForm({ ...valid, phrases: long.join('\n') }, t)).toEqual({ phrases: 'Не більше 30 фраз' });
  });

  it('finds marks in any case and allows them in the answer', () => {
    expect(validateFaqForm({ ...valid, question: '[НОМЕР] [EMAIL]', phrases: '[НІК]' }, t)).toEqual({
      question: t.faqErrPlaceholder,
      phrases: t.faqErrPlaceholder,
    });
    expect(validateFaqForm({ ...valid, answer: 'Напишіть [номер]' }, t)).toEqual({});
  });

  it.each(['[номер]', '[email]', '[нік]'])('blocks the mark %s in the question and in a phrase', (mark) => {
    expect(validateFaqForm({ ...valid, question: `Мій ${mark}?`, phrases: `напиши ${mark}` }, t)).toEqual({
      question: t.faqErrPlaceholder,
      phrases: t.faqErrPlaceholder,
    });
  });
});

describe('faqErrorMessage', () => {
  it('names the taken text and the limit in the interface language', () => {
    const duplicate = new FaqApiError(409, { code: 'FAQ_DUPLICATE', text: 'доставка', message: 'is already taken' });
    expect(faqErrorMessage(duplicate, t)).toBe('«доставка» вже є в іншій відповіді або зайнято ботом');
    expect(faqErrorMessage(new FaqApiError(409, { code: 'FAQ_LIMIT' }), t)).toContain('30');
  });

  it('never shows the API text for any other failure', () => {
    expect(faqErrorMessage(new FaqApiError(400, { message: ['question too long'] }), t)).toBe(t.faqErrGeneric);
    expect(faqErrorMessage(new TypeError('Failed to fetch'), t)).toBe(t.faqErrGeneric);
  });

  it('says that the entry is already deleted on a 404', () => {
    expect(faqErrorMessage(new FaqApiError(404, null), t)).toBe(t.faqErrNotFound);
    expect(isNotFound(new FaqApiError(404, null))).toBe(true);
    expect(isNotFound(new FaqApiError(500, null))).toBe(false);
    expect(isNotFound(new TypeError('Failed to fetch'))).toBe(false);
  });

  it('copes with a missing body or a missing duplicate text', () => {
    expect(faqErrorMessage(new FaqApiError(502, null), t)).toBe(t.faqErrGeneric);
    expect(faqErrorMessage(new FaqApiError(409, { code: 'FAQ_DUPLICATE' }), t)).toBe(
      '«» вже є в іншій відповіді або зайнято ботом',
    );
    expect(faqErrorMessage(new FaqApiError(409, { code: 'FAQ_LIMIT' }), t)).toBe(
      'Увімкнених відповідей може бути не більше 30. Вимкніть одну з наявних.',
    );
  });
});

describe('formatAskedTimes', () => {
  it.each([
    [0, 'запитали 0 разів'],
    [1, 'запитали 1 раз'],
    [2, 'запитали 2 рази'],
    [4, 'запитали 4 рази'],
    [12, 'запитали 12 разів'],
    [14, 'запитали 14 разів'],
    [22, 'запитали 22 рази'],
    [3, 'запитали 3 рази'],
    [5, 'запитали 5 разів'],
    [11, 'запитали 11 разів'],
    [21, 'запитали 21 раз'],
    [112, 'запитали 112 разів'],
  ])('uses the Ukrainian plural form for %i', (count, expected) => {
    expect(formatAskedTimes(count, 'uk')).toBe(expected);
  });

  it('speaks English too', () => {
    expect(formatAskedTimes(1, 'en')).toBe('asked 1 time');
    expect(formatAskedTimes(4, 'en')).toBe('asked 4 times');
    expect(formatAskedTimes(0, 'en')).toBe('asked 0 times');
  });
});
