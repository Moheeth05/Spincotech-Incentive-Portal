'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// Accessible modal dialog: Esc closes, focus moves into the dialog, page behind is dimmed.
// Rendered into <body> through a portal: an animated ancestor (the dashboard page wrapper uses a
// transform animation) would otherwise trap position:fixed inside the page instead of the viewport.
export default function Modal({
  open,
  onClose,
  title,
  description,
  icon,
  tone = 'default',
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  icon?: ReactNode;
  tone?: 'default' | 'danger' | 'success';
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'md' | 'lg' | 'xl';
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  const width = size === 'xl' ? 'max-w-4xl' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg';
  const iconTone =
    tone === 'danger' ? 'bg-danger-subtle text-danger' : tone === 'success' ? 'bg-success-subtle text-success' : 'bg-orange-50 text-orange-600';

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-gray-950/50 backdrop-blur-sm animate-fade-in" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`relative w-full ${width} max-h-[90vh] flex flex-col bg-white border border-gray-200 rounded-2xl shadow-lifted animate-pop-in text-left outline-none`}
      >
        <div className="flex items-start gap-4 px-6 pt-6 pb-4">
          {icon && <span className={`inline-flex items-center justify-center w-11 h-11 rounded-xl shrink-0 ${iconTone}`}>{icon}</span>}
          <div className="flex-1 min-w-0">
            <h2 className="text-lg! font-semibold text-gray-900! m-0! tracking-normal!">{title}</h2>
            {description && <div className="text-sm text-gray-500 mt-1">{description}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex items-center justify-center w-8 h-8 -mr-2 -mt-1 rounded-lg bg-transparent border-0 text-gray-400 cursor-pointer hover:bg-gray-100 hover:text-gray-700"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        {children && <div className="px-6 pb-4 overflow-y-auto">{children}</div>}
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 px-6 py-4 border-t border-gray-100 bg-gray-50/60 rounded-b-2xl">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

export function ProgressBar({ value, tone = 'accent' }: { value: number; tone?: 'accent' | 'success' | 'danger' }) {
  const color = tone === 'success' ? 'bg-success' : tone === 'danger' ? 'bg-danger' : 'bg-orange-500';
  return (
    <div className="h-1.5 w-full rounded-full bg-gray-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
      <div className={`h-full rounded-full ${color} transition-[width] duration-200`} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}
