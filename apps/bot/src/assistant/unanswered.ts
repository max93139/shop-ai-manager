import { randomUUID } from 'crypto';
import { Prisma, prisma } from '@shop-ai/database';
import { UNANSWERED_RETENTION_DAYS, normalize } from '@shop-ai/types';
import { describeError } from '../bot-error';
import { redact, withoutPersonalData } from './redact';

/** Longest question the bot looks up, sends to the assistant or stores. */
export const MAX_QUESTION = 500;
export const CLEANUP_EVERY_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const expiryDate = (now: Date) => new Date(now.getTime() - UNANSWERED_RETENTION_DAYS * DAY_MS);

/** The question without personal data, or `null` when it is too long or nothing but personal data and punctuation. */
export function storedForm(question: string): { text: string; normalized: string } | null {
  if (question.length > MAX_QUESTION || !normalize(withoutPersonalData(question))) return null;
  const text = redact(question).trim();
  return { text, normalized: normalize(text) };
}

/**
 * Stores a question the bot could not answer, or counts it once more. One statement, so two chats asking the same
 * new question at once get one row. A row past the retention that is not deleted yet starts again.
 * The columns hold UTC without a zone, while raw parameters arrive with one, hence the conversion.
 */
export async function saveUnanswered(question: string, now = new Date()): Promise<void> {
  const stored = storedForm(question);
  if (!stored) return;
  const askedAt = Prisma.sql`(${now}::timestamptz AT TIME ZONE 'UTC')`;
  const expired = Prisma.sql`q."lastAskedAt" < (${expiryDate(now)}::timestamptz AT TIME ZONE 'UTC')`;
  await prisma.$executeRaw`
    INSERT INTO unanswered_questions AS q (id, text, normalized, count, "createdAt", "lastAskedAt")
    VALUES (${randomUUID()}, ${stored.text}, ${stored.normalized}, 1, ${askedAt}, ${askedAt})
    ON CONFLICT (normalized) DO UPDATE SET
      text = CASE WHEN ${expired} THEN EXCLUDED.text ELSE q.text END,
      count = CASE WHEN ${expired} THEN 1 ELSE q.count + 1 END,
      "createdAt" = CASE WHEN ${expired} THEN EXCLUDED."createdAt" ELSE q."createdAt" END,
      "lastAskedAt" = EXCLUDED."lastAskedAt"`;
}

export async function deleteExpiredQuestions(now = new Date()): Promise<void> {
  await prisma.unansweredQuestion.deleteMany({ where: { lastAskedAt: { lt: expiryDate(now) } } });
}

/** Deletes expired questions now and every 6 hours; returns the function that stops it. A failure is only logged. */
export function startCleanup(clean: () => Promise<unknown> = deleteExpiredQuestions): () => void {
  const run = () => {
    clean().catch((err) => console.error('Failed to delete expired questions:', describeError(err)));
  };
  run();
  const timer = setInterval(run, CLEANUP_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
