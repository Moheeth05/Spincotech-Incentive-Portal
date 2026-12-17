'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { FILTER_COLUMNS, REQUIRED_COLUMNS, AMOUNT_COLUMNS, DATE_COLUMNS, NUMBER_COLUMNS, monthLabel, type ColumnName, type FilterColumn } from '@/lib/excel-schema';
import type { CellValue, InvoicePageResponse, InvoiceScope, InvoiceRowView, MonthSummary } from '@/lib/invoice-types';
import { formatDMY, formatINR, formatINRShort, formatNumberIN, timeAgo } from '@/lib/format';
import PageHeader, { PageContainer } from '@/components/dashboard/PageHeader';
import { Icon, icons } from '@/components/dashboard/nav';
import { SkeletonBlock } from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';
import Modal from '@/components/ui/Modal';
import { buttonClasses } from '@/components/ui/Button';
import { useAuth } from '@/components/AuthProvider';
import { canManageInvoices } from '@/lib/roles';
import ExcelUpload from './ExcelUpload';

const AMOUNT = new Set<string>(AMOUNT_COLUMNS);
const DATE = new Set<string>(DATE_COLUMNS);
const NUMERIC = new Set<string>(NUMBER_COLUMNS);
const INVOICE_IDX = REQUIRED_COLUMNS.indexOf('Customer Invoice');
const COL_IDX = Object.fromEntries(REQUIRED_COLUMNS.map((c, i) => [c, i])) as Record<ColumnName, number>;

/** Always shown, in this order. Customer Invoice is pinned on the left. */
const DEFAULT_COLUMNS: readonly ColumnName[] = [
  'Customer Invoice', 'Invoice Date', 'PART NUMBER', 'Product Description', 'SAC CODE', 'Account',
  'Invoice Document Quantity (Sales Unit of Measure)', 'GROSS', 'Tax', 'NET VALUE',
];
/** Hidden unless picked in the Columns menu; shown after the defaults, in sheet order. */
const OPTIONAL_COLUMNS: readonly ColumnName[] = REQUIRED_COLUMNS.filter((c) => !DEFAULT_COLUMNS.includes(c));
const COLUMNS_KEY = 'invoices.extraColumns';
/** Sales users: their Zone and Sub-Region lead the table, pinned with Customer Invoice. */
const SALES_LEAD_COLUMNS: readonly ColumnName[] = ['Zone', 'SubRegion'];
const delay = (ms: number) => ({ '--delay': `${ms}ms` }) as CSSProperties;

type Filters = { q: string } & Record<FilterColumn, string>;
const EMPTY_FILTERS = { q: '', ...Object.fromEntries(FILTER_COLUMNS.map((c) => [c, ''])) } as Filters;

