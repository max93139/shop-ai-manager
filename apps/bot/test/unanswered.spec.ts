import { CLEANUP_EVERY_MS, startCleanup, storedForm } from '../src/assistant/unanswered';

describe('storedForm', () => {
  it('trims the text and removes personal data from both forms', () => {
    expect(storedForm('  Чи є подарункова УПАКОВКА? Мій номер 067 123 45 67, @ivan_shop, ivan@mail.test ')).toEqual({
      text: 'Чи є подарункова УПАКОВКА? Мій номер [номер], [нік], [email]',
      normalized: 'чи є подарункова упаковка мій номер номер нік email',
    });
  });

  it.each([
    ['a phone', '+380 67 123 45 67'],
    ['several kinds of personal data', '0671234567, ivan@mail.test @ivan_shop'],
    ['punctuation', '?!...'],
    ['emoji', '👍'],
    ['spaces', '   '],
    ['over 500 characters', 'а'.repeat(501)],
  ])('stores nothing for %s', (_, question) => {
    expect(storedForm(question)).toBeNull();
  });

  it('stores a question of exactly 500 characters', () => {
    expect(storedForm('а'.repeat(500))?.text).toHaveLength(500);
  });
});

describe('startCleanup', () => {
  let errorLog: jest.SpyInstance;
  beforeEach(() => {
    jest.useFakeTimers();
    errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('cleans at once and every 6 hours until it is stopped', async () => {
    const clean = jest.fn().mockResolvedValue(undefined);
    const stop = startCleanup(clean);
    expect(clean).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(CLEANUP_EVERY_MS * 2);
    expect(CLEANUP_EVERY_MS).toBe(21_600_000);
    expect(clean).toHaveBeenCalledTimes(3);

    stop();
    await jest.advanceTimersByTimeAsync(CLEANUP_EVERY_MS * 2);
    expect(clean).toHaveBeenCalledTimes(3);
  });

  it('logs a failure without its message and keeps going', async () => {
    const clean = jest.fn().mockRejectedValue(new Error('failed near "0671234567"'));
    const stop = startCleanup(clean);
    await jest.advanceTimersByTimeAsync(CLEANUP_EVERY_MS);
    stop();

    expect(clean).toHaveBeenCalledTimes(2);
    expect(errorLog).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain('0671234567');
  });

  it('does not keep the process running', () => {
    const unref = jest.fn();
    jest.spyOn(globalThis, 'setInterval').mockReturnValue({ unref } as unknown as NodeJS.Timeout);
    startCleanup(jest.fn().mockResolvedValue(undefined));
    expect(unref).toHaveBeenCalled();
  });
});
