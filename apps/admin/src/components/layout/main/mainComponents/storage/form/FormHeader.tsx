'use client';

import React from 'react';
import { ArrowLeft, Send } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';

export interface FormHeaderProps {
  name: string;
  category: string;
  brand: string;
  isEditing?: boolean;
  saving?: boolean;
  onBack: () => void;
  onSave?: () => void;
  onPublishTelegram?: () => void;
}

export default function FormHeader({
  name,
  category,
  brand,
  isEditing,
  saving,
  onBack,
  onSave,
  onPublishTelegram,
}: FormHeaderProps) {
  const { t, translateCategory } = useTranslation();

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <div className="flex items-center gap-2 text-[13px] text-[var(--text-tertiary)] mb-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 hover:text-[var(--text)] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t.catalogAndInventory}</span>
          </button>
          <span>/</span>
          <span className="font-semibold text-[var(--text)]">
            {name.trim() || t.newProduct}
          </span>
        </div>
        <h1 className="text-[22px] sm:text-[24px] font-semibold text-[var(--text)] tracking-tight">
          {name.trim() || t.newProduct}
        </h1>
        <p className="font-mono text-[12.5px] sm:text-[13px] text-[var(--text-secondary)] mt-1">
          {isEditing ? t.editProductTitle : t.draftStatus} · {translateCategory(category)}
          {brand ? ` · ${brand}` : ''}
        </p>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onPublishTelegram}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-[13px] font-semibold text-[var(--text)] shadow-sm hover:bg-[var(--surface-soft)] transition-all"
        >
          <Send className="h-3.5 w-3.5 text-[#0088CC]" />
          <span>{t.publishToTelegramBtn}</span>
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={saving}
          className="disabled:opacity-50 rounded-[var(--radius-sm)] bg-[var(--accent)] px-4 py-2 text-[13px] font-semibold text-white shadow-sm hover:bg-[var(--accent-hover)] transition-all"
        >
          {t.saveChangesBtn}
        </button>
      </div>
    </div>
  );
}
