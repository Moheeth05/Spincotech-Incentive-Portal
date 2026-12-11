import type { ReactNode } from 'react';

// Title row used at the top of every dashboard portal page.
export default function PageHeader({
  title,
  description,
  actions,
  compact = false,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={`flex flex-wrap items-end justify-between ${compact ? 'gap-3 mb-4' : 'gap-4 mb-6'}`}>
      <div className="min-w-0">
        <h1 className={`${compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-[28px]'} font-semibold text-gray-900! m-0! tracking-tight! leading-tight`}>{title}</h1>
        {description && <p className={`text-sm text-gray-500 mb-0 ${compact ? 'mt-1' : 'mt-1.5'}`}>{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function InfoBanner({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3 mb-5 rounded-xl border border-orange-200 bg-orange-50 text-sm text-gray-800">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-orange-600 shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <path d="M12 16v-4M12 8h.01" />
      </svg>
      <div>{children}</div>
    </div>
  );
}

// Standard page padding + width for dashboard pages.
// `wide` uses the full content width with tighter padding, for data-heavy pages such as Invoices.
export function PageContainer({ children, narrow = false, wide = false }: { children: ReactNode; narrow?: boolean; wide?: boolean }) {
  if (wide) return <div className="w-full px-3 sm:px-4 lg:px-5 py-4 sm:py-5 text-left">{children}</div>;
  return <div className={`w-full ${narrow ? 'max-w-3xl' : 'max-w-7xl'} mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 text-left`}>{children}</div>;
}
