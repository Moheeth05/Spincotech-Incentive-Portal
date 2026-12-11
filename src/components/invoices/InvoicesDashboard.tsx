'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { FILTER_COLUMNS, REQUIRED_COLUMNS, AMOUNT_COLUMNS, DATE_COLUMNS, NUMBER_COLUMNS, monthLabel, type FilterColumn } from '@/lib/excel-schema';
import type { CellValue, InvoicePageResponse, InvoiceRowView, MonthSummary } from '@/lib/invoice-types';
import { formatDMY, formatINR, formatINRShort, formatNumberIN, timeAgo, formatDate } from '@/lib/format';
import PageHeader, { PageContainer } from '@/components/dashboard/PageHeader';
import { Icon, icons } from '@/components/dashboard/nav';
import { SkeletonBlock } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import { buttonClasses } from '@/components/ui/Button';
import { useAuth } from '@/components/AuthProvider';
import { canManageInvoices } from '@/lib/roles';
import ExcelUpload from './ExcelUpload';
import DocumentUpload, { type DocumentUploadHandle } from './DocumentUpload';

const AMOUNT = new Set<string>(AMOUNT_COLUMNS);
const DATE = new Set<string>(DATE_COLUMNS);
const NUMERIC = new Set<string>(NUMBER_COLUMNS);
const INVOICE_IDX = REQUIRED_COLUMNS.indexOf('Customer Invoice');
const delay = (ms: number) => ({ '--delay': `${ms}ms` }) as CSSProperties;

type Filters = { q: string; document: '' | 'uploaded' | 'missing' } & Record<FilterColumn, string>;
const EMPTY_FILTERS = { q: '', document: '', ...Object.fromEntries(FILTER_COLUMNS.map((c) => [c, ''])) } as Filters;

const ic = {
  rupee: <Icon size={20}><path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10" /></Icon>,
  receipt: <Icon size={20}><path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 1 .7V2l-1 .7-3-2-3 2-3-2-3 2-3-2Z" /><path d="M8 7h8M8 11h8M8 15h5" /></Icon>,
  percent: <Icon size={20}><path d="M19 5 5 19" /><circle cx="6.5" cy="6.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" /></Icon>,
  file: <Icon size={20}><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Z" /><path d="M14 3v5h5" /></Icon>,
  docs: <Icon size={20}><path d="M15 2H7a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V6l-4-4Z" /><path d="M15 2v4h4M3 7v14a1 1 0 0 0 1 1h11" /></Icon>,
  eye: <Icon size={16}><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12Z" /><circle cx="12" cy="12" r="3" /></Icon>,
  download: <Icon size={16}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></Icon>,
  replace: <Icon size={16}><path d="M21 12a9 9 0 0 1-15.3 6.4L3 16M3 12a9 9 0 0 1 15.3-6.4L21 8M21 3v5h-5M3 21v-5h5" /></Icon>,
  trash: <Icon size={16}><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></Icon>,
  upload: <Icon size={18}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12" /></Icon>,
  warn: <Icon size={14}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></Icon>,
};

function Kpi({
  label,
  value,
  title,
  sub,
  icon,
  index,
  children,
}: {
  label: string;
  value: ReactNode;
  title?: string;
  sub?: ReactNode;
  icon: ReactNode;
  index: number;
  children?: ReactNode;
}) {
  return (
    <div style={delay(index * 50)} className="animate-rise flex flex-col gap-2 p-3.5 sm:p-4 rounded-xl bg-white border border-gray-200 shadow-card min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-gray-500 truncate">{label}</span>
        <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-orange-50 text-orange-600 ring-1 ring-inset ring-orange-200 shrink-0">{icon}</span>
      </div>
      <div className="min-w-0">
        <span className="block text-xl sm:text-[22px] font-semibold text-gray-900 tabular-nums tracking-tight truncate" title={title ?? (typeof value === 'string' ? value : undefined)}>
          {value}
        </span>
        {sub && <span className="block text-xs text-gray-500 mt-0.5 tabular-nums truncate">{sub}</span>}
        {children}
      </div>
    </div>
  );
}

function formatCell(column: string, value: CellValue): string {
  if (value == null || value === '') return '—';
  if (DATE.has(column)) return formatDMY(String(value));
  if (AMOUNT.has(column)) return typeof value === 'number' ? formatINR(value) : String(value);
  if (NUMERIC.has(column)) return typeof value === 'number' ? formatNumberIN(value) : String(value);
  return String(value);
}