const ic = {
  rupee: <Icon size={20}><path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10" /></Icon>,
  receipt: <Icon size={20}><path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 1 .7V2l-1 .7-3-2-3 2-3-2-3 2-3-2Z" /><path d="M8 7h8M8 11h8M8 15h5" /></Icon>,
  percent: <Icon size={20}><path d="M19 5 5 19" /><circle cx="6.5" cy="6.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" /></Icon>,
  file: <Icon size={20}><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8l-5-5Z" /><path d="M14 3v5h5" /></Icon>,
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

// Pinned columns: everything up to and including Customer Invoice. Fixed widths so each sits at a known left offset.
const PIN_WIDTHS: Partial<Record<ColumnName, number>> = { Zone: 90, SubRegion: 140, 'Customer Invoice': 150 };
const pinsFor = (columns: readonly ColumnName[]) => {
  const out = new Map<ColumnName, { left: number; width: number }>();
  let left = 0;
  for (const c of columns.slice(0, columns.indexOf('Customer Invoice') + 1)) {
    const width = PIN_WIDTHS[c] ?? 120;
    out.set(c, { left, width });
    left += width;
  }
  return out;
};
// Right edge of the pinned columns: a border plus a soft shadow so scrolled content reads as "underneath".
const STICKY_EDGE = 'border-r border-r-gray-200 shadow-[6px_0_8px_-6px_rgba(16,24,40,0.12)]';

// Shorter headers for the long sheet column names (the full name shows on hover).
const HEADER_LABELS: Partial<Record<string, string>> = {
  'Customer PO Reference Add': 'Customer PO Ref',
  GROSS: 'Gross',
  'Invoice Document Quantity (Sales Unit of Measure)': 'Quantity',
  'State (Account)': 'State',
  SubRegion: 'Sub-Region',
  DueDate: 'Due Date',
};

const invoiceOf = (row: InvoiceRowView) => (row.cells[INVOICE_IDX] ? String(row.cells[INVOICE_IDX]) : '');

const TITLES: Record<InvoiceScope, string> = { matched: 'Dashboard', all: 'Monthly Sales Register' };

/**
 * scope 'matched' (the home dashboard): only Sales Register rows whose PART NUMBER is in the current
 * Part Number Master. scope 'all' (Monthly Sales Register page): every row of the month.
 */
export default function InvoicesDashboard({ scope = 'all' }: { scope?: InvoiceScope }) {
  const title = TITLES[scope];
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
  const [showWarnings, setShowWarnings] = useState(false);
  const [extraColumns, setExtraColumns] = useState<ColumnName[]>([]);

  // Remember the picked columns on this browser.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? '[]');
      if (Array.isArray(saved)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restore a saved preference after mount (no SSR mismatch)
        setExtraColumns(OPTIONAL_COLUMNS.filter((c) => saved.includes(c)));
      }
    } catch {
      /* ignore a corrupt preference */
    }
  }, []);
  const updateExtraColumns = (next: ColumnName[]) => {
    setExtraColumns(next);
    try {
      localStorage.setItem(COLUMNS_KEY, JSON.stringify(next));
    } catch {
      /* storage may be unavailable */
    }
  };
  // UI layout only: the rows themselves are already limited to the user's zone by the API.
  const isSales = user?.role === 'sales';
  const pickable = useMemo(() => OPTIONAL_COLUMNS.filter((c) => !isSales || !SALES_LEAD_COLUMNS.includes(c)), [isSales]);
  const columns = useMemo(
    () => [...(isSales ? SALES_LEAD_COLUMNS : []), ...DEFAULT_COLUMNS, ...pickable.filter((c) => extraColumns.includes(c))],
    [extraColumns, isSales, pickable]
  );
  const pins = useMemo(() => pinsFor(columns), [columns]);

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
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), scope });
    if (month) params.set('month', month);
    for (const [k, v] of Object.entries(filters)) if (v) params.set(k, v);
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
  }, [months, month, filters, page, pageSize, refreshKey, scope]);

  const refresh = () => {
    setRefreshKey((k) => k + 1);
  };

  const setFilter = (key: keyof Filters, value: string) => {
    setFilters((f) => {
      const next = { ...f, [key]: value };
      // Zone → Sub-Region → Branch narrow each other: a new parent clears the levels below it.
      if (key === 'Zone') Object.assign(next, { SubRegion: '', Branch: '' });
      if (key === 'SubRegion') next.Branch = '';
      return next;
    });
    setPage(1);
  };

  const activeFilterCount = useMemo(() => Object.entries(filters).filter(([, v]) => v).length, [filters]);
  const current = data?.month ?? null;
  const kpis = data?.kpis;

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
        <PageHeader title={title} description="Monthly Sales Register sheets." actions={error ? managerActions : undefined} />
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
                ? 'Upload the first monthly sheet to see totals and invoices here.'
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
        title={title}
        description={
          current ? (
            <>
              {current.label} ·{' '}
              {data?.restriction?.zones.length ? <>{data.restriction.zones.join(', ')} zone · </> : null}
              {scope === 'matched' && data ? (
                <>
                  <span className="tabular-nums">{(data.visibleRows - data.unmatchedRows).toLocaleString('en-IN')}</span> of{' '}
                  <span className="tabular-nums">{data.visibleRows.toLocaleString('en-IN')}</span> rows match the Part Number Master
                </>
              ) : (
                <>
                  <span className="tabular-nums">{(data ? data.visibleRows : current.rowCount).toLocaleString('en-IN')}</span> rows
                </>
              )}
              {!data?.restriction && (
                <>
                  {' '}· from <span className="text-gray-700 font-medium">{current.fileName}</span>, uploaded {timeAgo(current.uploadedAt)} by {current.uploadedBy}
                </>
              )}
            </>
          ) : (
            'Monthly Sales Register sheets.'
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

      {data?.restriction?.reason && (
        <div className="mb-4 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-gray-800">{data.restriction.reason}</div>
      )}

      {scope === 'matched' && data && !data.restriction?.reason && (
        data.partMaster ? (
          data.unmatchedRows > 0 && (
            <p className="mb-3 -mt-1 text-[13px] text-gray-500">
              Showing only parts listed in the Part Number Master (v{data.partMaster.version}, {data.partMaster.parts.toLocaleString('en-IN')} parts).{' '}
              <span className="tabular-nums">{data.unmatchedRows.toLocaleString('en-IN')}</span> row{data.unmatchedRows === 1 ? '' : 's'} with other part numbers are left out
              {isSales ? (
                '.'
              ) : (
                <>
                  {' '}—{' '}
                  <Link href="/dashboard/sales-register" className="text-orange-600 hover:underline">
                    see the full Monthly Sales Register
                  </Link>
                  .
                </>
              )}
            </p>
          )
        ) : (
          <div className="mb-4 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-gray-800 flex flex-wrap items-center justify-between gap-3">
            <span>No Part Number Master is in use yet, so no Sales Register rows can be matched. Upload the Part Number Master to fill this dashboard.</span>
            <span className="flex gap-2">
              {canManage && (
                <Link href="/dashboard/uploads" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                  Go to Uploads
                </Link>
              )}
              {!isSales && (
                <Link href="/dashboard/sales-register" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                  Monthly Sales Register
                </Link>
              )}
            </span>
          </div>
        )
      )}

      {/* KPIs follow the active filters */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        {!kpis ? (
          Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton h-[100px] rounded-xl" />)
        ) : (
          <>
            <Kpi index={0} label="Total NET VALUE" value={formatINRShort(kpis.netValue)} title={formatINR(kpis.netValue)} icon={ic.rupee} sub={formatINR(kpis.netValue)} />
            <Kpi index={1} label="Total GROSS" value={formatINRShort(kpis.gross)} title={formatINR(kpis.gross)} icon={ic.receipt} sub={formatINR(kpis.gross)} />
            <Kpi index={2} label="Total Tax" value={formatINRShort(kpis.tax)} title={formatINR(kpis.tax)} icon={ic.percent} sub={formatINR(kpis.tax)} />
            <Kpi index={3} label="Invoices" value={kpis.invoiceCount.toLocaleString('en-IN')} icon={ic.file} sub={`${kpis.rowCount.toLocaleString('en-IN')} rows`} />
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
          {/* Sales users only ever see their own zone, so a zone picker adds nothing for them. */}
          {FILTER_COLUMNS.filter((c) => !(isSales && c === 'Zone')).map((c) => (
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
          {data?.restriction && !data.restriction.reason && (
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-[13px] text-orange-800 dark:text-white">
              <Icon size={14}>
                <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" />
                <circle cx="12" cy="10" r="2.5" />
              </Icon>
              Showing sales for your zone: <strong className="font-semibold">{data.restriction.zones.join(', ')}</strong>
              {data.restriction.region && (
                <>
                  {' '}· Region: <strong className="font-semibold">{data.restriction.region}</strong>
                </>
              )}
            </div>
          )}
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
          <div className="ml-auto flex items-center gap-3">
          {current && current.warningCount > 0 && !data?.restriction && (
            <button
              type="button"
              onClick={() => setShowWarnings(true)}
              className="inline-flex items-center gap-1.5 text-sm text-warning bg-transparent border-0 p-0 cursor-pointer hover:underline"
            >
              
              {ic.warn}
              {current.warningCount.toLocaleString('en-IN')} row warning{current.warningCount === 1 ? '' : 's'}
            </button>
          )}
            <ColumnPicker options={pickable} selected={extraColumns.filter((c) => pickable.includes(c))} onChange={updateExtraColumns} />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="relative rounded-xl border border-gray-200 bg-white shadow-card overflow-hidden">
        {loading && data && <div className="absolute inset-x-0 top-0 h-0.5 bg-orange-500 animate-pulse z-30" aria-hidden="true" />}
        <div className="overflow-auto max-h-[calc(100vh-11rem)] min-h-[320px]">
          <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th
                    key={c}
                    scope="col"
                    title={c}
                    style={pins.has(c) ? { left: pins.get(c)!.left, width: pins.get(c)!.width, minWidth: pins.get(c)!.width } : undefined}
                    className={`sticky top-0 bg-gray-50 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 border-b border-gray-200 whitespace-nowrap ${
                      pins.has(c) ? `z-20 ${c === 'Customer Invoice' ? STICKY_EDGE : ''}` : 'z-10'
                    } ${AMOUNT.has(c) || NUMERIC.has(c) ? 'text-right' : ''}`}
                  >
                    {HEADER_LABELS[c] ?? c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="[&>tr:first-child>td]:border-t-0">
              {!data &&
                Array.from({ length: 8 }).map((_, r) => (
                  <tr key={r}>
                    <td colSpan={columns.length} className="px-3 py-2 border-b border-gray-100">
                      <SkeletonBlock className="h-5 w-full" />
                    </td>
                  </tr>
                ))}
              {data && data.rows.length === 0 && (
                <tr>
                  <td colSpan={columns.length} className="px-6 py-16 text-center text-sm text-gray-500">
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
                  columns={columns}
                  pins={pins}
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

    </PageContainer>
  );
}

function InvoiceRow({
  row,
  striped,
  repeatsInvoice,
  columns,
  pins,
}: {
  row: InvoiceRowView;
  striped: boolean;
  /** Same Customer Invoice as the row above: shown muted so each invoice reads as one group. */
  repeatsInvoice: boolean;
  columns: readonly ColumnName[];
  pins: Map<ColumnName, { left: number; width: number }>;
}) {
  // Every cell carries an opaque background so the pinned columns cover what scrolls under them.
  const cellBg = `${striped ? 'bg-gray-50' : 'bg-white'} group-hover:bg-orange-50`;
  // A slightly stronger line where a new invoice starts.
  const rowBorder = repeatsInvoice ? 'border-t border-t-gray-100' : 'border-t border-t-gray-200';

  return (
    <tr className="group">
      {columns.map((c, i) => {
        const value = row.cells[COL_IDX[c]];
        const numeric = AMOUNT.has(c) || NUMERIC.has(c);
        const long = c === 'Product Description' || c === 'Account' || c === 'Customer PO Reference Add';
        return (
          <td
            key={c}
            style={pins.has(c) ? { left: pins.get(c)!.left, width: pins.get(c)!.width, minWidth: pins.get(c)!.width } : undefined}
            className={`px-3 py-2 whitespace-nowrap transition-colors ${rowBorder} ${cellBg} ${pins.has(c) ? 'sticky z-[5]' : ''} ${
              c === 'Customer Invoice' ? `${STICKY_EDGE} ${repeatsInvoice ? 'text-gray-400' : 'font-semibold text-gray-900'}` : c === 'NET VALUE' ? 'font-semibold text-gray-900' : 'text-gray-700'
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
    </tr>
  );
}

/** "Columns" menu: tick the extra sheet columns to show after the default ones. */
function ColumnPicker({ options, selected, onChange }: { options: readonly ColumnName[]; selected: ColumnName[]; onChange: (next: ColumnName[]) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = (c: ColumnName) =>
    onChange(selected.includes(c) ? selected.filter((x) => x !== c) : options.filter((x) => x === c || selected.includes(x)));

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[13px] font-medium cursor-pointer transition-colors ${
          selected.length > 0 ? 'border-orange-300 bg-orange-50 text-orange-700' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
        }`}
      >
        <Icon size={15}>
          <path d="M3 5h18M3 12h18M3 19h18M9 5v14M15 5v14" />
        </Icon>
        {selected.length > 0 ? `Hidden columns · ${selected.length} shown` : 'Show hidden columns'}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-40 w-72 rounded-xl border border-gray-200 bg-white shadow-lg p-1.5">
          <div className="flex items-center justify-between px-2 py-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Hidden columns</span>
            <div className="flex gap-3 text-xs">
              <button type="button" onClick={() => onChange([...options])} className="bg-transparent border-0 p-0 cursor-pointer text-orange-600 hover:underline">
                Show all
              </button>
              <button type="button" onClick={() => onChange([])} disabled={selected.length === 0} className="bg-transparent border-0 p-0 cursor-pointer text-gray-500 hover:underline disabled:opacity-40 disabled:cursor-default">
                Reset
              </button>
            </div>
          </div>
          <ul className="m-0 p-0 list-none max-h-72 overflow-y-auto">
            {options.map((c) => (
              <li key={c}>
                <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-md text-[13px] text-gray-700 cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" checked={selected.includes(c)} onChange={() => toggle(c)} className="w-4 h-4 accent-orange-600 cursor-pointer" />
                  <span className="truncate" title={c}>
                    {HEADER_LABELS[c] ?? c}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
