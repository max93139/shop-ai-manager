'use client';

import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]';

const tabbableIn = (dialog: HTMLElement) =>
  Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length > 0,
  );

export interface BaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export default function BaseModal({
  isOpen,
  onClose,
  title,
  description,
  children,
  maxWidthClass = 'max-w-md',
}: BaseModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Read during render: an autoFocus field takes the focus before any effect runs.
  if (isOpen && !dialogRef.current && typeof document !== 'undefined') {
    openerRef.current = document.activeElement;
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;
    const opener = openerRef.current;
    if (!dialog.contains(document.activeElement)) dialog.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
      if (e.key !== 'Tab') return;
      const active = document.activeElement;
      // Focus falls to the body when the focused control is disabled or removed.
      if (active !== document.body && !dialog.contains(active)) return;
      const tabbable = tabbableIn(dialog);
      const edge = e.shiftKey ? tabbable[0] : tabbable[tabbable.length - 1];
      if (active !== edge && active !== document.body && !(e.shiftKey && active === dialog)) return;
      e.preventDefault();
      (e.shiftKey ? tabbable[tabbable.length - 1] : tabbable[0])?.focus();
    };
    window.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
      // Deferred: Strict Mode runs this cleanup while the dialog stays on screen.
      queueMicrotask(() => {
        if (!dialog.isConnected && opener instanceof HTMLElement) opener.focus();
      });
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div
        aria-hidden
        onClick={onClose}
        className="fixed inset-0 bg-black/40"
      />

      {/* Modal Dialog Card */}
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative z-10 focus:outline-none w-full ${maxWidthClass} max-h-[90vh] flex flex-col rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 shadow-lg`}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between pb-4 shrink-0 border-b border-[var(--border)] mb-4">
          <div className="min-w-0 pr-2">
            {title && (
              <h3 className="text-[16px] font-semibold tracking-tight text-[var(--text)] truncate">
                {title}
              </h3>
            )}
            {description && (
              <p className="text-[12.5px] text-[var(--text-tertiary)] mt-0.5 truncate">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-[8px] p-1.5 text-[var(--text-tertiary)] hover:bg-[var(--surface-soft)] hover:text-[var(--text)] transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="overflow-y-auto no-scrollbar flex-1 min-h-0">{children}</div>
      </div>
    </div>
  );
}
