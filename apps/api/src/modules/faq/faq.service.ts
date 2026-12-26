import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { prisma, type FaqEntry, type Prisma } from '@shop-ai/database';
import {
  FAQ_LIMITS,
  ORDER_PHRASES,
  UNANSWERED_RETENTION_DAYS,
  normalize,
  type FaqConflictCode,
  type FaqConflictResponse,
  type FaqEntryResponse,
  type UnansweredQuestionResponse,
} from '@shop-ai/types';
import type { CreateFaqDto } from './dto/create-faq.dto';
import type { UpdateFaqDto } from './dto/update-faq.dto';

const MAX_QUESTIONS = 100;
const DAY_MS = 24 * 60 * 60 * 1000;

const toResponse = (entry: FaqEntry): FaqEntryResponse => ({
  id: entry.id,
  slug: entry.slug,
  question: entry.question,
  phrases: entry.phrases,
  answer: entry.answer,
  enabled: entry.enabled,
  createdAt: entry.createdAt.toISOString(),
  updatedAt: entry.updatedAt.toISOString(),
});

const conflict = (code: FaqConflictCode, message: string, text?: string) =>
  new ConflictException({ statusCode: 409, code, message, text } satisfies FaqConflictResponse);

function assertHasWords(question: string) {
  if (!normalize(question)) throw new BadRequestException('Question must contain letters or digits');
}

/** Drops blank phrases and those that repeat the question or an earlier phrase. */
function uniquePhrases(question: string, phrases: string[]): string[] {
  const seen = new Set(['', normalize(question)]);
  return phrases.filter((phrase) => {
    const key = normalize(phrase);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Runs `work` in a transaction that no other FAQ write can overlap, so the duplicate and limit checks still hold
 * when the row is written.
 */
function withFaqLock<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('faq_entries'))`;
    return work(tx);
  });
}

/** The bot answers nothing when two owners match a text exactly, so each text may have only one. */
async function assertFree(tx: Prisma.TransactionClient, texts: string[], ownId?: string) {
  const others = await tx.faqEntry.findMany({
    where: ownId ? { id: { not: ownId } } : {},
    select: { question: true, phrases: true },
  });
  const taken = new Set([...ORDER_PHRASES, ...others.flatMap((e) => [e.question, ...e.phrases])].map(normalize));
  const duplicate = texts.find((text) => taken.has(normalize(text)));
  if (duplicate !== undefined) throw conflict('FAQ_DUPLICATE', `"${duplicate}" is already taken`, duplicate);
}

async function assertRoomForEnabled(tx: Prisma.TransactionClient) {
  const enabled = await tx.faqEntry.count({ where: { enabled: true } });
  if (enabled >= FAQ_LIMITS.enabledEntries) {
    throw conflict('FAQ_LIMIT', `No more than ${FAQ_LIMITS.enabledEntries} entries can be enabled`);
  }
}

@Injectable()
export class FaqService {
  async list(): Promise<FaqEntryResponse[]> {
    const entries = await prisma.faqEntry.findMany({ orderBy: { createdAt: 'asc' } });
    return entries.map(toResponse);
  }

  async create({ sourceQuestionId, question, answer, enabled = true, ...dto }: CreateFaqDto) {
    assertHasWords(question);
    const phrases = uniquePhrases(question, dto.phrases ?? []);

    return withFaqLock(async (tx) => {
      await assertFree(tx, [question, ...phrases]);
      if (enabled) await assertRoomForEnabled(tx);
      const entry = await tx.faqEntry.create({ data: { question, phrases, answer, enabled } });
      if (sourceQuestionId) await tx.unansweredQuestion.deleteMany({ where: { id: sourceQuestionId } });
      return toResponse(entry);
    });
  }

  /**
   * Only the texts sent are checked, so an entry that already clashes can still be disabled or re-answered.
   * Enabling checks all of its texts, because an active clash stops the bot from matching them.
   */
  async update(id: string, { question, answer, enabled, ...dto }: UpdateFaqDto) {
    if (question !== undefined) assertHasWords(question);

    return withFaqLock(async (tx) => {
      const current = await tx.faqEntry.findUnique({ where: { id } });
      if (!current) throw new NotFoundException('FAQ entry not found');

      const nextQuestion = question ?? current.question;
      const sentPhrases = dto.phrases && uniquePhrases(nextQuestion, dto.phrases);
      const phrases = sentPhrases ?? (question === undefined ? undefined : uniquePhrases(question, current.phrases));
      const enabling = enabled === true && !current.enabled;
      const texts = enabling
        ? [nextQuestion, ...(phrases ?? current.phrases)]
        : [...(question === undefined ? [] : [question]), ...(sentPhrases ?? [])];
      if (texts.length > 0) await assertFree(tx, texts, id);
      if (enabling) await assertRoomForEnabled(tx);

      return toResponse(await tx.faqEntry.update({ where: { id }, data: { question, phrases, answer, enabled } }));
    });
  }

  async remove(id: string) {
    const result = await withFaqLock((tx) => tx.faqEntry.deleteMany({ where: { id } }));
    if (result.count === 0) throw new NotFoundException('FAQ entry not found');
    return { success: true };
  }

  async listQuestions(): Promise<UnansweredQuestionResponse[]> {
    const rows = await prisma.unansweredQuestion.findMany({
      where: { lastAskedAt: { gte: new Date(Date.now() - UNANSWERED_RETENTION_DAYS * DAY_MS) } },
      orderBy: [{ count: 'desc' }, { lastAskedAt: 'desc' }],
      take: MAX_QUESTIONS,
      select: { id: true, text: true, count: true, lastAskedAt: true },
    });
    return rows.map((row) => ({ ...row, lastAskedAt: row.lastAskedAt.toISOString() }));
  }

  async removeQuestion(id: string) {
    const result = await prisma.unansweredQuestion.deleteMany({ where: { id } });
    if (result.count === 0) throw new NotFoundException('Question not found');
    return { success: true };
  }
}
