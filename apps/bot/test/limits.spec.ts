import { checkLimit, recordQuestion } from '../src/assistant/limits';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const now = Date.UTC(2026, 11, 24, 12);

describe('question limits', () => {
  it('allows a session that has never asked, including one stored before the limits existed', () => {
    expect(checkLimit(undefined, now)).toBe('ok');
    expect(checkLimit([], now)).toBe('ok');
  });

  it('allows 5 questions a minute and refuses the sixth', () => {
    let asked: number[] | undefined;
    for (let i = 0; i < 5; i++) {
      expect(checkLimit(asked, now + i)).toBe('ok');
      asked = recordQuestion(asked, now + i);
    }
    expect(checkLimit(asked, now + 10)).toBe('minute');
    expect(checkLimit(asked, now + MINUTE + 5)).toBe('ok');
  });

  it('allows 30 questions in a rolling 24 hours', () => {
    let asked: number[] = [];
    for (let i = 0; i < 30; i++) asked = recordQuestion(asked, now + i * 10 * MINUTE);
    const last = now + 29 * 10 * MINUTE;

    expect(checkLimit(asked, last + 10 * MINUTE)).toBe('day');
    expect(checkLimit(asked, now + DAY - 1)).toBe('day');
    expect(checkLimit(asked, now + DAY + 1)).toBe('ok');
  });

  it('reports the day limit, not a quick retry, when both limits are reached', () => {
    let asked: number[] = [];
    for (let i = 0; i < 25; i++) asked = recordQuestion(asked, now + i * 10 * MINUTE);
    const late = now + 25 * 10 * MINUTE;
    for (let i = 0; i < 5; i++) asked = recordQuestion(asked, late + i);
    expect(checkLimit(asked, late + 10)).toBe('day');
  });

  it('keeps only the questions of the last 24 hours', () => {
    const asked = recordQuestion([now - DAY - 1, now - DAY + 1000], now);
    expect(asked).toEqual([now - DAY + 1000, now]);
  });

  it('survives a restart: the times are plain JSON in the session', () => {
    let asked: number[] = [];
    for (let i = 0; i < 5; i++) asked = recordQuestion(asked, now + i);
    const restored = JSON.parse(JSON.stringify({ assistant: { asked } })).assistant.asked;
    expect(checkLimit(restored, now + 100)).toBe('minute');
  });

  it('ignores a malformed stored value', () => {
    expect(checkLimit('oops' as unknown as number[], now)).toBe('ok');
    expect(recordQuestion([null, 'x'] as unknown as number[], now)).toEqual([now]);
  });
});