// Short "all" labels so the filter dropdowns don't get cut off.
const FILTER_LABELS: Record<FilterColumn, string> = {
  'Calendar Month': 'All months',
  Zone: 'All zones',
  SubRegion: 'All sub-regions',
  Branch: 'All branches',
  'State (Account)': 'All states',
  'Product Category': 'All categories',
};

const selectCls =
  'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 cursor-pointer focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-colors';

// Pinned columns: Calendar Month (0) and Customer Invoice (1). Fixed widths so the second can sit at left: W0.
const W0 = 112;
const W1 = 150;
// Right edge of the pinned columns: a border plus a soft shadow so scrolled content reads as "underneath".
const STICKY_EDGE = 'border-r border-r-gray-200 shadow-[6px_0_8px_-6px_rgba(16,24,40,0.12)]';

// Shorter headers for the long sheet column names (the full name shows on hover).
const HEADER_LABELS: Partial<Record<string, string>> = {
  'Customer PO Reference Add': 'Customer PO Ref',
  'Invoice Document Quantity (Sales Unit of Measure)': 'Quantity',
  'State (Account)': 'State',
  DueDate: 'Due Date',
};

const invoiceOf = (row: InvoiceRowView) => (row.cells[INVOICE_IDX] ? String(row.cells[INVOICE_IDX]) : '');

