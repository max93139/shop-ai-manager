const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const PER_MINUTE = 5;
export const PER_DAY = 30;

/** What the session keeps for the limits; a session stored before them has none. */
export interface AssistantUsage {
  asked: number[];
}

export type LimitVerdict = 'ok' | 'minute' | 'day';

const validTimes = (asked: unknown): number[] =>
  Array.isArray(asked) ? asked.filter((t): t is number => typeof t === 'number' && Number.isFinite(t)) : [];

/** Whether one more question may go to the model: 30 in a rolling 24 hours, checked first, and 5 a minute. */
export function checkLimit(asked: number[] | undefined, now: number): LimitVerdict {
  const times = validTimes(asked);
  if (times.filter((t) => now - t < DAY).length >= PER_DAY) return 'day';
  if (times.filter((t) => now - t < MINUTE).length >= PER_MINUTE) return 'minute';
  return 'ok';
}

/** The stored times with this question added and those older than 24 hours left out. */
export function recordQuestion(asked: number[] | undefined, now: number): number[] {
  return [...validTimes(asked).filter((t) => now - t < DAY), now];
}
