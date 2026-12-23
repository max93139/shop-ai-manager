import { prisma } from '@shop-ai/database';
import type { FaqEntry } from '@shop-ai/database';
import { normalize } from './normalize';

/** Lowest pg_trgm similarity that counts as the same question. A wrong answer is worse than the fallback. */
export const FAQ_THRESHOLD = 0.7;
/** How far the best entry must lead the second best; otherwise the question is ambiguous. */
export const FAQ_MARGIN = 0.15;
const MAX_TEXT_LENGTH = 500;

export type FaqMatch = { kind: 'faq'; entry: FaqEntry } | { kind: 'orders' };

/** Ways to ask about one's orders. They compete with the FAQ entries in the same comparison. */
export const ORDER_PHRASES = [
  'де моє замовлення',
  'де моя посилка',
  'статус замовлення',
  'де мій заказ',
  'где мой заказ',
  'где моя посылка',
  'статус заказа',
];

/** Topic buttons: only entries with these slugs get one, in this order. */
export const TOPIC_LABELS: Record<string, string> = {
  delivery: 'Доставка',
  payment: 'Оплата',
  returns: 'Повернення',
  sizes: 'Розміри',
};

type Owner = FaqEntry | 'orders';
interface Candidate {
  owner: Owner;
  text: string;
}

const toMatch = (owner: Owner): FaqMatch => (owner === 'orders' ? { kind: 'orders' } : { kind: 'faq', entry: owner });

async function loadCandidates(): Promise<Candidate[]> {
  const entries = await prisma.faqEntry.findMany({ where: { enabled: true }, orderBy: { createdAt: 'asc' } });
  const candidates: Candidate[] = [];
  for (const entry of entries) {
    for (const raw of [entry.question, ...entry.phrases]) {
      const text = normalize(raw);
      if (text) candidates.push({ owner: entry, text });
    }
  }
  for (const raw of ORDER_PHRASES) candidates.push({ owner: 'orders', text: normalize(raw) });
  return candidates;
}

/**
 * Finds the ready answer for a customer's text: an exact match after normalizing, otherwise the best pg_trgm
 * similarity to an entry's question or phrases. Returns `null` when nothing is close enough or when the best
 * two entries are too close to tell apart.
 */
export async function matchFaq(text: string): Promise<FaqMatch | null> {
  if (text.length > MAX_TEXT_LENGTH) return null;
  const query = normalize(text);
  if (!query) return null;

  const candidates = await loadCandidates();

  const exact = new Set(candidates.filter((c) => c.text === query).map((c) => c.owner));
  if (exact.size > 0) return exact.size === 1 ? toMatch([...exact][0]) : null;

  const rows = await prisma.$queryRaw<{ i: bigint; score: number }[]>`
    SELECT u.i, similarity(u.t, ${query}) AS score
    FROM unnest(${candidates.map((c) => c.text)}::text[]) WITH ORDINALITY AS u(t, i)`;

  const best = new Map<Owner, number>();
  for (const { i, score } of rows) {
    const owner = candidates[Number(i) - 1].owner;
    best.set(owner, Math.max(best.get(owner) ?? 0, score));
  }

  const [top, second] = [...best.entries()].sort((a, b) => b[1] - a[1]);
  if (!top || top[1] < FAQ_THRESHOLD) return null;
  if (second && top[1] - second[1] < FAQ_MARGIN) return null;
  return toMatch(top[0]);
}

/** Enabled entries that have a topic button. */
export async function listFaqTopics(): Promise<{ slug: string; label: string }[]> {
  const entries = await prisma.faqEntry.findMany({
    where: { enabled: true, slug: { in: Object.keys(TOPIC_LABELS) } },
    select: { slug: true },
  });
  const enabled = new Set(entries.map((e) => e.slug));
  return Object.entries(TOPIC_LABELS)
    .filter(([slug]) => enabled.has(slug))
    .map(([slug, label]) => ({ slug, label }));
}

/** Answer of an enabled entry, or `null` when it was disabled or deleted. */
export async function findFaqAnswer(slug: string): Promise<string | null> {
  const entry = await prisma.faqEntry.findFirst({ where: { slug, enabled: true }, select: { answer: true } });
  return entry?.answer ?? null;
}
