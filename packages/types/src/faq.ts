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

export const FAQ_LIMITS = {
  question: 150,
  answer: 1000,
  /** How much of an answer the AI assistant is given; the rest is cut. */
  assistantAnswer: 400,
  /** How many phrases one entry may have. */
  phrases: 30,
  /** Length of one phrase. */
  phrase: 150,
  enabledEntries: 30,
} as const;

/** An unanswered question is kept and shown this long after it was last asked. */
export const UNANSWERED_RETENTION_DAYS = 30;

export type FaqConflictCode = 'FAQ_DUPLICATE' | 'FAQ_LIMIT';

/** Body of a 409 from the FAQ endpoints. */
export interface FaqConflictResponse {
  statusCode: 409;
  code: FaqConflictCode;
  message: string;
  /** For `FAQ_DUPLICATE`: the question or phrase that is already taken, as it was sent. */
  text?: string;
}

export interface FaqEntryResponse {
  id: string;
  /** Set only on the built-in entries, which have a topic button in the bot. */
  slug: string | null;
  question: string;
  phrases: string[];
  answer: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UnansweredQuestionResponse {
  id: string;
  text: string;
  count: number;
  lastAskedAt: string;
}
