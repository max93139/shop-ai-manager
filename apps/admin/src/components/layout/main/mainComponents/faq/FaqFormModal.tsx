'use client';

import React, { useEffect, useRef, useState } from 'react';
import { FAQ_LIMITS, type FaqEntryResponse, type UnansweredQuestionResponse } from '@shop-ai/types';
import BaseModal from '@/components/common/BaseModal';
import { useTranslation } from '@/hooks/useTranslation';
import {
  ASSISTANT_ANSWER_PREVIEW,
  buildCreateBody,
  buildUpdateBody,
  emptyFaqForm,
  faqErrorMessage,
  isNotFound,
  parsePhrases,
  textLength,
  toFaqForm,
  validateFaqForm,
} from '@/utils/faqForm';
import { faqRequest } from './api';

interface FaqFormModalProps {
  /** The entry being edited; absent for a new one. */
  entry?: FaqEntryResponse;
  /** The unanswered question a new entry is created from. */
  source?: UnansweredQuestionResponse;
  onSaved: () => void;
  onClose: () => void;
}

const inputClass =
  'w-full rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface)] px-3 py-2 text-[13.5px] text-[var(--text)] focus:border-[var(--accent)] focus:outline-none';
const primaryClass =
  'rounded-[var(--radius-sm)] bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50';
const secondaryClass =
  'rounded-[var(--radius-sm)] border border-[var(--border)] px-3.5 py-2 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--surface-soft)] disabled:opacity-50';

export default function FaqFormModal({ entry, source, onSaved, onClose }: FaqFormModalProps) {
  const { t } = useTranslation();
  const [initial] = useState(() =>
    entry ? toFaqForm(entry) : { ...emptyFaqForm, question: source?.text.replace(/[\r\n]+/g, ' ') ?? '' },
  );
  const [form, setForm] = useState(initial);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const savingRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  const wasConfirmingRef = useRef(false);
  const errors = validateFaqForm(form, t);

  useEffect(() => {
    if (confirmingClose) keepEditingRef.current?.focus();
    else if (wasConfirmingRef.current) formRef.current?.querySelector('textarea')?.focus();
    wasConfirmingRef.current = confirmingClose;
  }, [confirmingClose]);

  const requestClose = () => {
    if (savingRef.current) return;
    if (confirmingClose) setConfirmingClose(false);
    else if (JSON.stringify(form) !== JSON.stringify(initial)) setConfirmingClose(true);
    else onClose();
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (savingRef.current) return;
    const invalid = (['question', 'phrases', 'answer'] as const).find((name) => errors[name]);
    if (invalid) {
      formRef.current?.querySelector<HTMLTextAreaElement>(`#faq-${invalid}`)?.focus();
      return;
    }
    const update = entry && buildUpdateBody(form, entry);
    if (update && Object.keys(update).length === 0) return onClose();

    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      if (entry) await faqRequest(`/faq/${entry.id}`, 'PATCH', update);
      else await faqRequest('/faq', 'POST', buildCreateBody(form, source?.id));
      onSaved();
      onClose();
    } catch (e) {
      if (isNotFound(e)) onSaved();
      setSaveError(faqErrorMessage(e, t));
      savingRef.current = false;
      setSaving(false);
    }
  };

  const field = (name: 'question' | 'phrases' | 'answer', label: string, rows: number, count: string, hint?: string) => {
    const error = submitted || form[name].trim() ? errors[name] : undefined;
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor={`faq-${name}`} className="text-[12.5px] font-semibold text-[var(--text)]">
            {label}
          </label>
          <span className="text-[11.5px] font-mono text-[var(--text-tertiary)]">{count}</span>
        </div>
        <textarea
          id={`faq-${name}`}
          rows={rows}
          value={form[name]}
          readOnly={saving}
          aria-invalid={Boolean(error)}
          aria-describedby={`faq-${name}-note`}
          onKeyDown={(e) => {
            if (name === 'question' && e.key === 'Enter') e.preventDefault();
          }}
          onChange={(e) => {
            const { value } = e.target;
            setForm({ ...form, [name]: name === 'question' ? value.replace(/[\r\n]+/g, ' ') : value });
          }}
          className={inputClass}
        />
        <div id={`faq-${name}-note`} className="text-[11.5px]">
          {error && <p className="text-danger">{error}</p>}
          {hint && <p className="text-[var(--text-tertiary)]">{hint}</p>}
        </div>
      </div>
    );
  };

  const counter = (value: number, max: number) => `${value}/${max}`;

  return (
    <BaseModal
      isOpen
      onClose={requestClose}
      title={entry ? t.faqFormEditTitle : t.faqFormNewTitle}
      maxWidthClass="max-w-xl"
    >
      {confirmingClose ? (
        <div>
          <p id="faq-discard-text" className="text-[13.5px] text-[var(--text)]">
            {t.faqDiscardText}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={onClose} className={secondaryClass}>
              {t.faqDiscard}
            </button>
            <button
              ref={keepEditingRef}
              type="button"
              aria-describedby="faq-discard-text"
              onClick={() => setConfirmingClose(false)}
              className={primaryClass}
            >
              {t.faqKeepEditing}
            </button>
          </div>
        </div>
      ) : (
        <form ref={formRef} onSubmit={submit} className="flex flex-col gap-4">
          {source && (
            <div className="rounded-[var(--radius-sm)] bg-[var(--surface-soft)] px-3 py-2">
              <p className="text-[11.5px] font-semibold text-[var(--text-tertiary)]">{t.faqSourceLabel}</p>
              <p className="text-[13px] text-[var(--text)] break-words">{source.text}</p>
            </div>
          )}
          {field('question', t.faqQuestionLabel, 2, counter(textLength(form.question.trim()), FAQ_LIMITS.question))}
          {field(
            'phrases',
            t.faqPhrasesLabel,
            4,
            counter(parsePhrases(form.phrases).length, FAQ_LIMITS.phrases),
            t.faqPhrasesHint,
          )}
          {field(
            'answer',
            t.faqAnswerLabel,
            6,
            counter(textLength(form.answer.trim()), FAQ_LIMITS.answer),
            t.faqAnswerHint.replace('{count}', String(ASSISTANT_ANSWER_PREVIEW)),
          )}
          <label className="flex items-center gap-2 text-[13px] text-[var(--text)]">
            <input
              type="checkbox"
              checked={form.enabled}
              disabled={saving}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              className="h-4 w-4 accent-[var(--accent)]"
            />
            {t.faqEnabled}
          </label>
          {saveError && (
            <p role="alert" className="text-[13px] text-danger">
              {saveError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={requestClose} disabled={saving} className={secondaryClass}>
              {t.faqCancel}
            </button>
            <button type="submit" disabled={saving} className={primaryClass}>
              {t.saveBtn}
            </button>
          </div>
        </form>
      )}
    </BaseModal>
  );
}
