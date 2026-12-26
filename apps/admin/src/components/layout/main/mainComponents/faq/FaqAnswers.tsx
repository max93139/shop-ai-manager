'use client';

import React from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import type { FaqEntryResponse } from '@shop-ai/types';
import { useTranslation } from '@/hooks/useTranslation';
import FaqListState from './FaqListState';

interface FaqAnswersProps {
  items: FaqEntryResponse[] | null;
  failed: boolean;
  /** The entry whose switch is being saved. */
  togglingId: string | null;
  onRetry: () => void;
  onToggle: (entry: FaqEntryResponse) => void;
  onEdit: (entry: FaqEntryResponse) => void;
  onDelete: (entry: FaqEntryResponse) => void;
}

export default function FaqAnswers({ togglingId, onToggle, onEdit, onDelete, ...list }: FaqAnswersProps) {
  const { t } = useTranslation();

  return (
    <FaqListState {...list} emptyTitle={t.faqEmptyTitle} emptyDesc={t.faqEmptyDesc}>
      {(entry) => (
        <li key={entry.id} className="flex items-center gap-3 p-4 sm:px-5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[14px] font-semibold text-[var(--text)] break-words">{entry.question}</span>
              {entry.slug && (
                <span className="rounded-full bg-[var(--surface-sunken)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                  {t.faqBotBadge}
                </span>
              )}
            </div>
            <p className="text-[13px] text-[var(--text-secondary)] mt-1 line-clamp-2 break-words">{entry.answer}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={entry.enabled}
            aria-label={`${t.faqEnabled}: ${entry.question}`}
            aria-disabled={togglingId !== null}
            onClick={() => togglingId === null && onToggle(entry)}
            className={`relative h-5 w-9 shrink-0 rounded-full transition-colors aria-disabled:opacity-50 ${
              entry.enabled ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
            }`}
          >
            <span
              className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${
                entry.enabled ? 'translate-x-4' : ''
              }`}
            />
          </button>
          <button
            type="button"
            title={t.faqEdit}
            aria-label={`${t.faqEdit}: ${entry.question}`}
            aria-disabled={togglingId !== null}
            onClick={() => togglingId === null && onEdit(entry)}
            className="aria-disabled:opacity-50 rounded-sm p-1.5 text-[var(--text-tertiary)] hover:text-[var(--accent)] hover:bg-[var(--surface-soft)]"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={t.faqDelete}
            aria-label={`${t.faqDelete}: ${entry.question}`}
            aria-disabled={togglingId !== null}
            onClick={() => togglingId === null && onDelete(entry)}
            className="aria-disabled:opacity-50 rounded-sm p-1.5 text-[var(--text-tertiary)] hover:text-danger hover:bg-danger-soft"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </li>
      )}
    </FaqListState>
  );
}