export default function InvoicesDashboard() {
  const { user } = useAuth();
  // UI hint only — every upload/delete route checks the role again on the server.
  const canManage = canManageInvoices(user?.role);
  const [months, setMonths] = useState<MonthSummary[] | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [data, setData] = useState<InvoicePageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const freshDocs = useRef(false);
  const [showWarnings, setShowWarnings] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState('');
  const docUpload = useRef<DocumentUploadHandle>(null);

  const loadMonths = useCallback(async () => {
    const res = await fetch('/api/invoices/months');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.message || 'Could not load the list of months.');
    setMonths(body as MonthSummary[]);
    return body as MonthSummary[];
  }, []);

  useEffect(() => {
    // Initial data sync from the server, not a render loop.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadMonths().catch((e) => {
      setError((e as Error).message);
      setLoading(false);
      setMonths([]);
    });
  }, [loadMonths]);

  // Debounce typing in the search box.
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => (f.q === search ? f : { ...f, q: search }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!months) return;
    if (months.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- nothing to fetch; end the loading state
      setLoading(false);
      return;
    }
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (month) params.set('month', month);
    for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
    if (freshDocs.current) {
      params.set('fresh', '1');
      freshDocs.current = false;
    }
    const ctrl = new AbortController();
    setLoading(true);
    fetch(`/api/invoices?${params}`, { signal: ctrl.signal })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.message || `Could not load invoices (HTTP ${res.status}).`);
        setData(body as InvoicePageResponse);
        setError('');
        if (!month && body.month) setMonth(body.month.month);
      })
      .catch((e) => {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [months, month, filters, page, pageSize, refreshKey]);

  const refresh = (opts: { docs?: boolean } = {}) => {
    if (opts.docs) freshDocs.current = true;
    setRefreshKey((k) => k + 1);
  };

  const setFilter = (key: keyof Filters, value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  };

  const activeFilterCount = useMemo(() => Object.entries(filters).filter(([, v]) => v).length, [filters]);
  const current = data?.month ?? null;
  const kpis = data?.kpis;

  async function doDelete(invoice: string) {
    setDeleting(true);
    setActionError('');
    try {
      const res = await fetch(`/api/documents/file?invoice=${encodeURIComponent(invoice)}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Delete failed.');
      setConfirmDelete(null);
      refresh({ docs: true });
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  const monthPicker = months && months.length > 0 && (
    <label className="flex items-center gap-2">
      <span className="sr-only">Month</span>
      <select
        value={month ?? ''}
        onChange={(e) => {
          setMonth(e.target.value);
          setFilters(EMPTY_FILTERS);
          setSearch('');
          setPage(1);
        }}
        className={`${selectCls} min-w-44 font-medium`}
      >
        {months.map((m) => (
          <option key={m.month} value={m.month}>
            {m.label}
          </option>
        ))}
      </select>
    </label>
  );

  const managerActions = canManage && (
    <>
      {current && (
        <button type="button" onClick={() => docUpload.current?.open()} className={buttonClasses({ variant: 'secondary' })}>
          {ic.upload}
          Upload documents
        </button>
      )}
      <ExcelUpload
        existingMonths={(months ?? []).map((m) => m.month)}
        onUploaded={(m) => {
          loadMonths().then(() => {
            setMonth(m);
            setFilters(EMPTY_FILTERS);
            setSearch('');
            setPage(1);
            refresh();
          });
        }}
      />
    </>
  );

  // ---- Empty / error states --------------------------------------------------------------------
  if (months && months.length === 0) {
    return (
      <PageContainer>
        <PageHeader title="Invoices" description="Monthly invoice sheets and their documents." actions={error ? managerActions : undefined} />
        {error ? (
          <EmptyState title="Could not load invoices" description={error} />
        ) : (
          <EmptyState
            icon={
              <Icon size={40}>
                <path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 1 .7V2l-1 .7-3-2-3 2-3-2-3 2-3-2Z" />
                <path d="M8 7h8M8 11h8M8 15h5" />
              </Icon>
            }
            title="No invoice sheets yet"
            description={
              canManage
                ? 'Upload the first monthly sheet to see totals, invoices and documents here.'
                : 'Once Accounts uploads a monthly sheet, it will appear here.'
            }
            action={managerActions && <div className="flex flex-wrap justify-center gap-2">{managerActions}</div>}
          />
        )}
      </PageContainer>
    );
  }

  return (
    <PageContainer wide>
      <PageHeader
        compact
        title="Invoices"
        description={
          current ? (
            <>
              {current.label} · <span className="tabular-nums">{current.rowCount.toLocaleString('en-IN')}</span> rows from{' '}
              <span className="text-gray-700 font-medium">{current.fileName}</span>, uploaded {timeAgo(current.uploadedAt)} by {current.uploadedBy}
            </>
          ) : (
            'Monthly invoice sheets and their documents.'
          )
        }
        actions={
          <>
            {monthPicker}
            {managerActions}
          </>
        }
      />

      {error && (
        <div className="mb-4 rounded-xl border border-danger/30 bg-danger-subtle px-4 py-3 text-sm text-gray-800 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => refresh()} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            Retry
          </button>
        </div>
      )}

      {/* KPIs follow the active filters */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 mb-4">
        {!kpis ? (
          Array.from({ length: 5 }).map((_, i) => <div key={i} className="skeleton h-[100px] rounded-xl" />)
        ) : (
          <>
            <Kpi index={0} label="Total NET VALUE" value={formatINRShort(kpis.netValue)} title={formatINR(kpis.netValue)} icon={ic.rupee} sub={formatINR(kpis.netValue)} />
            <Kpi index={1} label="Total GROSS" value={formatINRShort(kpis.gross)} title={formatINR(kpis.gross)} icon={ic.receipt} sub={formatINR(kpis.gross)} />
            <Kpi index={2} label="Total Tax" value={formatINRShort(kpis.tax)} title={formatINR(kpis.tax)} icon={ic.percent} sub={formatINR(kpis.tax)} />
            <Kpi index={3} label="Invoices" value={kpis.invoiceCount.toLocaleString('en-IN')} icon={ic.file} sub={`${kpis.rowCount.toLocaleString('en-IN')} rows`} />
            <Kpi
              index={4}
              label="Documents"
              value={
                <>
                  {kpis.documentsUploaded.toLocaleString('en-IN')}
                  <span className="text-base text-gray-400 font-normal"> / {kpis.invoiceCount.toLocaleString('en-IN')}</span>
                </>
              }
              icon={ic.docs}
            >
              <div className="mt-2 h-1.5 rounded-full bg-gray-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-success transition-[width] duration-700"
                  style={{ width: `${kpis.invoiceCount ? (kpis.documentsUploaded / kpis.invoiceCount) * 100 : 0}%` }}
                />
              </div>
              <span className="block text-xs text-gray-500 mt-1.5 tabular-nums">
                <button type="button" onClick={() => setFilter('document', 'missing')} className="bg-transparent border-0 p-0 cursor-pointer text-danger hover:underline">
                  {kpis.documentsMissing.toLocaleString('en-IN')} missing
                </button>
              </span>
            </Kpi>
          </>
        )}
      </div>

      {/* Filters */}
      <div className="rounded-xl border border-gray-200 bg-white shadow-card p-3 mb-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8 gap-2">
          <label className="relative sm:col-span-2 lg:col-span-2">
            <span className="sr-only">Search</span>
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">{icons.search}</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice, account, part…"
              className={`${selectCls} pl-10 cursor-text placeholder-gray-400`}
            />
          </label>
          {FILTER_COLUMNS.map((c) => (
            <label key={c}>
              <span className="sr-only">{c}</span>
              <select value={filters[c]} onChange={(e) => setFilter(c, e.target.value)} className={`${selectCls} ${filters[c] ? 'border-orange-300! bg-orange-50!' : ''}`}>
                <option value="">{FILTER_LABELS[c]}</option>
                {(data?.filterOptions[c] ?? []).map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-2.5">
          <div className="inline-flex rounded-lg border border-gray-200 p-0.5 bg-gray-50" role="group" aria-label="Document status">
            {(
              [
                ['', 'All'],
                ['uploaded', 'Document uploaded'],
                ['missing', 'Document missing'],
              ] as const
            ).map(([v, label]) => (
              <button
                key={v}
                type="button"
                onClick={() => setFilter('document', v)}
                aria-pressed={filters.document === v}
                className={`px-3 h-7 rounded-md border-0 text-[13px] cursor-pointer transition-colors ${
                  filters.document === v ? 'bg-white text-gray-900 shadow-card font-medium' : 'bg-transparent text-gray-500 hover:text-gray-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setFilters(EMPTY_FILTERS);
                setSearch('');
                setPage(1);
              }}
              className="text-sm text-orange-600 bg-transparent border-0 p-0 cursor-pointer hover:underline"
            >
              Clear {activeFilterCount} filter{activeFilterCount === 1 ? '' : 's'}
            </button>
          )}
          {current && current.warningCount > 0 && (
            <button
              type="button"
              onClick={() => setShowWarnings(true)}
              className="ml-auto inline-flex items-center gap-1.5 text-sm text-warning bg-transparent border-0 p-0 cursor-pointer hover:underline"
            >
              {ic.warn}
              {current.warningCount.toLocaleString('en-IN')} row warning{current.warningCount === 1 ? '' : 's'}
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="relative rounded-xl border border-gray-200 bg-white shadow-card overflow-hidden">
        {loading && data && <div className="absolute inset-x-0 top-0 h-0.5 bg-orange-500 animate-pulse z-30" aria-hidden="true" />}
        <div className="overflow-auto max-h-[calc(100vh-11rem)] min-h-[320px]">
          <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                {REQUIRED_COLUMNS.map((c, i) => (
                  <th
                    key={c}
                    scope="col"
                    title={c}
                    style={i === 0 ? { left: 0, width: W0, minWidth: W0 } : i === 1 ? { left: W0, width: W1, minWidth: W1 } : undefined}
                    className={`sticky top-0 bg-gray-50 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 border-b border-gray-200 whitespace-nowrap ${
                      i < 2 ? 'z-20' : 'z-10'
                    } ${i === 1 ? STICKY_EDGE : ''} ${AMOUNT.has(c) || NUMERIC.has(c) ? 'text-right' : ''}`}
                  >
                    {HEADER_LABELS[c] ?? c}
                  </th>
                ))}
                <th
                  scope="col"
                  className="sticky top-0 right-0 z-20 bg-gray-50 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 border-b border-l border-gray-200 whitespace-nowrap shadow-[-6px_0_8px_-6px_rgba(16,24,40,0.12)]"
                >
                  Document
                </th>
              </tr>
            </thead>
            <tbody className="[&>tr:first-child>td]:border-t-0">
              {!data &&
                Array.from({ length: 8 }).map((_, r) => (
                  <tr key={r}>
                    <td colSpan={REQUIRED_COLUMNS.length + 1} className="px-3 py-2 border-b border-gray-100">
                      <SkeletonBlock className="h-5 w-full" />
                    </td>
                  </tr>
                ))}
              {data && data.rows.length === 0 && (
                <tr>
                  <td colSpan={REQUIRED_COLUMNS.length + 1} className="px-6 py-16 text-center text-sm text-gray-500">
                    No rows match these filters.
                  </td>
                </tr>
              )}
              {data?.rows.map((row, idx) => (
                <InvoiceRow
                  key={row.rowNumber}
                  row={row}
                  striped={idx % 2 === 1}
                  repeatsInvoice={idx > 0 && invoiceOf(data.rows[idx - 1]) === invoiceOf(row) && invoiceOf(row) !== ''}
                  canManage={canManage}
                  onReplace={(inv) => docUpload.current?.open(inv)}
                  onUpload={(inv) => docUpload.current?.open(inv)}
                  onDelete={(inv) => {
                    setActionError('');
                    setConfirmDelete(inv);
                  }}
                />
              ))}
            </tbody>
          </table>
        </div>

        {data && data.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 border-t border-gray-200 text-[13px] text-gray-500">
            <span className="tabular-nums">
              Showing <strong className="text-gray-900 font-medium">{((data.page - 1) * data.pageSize + 1).toLocaleString('en-IN')}</strong>–
              <strong className="text-gray-900 font-medium">{Math.min(data.page * data.pageSize, data.total).toLocaleString('en-IN')}</strong> of{' '}
              <strong className="text-gray-900 font-medium">{data.total.toLocaleString('en-IN')}</strong> rows
            </span>
            <div className="flex items-center gap-2">
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 rounded-lg border border-gray-200 bg-white px-2 text-sm text-gray-700 cursor-pointer"
                aria-label="Rows per page"
              >
                {[25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n} / page
                  </option>
                ))}
              </select>
              <button type="button" onClick={() => setPage(data.page - 1)} disabled={data.page <= 1} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                Previous
              </button>
              <span className="tabular-nums">
                {data.page} / {Math.max(1, Math.ceil(data.total / data.pageSize))}
              </span>
              <button
                type="button"
                onClick={() => setPage(data.page + 1)}
                disabled={data.page >= Math.ceil(data.total / data.pageSize)}
                className={buttonClasses({ variant: 'secondary', size: 'sm' })}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {current && canManage && <DocumentUpload ref={docUpload} month={current.month} onUploaded={() => refresh({ docs: true })} />}

      <Modal
        open={showWarnings}
        onClose={() => setShowWarnings(false)}
        size="lg"
        icon={ic.warn}
        title={`Row warnings · ${current ? monthLabel(current.month) : ''}`}
        description="These rows were saved but have problems worth fixing in the sheet."
      >
        <ul className="m-0 p-0 list-none rounded-xl border border-gray-200 divide-y divide-gray-100 text-sm max-h-[55vh] overflow-y-auto">
          {(data?.warnings ?? []).map((w, i) => (
            <li key={i} className="px-3 py-2 flex gap-3">
              <span className="text-gray-400 tabular-nums shrink-0 w-16">Row {w.row}</span>
              <span className="text-gray-700">
                {w.column && <strong className="font-medium">{w.column}: </strong>}
                {w.message}
              </span>
            </li>
          ))}
        </ul>
        {current && data && current.warningCount > data.warnings.length && (
          <p className="text-xs text-gray-500 mt-2 mb-0">Showing the first {data.warnings.length} of {current.warningCount}.</p>
        )}
      </Modal>

      <Modal
        open={confirmDelete !== null}
        onClose={() => !deleting && setConfirmDelete(null)}
        tone="danger"
        icon={ic.trash}
        title="Delete document?"
        description={
          <>
            The PDF for invoice <strong className="text-gray-700">{confirmDelete}</strong> will be permanently removed from storage. This can’t be undone.
            {actionError && <span className="block mt-2 text-danger">{actionError}</span>}
          </>
        }
        footer={
          <>
            <button type="button" onClick={() => setConfirmDelete(null)} disabled={deleting} className={buttonClasses({ variant: 'secondary' })}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => confirmDelete && doDelete(confirmDelete)}
              disabled={deleting}
              className={buttonClasses({ className: 'bg-danger! text-white! hover:bg-danger-hover!' })}
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </>
        }
      />
    </PageContainer>
  );
}

