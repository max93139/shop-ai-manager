'use client';

import React from 'react';
import { useTranslation } from '@/hooks/useTranslation';

interface FaqListStateProps<T> {
  items: T[] | null;
  failed: boolean;
  onRetry: () => void;
  emptyTitle: string;
  emptyDesc: string;
  children: (item: T) => React.ReactNode;
}

export default function FaqListState<T>({ items, failed, onRetry, emptyTitle, emptyDesc, children }: FaqListStateProps<T>) {
  const { t } = useTranslation();

  return (
    <>
      {failed && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-[var(--border)] bg-danger-soft px-4 py-3 text-[13px] text-danger"
        >
          <span>{t.faqLoadFailed}</span>
          <button type="button" onClick={onRetry} className="font-semibold underline">
            {t.faqRetry}
          </button>
        </div>
      )}

      {items && items.length > 0 ? (
        <ul className="flex flex-col divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          {items.map(children)}
        </ul>
      ) : failed ? null : items === null ? (
        <div className="h-40 animate-pulse rounded-lg border border-[var(--border)] bg-[var(--surface-soft)]" />
      ) : (
        <div className="flex flex-col items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] p-12 text-center">
          <h3 className="text-[16px] font-semibold tracking-tight text-[var(--text)]">{emptyTitle}</h3>
          <p className="text-[13px] text-[var(--text-secondary)] mt-1 max-w-[360px]">{emptyDesc}</p>
        </div>
      )}
    </>
  );
}
