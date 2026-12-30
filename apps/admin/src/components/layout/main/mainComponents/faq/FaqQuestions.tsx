'use client';

import React from 'react';
import type { UnansweredQuestionResponse } from '@shop-ai/types';
import { useTranslation } from '@/hooks/useTranslation';
import { formatAskedTimes } from '@/utils/faqForm';
import { formatRelativeTime } from '@/utils/format';
import FaqListState from './FaqListState';

interface FaqQuestionsProps {
  items: UnansweredQuestionResponse[] | null;
  failed: boolean;
  onRetry: () => void;
  onAnswer: (question: UnansweredQuestionResponse) => void;
  onDismiss: (question: UnansweredQuestionResponse) => void;
}

export default function FaqQuestions({ onAnswer, onDismiss, ...list }: FaqQuestionsProps) {
  const { t, language } = useTranslation();

  return (
    <FaqListState {...list} emptyTitle={t.faqNoQuestionsTitle} emptyDesc={t.faqNoQuestionsDesc}>
      {(question) => (
        <li key={question.id} className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 sm:px-5">
          <div className="min-w-0 flex-1">
            <p className="text-[14px] text-[var(--text)] break-words">{question.text}</p>
            <p className="text-[11.5px] text-[var(--text-tertiary)] mt-1">
              {formatAskedTimes(question.count, language)} · {t.faqLastAsked}{' '}
              {formatRelativeTime(question.lastAskedAt, language)}
            </p>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
            <button
              type="button"
              aria-label={`${t.faqCreateFromQuestion}: ${question.text}`}
              onClick={() => onAnswer(question)}
              className="rounded-sm border border-[var(--border)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              {t.faqCreateFromQuestion}
            </button>
            <button
              type="button"
              aria-label={`${t.faqDismiss}: ${question.text}`}
              onClick={() => onDismiss(question)}
              className="rounded-sm border border-[var(--border)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-danger"
            >
              {t.faqDismiss}
            </button>
          </div>
        </li>
      )}
    </FaqListState>
  );
}