function InvoiceRow({
  row,
  striped,
  repeatsInvoice,
  canManage,
  onReplace,
  onUpload,
  onDelete,
}: {
  row: InvoiceRowView;
  striped: boolean;
  /** Same Customer Invoice as the row above: shown muted so each invoice reads as one group. */
  repeatsInvoice: boolean;
  canManage: boolean;
  onReplace: (invoice: string) => void;
  onUpload: (invoice: string) => void;
  onDelete: (invoice: string) => void;
}) {
  const invoice = invoiceOf(row);
  const fileUrl = (mode: 'view' | 'download') => `/api/documents/file?invoice=${encodeURIComponent(invoice)}&mode=${mode}`;
  const actionCls =
    'inline-flex items-center justify-center w-7 h-7 rounded-md border-0 bg-transparent text-gray-500 cursor-pointer no-underline hover:bg-gray-100 hover:text-gray-900 transition-colors';
  // Every cell carries an opaque background so the pinned columns cover what scrolls under them.
  const cellBg = `${striped ? 'bg-gray-50' : 'bg-white'} group-hover:bg-orange-50`;
  // A slightly stronger line where a new invoice starts.
  const rowBorder = repeatsInvoice ? 'border-t border-t-gray-100' : 'border-t border-t-gray-200';

  return (
    <tr className="group">
      {REQUIRED_COLUMNS.map((c, i) => {
        const value = row.cells[i];
        const numeric = AMOUNT.has(c) || NUMERIC.has(c);
        const long = c === 'Product Description' || c === 'Account' || c === 'Customer PO Reference Add';
        return (
          <td
            key={c}
            style={i === 0 ? { left: 0, width: W0, minWidth: W0 } : i === 1 ? { left: W0, width: W1, minWidth: W1 } : undefined}
            className={`px-3 py-2 whitespace-nowrap transition-colors ${rowBorder} ${cellBg} ${i < 2 ? 'sticky z-[5]' : ''} ${
              i === 1 ? `${STICKY_EDGE} ${repeatsInvoice ? 'text-gray-400' : 'font-semibold text-gray-900'}` : c === 'NET VALUE' ? 'font-semibold text-gray-900' : 'text-gray-700'
            } ${numeric || DATE.has(c) ? 'tabular-nums' : ''} ${numeric ? 'text-right' : ''} ${long ? 'max-w-[240px] truncate' : ''}`}
            title={long ? String(value ?? '') : undefined}
          >
            {i === 0 && row.hasWarning && (
              <span className="inline-flex text-warning mr-1.5 align-[-2px]" title={`Row ${row.rowNumber} has a warning`}>
                {ic.warn}
              </span>
            )}
            {formatCell(c, value)}
          </td>
        );
      })}
      <td
        className={`sticky right-0 z-[5] px-3 py-1 border-l border-l-gray-200 whitespace-nowrap transition-colors shadow-[-6px_0_8px_-6px_rgba(16,24,40,0.12)] ${rowBorder} ${cellBg}`}
      >
        {!invoice ? (
          <span className="text-xs text-gray-400">No invoice no.</span>
        ) : row.document ? (
          <div className="flex items-center gap-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-success mr-1" title={row.document.lastModified ? `Uploaded ${formatDate(row.document.lastModified)}` : undefined}>
              <span className="w-1.5 h-1.5 rounded-full bg-success" aria-hidden="true" />
              Uploaded
            </span>
            <a href={fileUrl('view')} target="_blank" rel="noopener noreferrer" className={actionCls} title="View" aria-label={`View document for ${invoice}`}>
              {ic.eye}
            </a>
            <a href={fileUrl('download')} className={actionCls} title="Download" aria-label={`Download document for ${invoice}`}>
              {ic.download}
            </a>
            {canManage && (
              <>
                <button type="button" onClick={() => onReplace(invoice)} className={actionCls} title="Replace" aria-label={`Replace document for ${invoice}`}>
                  {ic.replace}
                </button>
                <button
                  type="button"
                  onClick={() => onDelete(invoice)}
                  className={`${actionCls} hover:text-danger! hover:bg-danger-subtle!`}
                  title="Delete"
                  aria-label={`Delete document for ${invoice}`}
                >
                  {ic.trash}
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-danger">
              <span className="w-1.5 h-1.5 rounded-full bg-danger" aria-hidden="true" />
              Missing
            </span>
            {canManage && (
              <button type="button" onClick={() => onUpload(invoice)} className="text-xs text-orange-600 bg-transparent border-0 p-0 cursor-pointer hover:underline">
                Upload
              </button>
            )}
          </div>
        )}
      </td>
    </tr>
  );
}
