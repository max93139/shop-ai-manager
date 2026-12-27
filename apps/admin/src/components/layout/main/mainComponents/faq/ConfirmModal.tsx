'use client';

import React, { useState } from 'react';
import BaseModal from '@/components/common/BaseModal';
import { useTranslation } from '@/hooks/useTranslation';
import { faqErrorMessage } from '@/utils/faqForm';

interface ConfirmModalProps {
  title: string;
  /** The question the action applies to. */
  subject: string;
  text: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}

export default function ConfirmModal({ title, subject, text, confirmLabel, onConfirm, onClose }: ConfirmModalProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (!busy) onClose();
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      setError(faqErrorMessage(e, t));
      setBusy(false);
    }
  };

  return (
    <BaseModal isOpen onClose={close} title={title}>
      <p className="mb-2 text-[13.5px] font-semibold text-[var(--text)] break-words">{subject}</p>
      <p className="text-[13.5px] text-[var(--text-secondary)]">{text}</p>
      {error && (
        <p role="alert" className="mt-3 text-[13px] text-danger">
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={close}
          disabled={busy}
          className="rounded-[var(--radius-sm)] border border-[var(--border)] px-3.5 py-2 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--surface-soft)] disabled:opacity-50"
        >
          {t.faqCancel}
        </button>
        <button
          type="button"
          onClick={confirm}
          disabled={busy}
          className="rounded-[var(--radius-sm)] border border-[var(--border)] bg-danger-soft px-3.5 py-2 text-[13px] font-semibold text-danger disabled:opacity-50"
        >
          {confirmLabel}
        </button>
      </div>
    </BaseModal>
  );
}
