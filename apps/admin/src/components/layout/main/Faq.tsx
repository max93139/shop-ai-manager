'use client';

import React, { useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import type { FaqEntryResponse, UnansweredQuestionResponse } from '@shop-ai/types';
import { useTranslation } from '@/hooks/useTranslation';
import { faqErrorMessage, isNotFound } from '@/utils/faqForm';
import { ConfirmModal, FaqAnswers, FaqFormModal, FaqQuestions, faqRequest, useFaqList } from './mainComponents/faq';

export default function Faq() {
  const { t } = useTranslation();
  const entries = useFaqList<FaqEntryResponse>('/faq');
  const questions = useFaqList<UnansweredQuestionResponse>('/faq/questions');
  const [tab, setTab] = useState<'answers' | 'questions'>('answers');
  const [form, setForm] = useState<{ entry?: FaqEntryResponse; source?: UnansweredQuestionResponse } | null>(null);
  const [deleting, setDeleting] = useState<FaqEntryResponse | null>(null);
  const [dismissing, setDismissing] = useState<UnansweredQuestionResponse | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);

  const togglingRef = useRef(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const toggle = async ({ id, enabled }: FaqEntryResponse) => {
    if (togglingRef.current) return;
    togglingRef.current = true;
    setTogglingId(id);
    setToggleError(null);
    try {
      await faqRequest(`/faq/${id}`, 'PATCH', { enabled: !enabled });
    } catch (e) {
      setToggleError(faqErrorMessage(e, t));
    }
    try {
      await entries.reload();
    } finally {
      togglingRef.current = false;
      setTogglingId(null);
    }
  };

  const reloadEntries = () => {
    setToggleError(null);
    return entries.reload();
  };

  /** A row that is already gone counts as removed; the list is reloaded after any outcome. */
  const remove = async (path: string, reload: () => Promise<void>) => {
    try {
      await faqRequest(path, 'DELETE');
    } catch (e) {
      if (!isNotFound(e)) throw e;
    } finally {
      await reload();
    }
  };

  const tabs = [
    { key: 'answers', label: t.faqTabAnswers, count: undefined },
    { key: 'questions', label: t.faqTabQuestions, count: questions.items?.length },
  ] as const;

  const moveTab = (event: React.KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (tabs.findIndex(({ key }) => key === tab) + step + tabs.length) % tabs.length;
    setTab(tabs[next].key);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className="page-container">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-tight text-[var(--text)]">{t.faqTitle}</h1>
          <p className="text-[13px] sm:text-[14px] text-[var(--text-secondary)] mt-0.5">{t.faqSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setForm({})}
          className="inline-flex items-center gap-1.5 self-start rounded-[var(--radius-sm)] bg-[var(--accent)] px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-[var(--accent-hover)]"
        >
          <Plus className="h-4 w-4" />
          {t.faqNewBtn}
        </button>
      </div>

      <div role="tablist" aria-label={t.faqTitle} className="flex items-center gap-1.5 border-b border-[var(--border)]">
        {tabs.map(({ key, label, count }, index) => (
          <button
            key={key}
            ref={(node) => {
              tabRefs.current[index] = node;
            }}
            type="button"
            role="tab"
            id={`faq-tab-${key}`}
            aria-selected={tab === key}
            aria-controls={tab === key ? 'faq-tabpanel' : undefined}
            tabIndex={tab === key ? 0 : -1}
            onKeyDown={moveTab}
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-2 px-3 py-2.5 text-[13px] font-medium border-b-2 -mb-[1px] ${
              tab === key
                ? 'border-[var(--text)] text-[var(--text)]'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text)]'
            }`}
          >
            {label}
            {count !== undefined && (
              <span className="rounded-full bg-[var(--surface-sunken)] px-2 py-0.5 text-[11px] font-mono text-[var(--text-tertiary)]">
                {count}
              </span>
            )}
          </button>
        ))}
      </div>

      {toggleError && tab === 'answers' && (
        <p role="alert" className="rounded-[var(--radius-sm)] bg-danger-soft px-4 py-3 text-[13px] text-danger">
          {toggleError}
        </p>
      )}

      <div role="tabpanel" id="faq-tabpanel" aria-labelledby={`faq-tab-${tab}`} className="flex flex-col gap-4">
        {tab === 'answers' ? (
          <FaqAnswers
            items={entries.items}
            failed={entries.failed}
            togglingId={togglingId}
            onRetry={reloadEntries}
            onToggle={toggle}
            onEdit={(entry) => setForm({ entry })}
            onDelete={setDeleting}
          />
        ) : (
          <FaqQuestions
            items={questions.items}
            failed={questions.failed}
            onRetry={questions.reload}
            onAnswer={(source) => setForm({ source })}
            onDismiss={setDismissing}
          />
        )}
      </div>

      {form && (
        <FaqFormModal
          key={form.entry?.id ?? form.source?.id ?? 'new'}
          {...form}
          onClose={() => setForm(null)}
          onSaved={() => {
            reloadEntries();
            if (form.source) questions.reload();
          }}
        />
      )}
      {deleting && (
        <ConfirmModal
          key={`delete-${deleting.id}`}
          title={t.faqDeleteTitle}
          subject={deleting.question}
          text={deleting.slug ? `${t.faqDeleteText} ${t.faqDeleteSlugText}` : t.faqDeleteText}
          confirmLabel={t.faqDelete}
          onConfirm={() => remove(`/faq/${deleting.id}`, reloadEntries)}
          onClose={() => setDeleting(null)}
        />
      )}
      {dismissing && (
        <ConfirmModal
          key={`dismiss-${dismissing.id}`}
          title={t.faqDismissTitle}
          subject={dismissing.text}
          text={t.faqDismissText}
          confirmLabel={t.faqDismiss}
          onConfirm={() => remove(`/faq/questions/${dismissing.id}`, questions.reload)}
          onClose={() => setDismissing(null)}
        />
      )}
    </div>
  );
}
