'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import PageHeader, { PageContainer } from '@/components/dashboard/PageHeader';
import { Icon, icons } from '@/components/dashboard/nav';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonBlock } from '@/components/ui/Skeleton';
import { buttonClasses } from '@/components/ui/Button';
import { BarChart } from '@/components/employees/EmployeeMaster';
import { formatDMY, formatDate, formatINR, timeAgo } from '@/lib/format';
import type { PartView, PartsResponse } from '@/lib/part-types';

type View = 'list' | 'charts';
type Eligibility = '' | 'eligible' | 'ineligible';
type AmountFilter = '' | 'withAmount' | 'zero';
type SortKey = 'partNumber' | 'description' | 'secondSalaryAmount' | 'listPrice' | 'eligible';

const selectCls =
  'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 cursor-pointer focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-colors';

const VIEWS: [View, string, ReactNode][] = [
  ['list', 'Part list', <Icon key="l" size={16}><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></Icon>],
  ['charts', 'Charts', <Icon key="c" size={16}><path d="M3 3v18h18M7 16V9M12 16V5M17 16v-4" /></Icon>],
];

// Amount bands for the distribution chart, in order (not ranked by count).
const BANDS: [string, (n: number) => boolean][] = [
  ['₹0 (no incentive)', (n) => n === 0],
  ['₹1 – ₹500', (n) => n > 0 && n <= 500],
  ['₹501 – ₹1,000', (n) => n > 500 && n <= 1000],
  ['₹1,001 – ₹2,500', (n) => n > 1000 && n <= 2500],
  ['₹2,501 – ₹5,000', (n) => n > 2500 && n <= 5000],
  ['₹5,001 – ₹10,000', (n) => n > 5000 && n <= 10000],
  ['Above ₹10,000', (n) => n > 10000],
];

/**
 * Extra sheet columns that work as categories (e.g. "Product Category"): filled on most rows with a
 * small set of values. They become filters and charts; every extra column can be shown in the table.
 */
function findGroupColumns(parts: PartView[]): string[] {
  if (parts.length === 0) return [];
  const values = new Map<string, Set<string>>();
  const filled = new Map<string, number>();
  for (const p of parts) {
    for (const [k, v] of Object.entries(p.extra)) {
      if (!v) continue;
      filled.set(k, (filled.get(k) ?? 0) + 1);
      const set = values.get(k) ?? new Set<string>();
      if (set.size <= 40) set.add(v);
      values.set(k, set);
    }
  }
  return [...values.entries()]
    .filter(([k, set]) => set.size >= 2 && set.size <= 40 && (filled.get(k) ?? 0) >= parts.length * 0.5)
    .map(([k]) => k)
    .slice(0, 3);
}

export default function PartMaster() {
  const [data, setData] = useState<PartsResponse | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [eligibility, setEligibility] = useState<Eligibility>('');
  const [amount, setAmount] = useState<AmountFilter>('');
  const [groupFilters, setGroupFilters] = useState<Record<string, string>>({});
  const [view, setView] = useState<View>('list');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/parts', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Could not load the Part Number Master.');
      setData(body as PartsResponse);
      setError('');
    } catch (e) {
      setError((e as Error).message);
      setData((d) => d ?? { source: null, parts: [] });
    }
  }, []);

  useEffect(() => {
    // Initial data sync from the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const all = useMemo(() => data?.parts ?? [], [data]);
  const groupColumns = useMemo(() => findGroupColumns(all), [all]);
  const extraColumns = useMemo(() => {
    const keys = new Set<string>();
    for (const p of all) for (const k of Object.keys(p.extra)) keys.add(k);
    return [...keys];
  }, [all]);
  const hasListPrice = useMemo(() => all.some((p) => p.listPrice != null), [all]);

  const q = query.trim().toLowerCase();
  const matchesGroups = useCallback(
    (p: PartView, skip?: string) => groupColumns.every((k) => k === skip || !groupFilters[k] || p.extra[k] === groupFilters[k]),
    [groupColumns, groupFilters]
  );
  const filtered = useMemo(
    () =>
      all.filter(
        (p) =>
          (!eligibility || p.eligible === (eligibility === 'eligible')) &&
          (!amount || (amount === 'zero' ? p.secondSalaryAmount === 0 : p.secondSalaryAmount > 0)) &&
          matchesGroups(p) &&
          (!q || `${p.partNumber} ${p.description ?? ''}`.toLowerCase().includes(q))
      ),
    [all, eligibility, amount, matchesGroups, q]
  );

  const groupOptions = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const k of groupColumns) {
      const set = new Set<string>();
      for (const p of all) if (p.extra[k] && matchesGroups(p, k)) set.add(p.extra[k]);
      out[k] = [...set].sort((a, b) => a.localeCompare(b, 'en-IN', { numeric: true }));
    }
    return out;
  }, [all, groupColumns, matchesGroups]);

  const activeChips: [string, string, () => void][] = [
    ...(eligibility ? [['Eligibility', eligibility === 'eligible' ? 'Eligible' : 'Not eligible', () => setEligibility('')] as [string, string, () => void]] : []),
    ...(amount ? [['2nd Salary', amount === 'zero' ? '₹0' : 'Has amount', () => setAmount('')] as [string, string, () => void]] : []),
    ...groupColumns
      .filter((k) => groupFilters[k])
      .map((k) => [k, groupFilters[k], () => setGroupFilters((f) => ({ ...f, [k]: '' }))] as [string, string, () => void]),
  ];
  const clearAll = () => {
    setEligibility('');
    setAmount('');
    setGroupFilters({});
    setQuery('');
  };

  const kpis = useMemo(() => {
    const eligible = filtered.filter((p) => p.eligible);
    const paying = filtered.filter((p) => p.secondSalaryAmount > 0);
    return {
      parts: filtered.length,
      eligible: eligible.length,
      ineligible: filtered.length - eligible.length,
      zero: filtered.length - paying.length,
      withListPrice: filtered.filter((p) => p.listPrice != null).length,
      average: paying.length ? paying.reduce((s, p) => s + p.secondSalaryAmount, 0) / paying.length : 0,
    };
  }, [filtered]);

  if (data && !data.source) {
    return (
      <PageContainer wide>
        <PageHeader compact title="Part Number Master" description="Parts, their 2nd Salary amounts and scheme eligibility." />
        {error ? (
          <EmptyState title="Could not load the Part Number Master" description={error} />
        ) : (
          <EmptyState
            icon={icons.parts}
            title="No Part Number Master uploaded yet"
            description="Upload the Part Number Master Excel file on the Uploads page. Parts, amounts and charts will appear here."
            action={
              <Link href="/dashboard/uploads" className={buttonClasses({ className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}>
                Go to Uploads
              </Link>
            }
          />
        )}
      </PageContainer>
    );
  }

  return (
    <PageContainer wide>
      <PageHeader
        compact
        title="Part Number Master"
        description={
          data?.source ? (
            <>
              v{data.source.version}
              {data.source.effectiveFrom && <> · effective from {formatDMY(data.source.effectiveFrom)}</>} ·{' '}
              <span className="tabular-nums">{data.source.parts.toLocaleString('en-IN')}</span> parts from{' '}
              <span className="text-gray-700 font-medium">{data.source.fileName}</span>, uploaded {timeAgo(data.source.uploadedAt)} by {data.source.uploadedBy}
            </>
          ) : (
            'Parts, their 2nd Salary amounts and scheme eligibility.'
          )
        }
        actions={
          <Link href="/dashboard/uploads" className={buttonClasses({ variant: 'secondary' })}>
            Upload new master
          </Link>
        }
      />

      {error && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger-subtle px-4 py-2.5 text-sm text-gray-800">
          <span>{error}</span>
          <button type="button" onClick={load} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            Retry
          </button>
        </div>
      )}

      {/* Filters: one row above everything they affect */}
      <div className="rounded-xl border border-gray-200 bg-white shadow-card p-3 mb-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-2">
          <label className="relative sm:col-span-2 xl:col-span-2">
            <span className="sr-only">Search parts</span>
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">{icons.search}</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search part number or description…"
              className={`${selectCls} pl-10 cursor-text placeholder-gray-400`}
            />
          </label>
          <label>
            <span className="sr-only">Eligibility</span>
            <select value={eligibility} onChange={(e) => setEligibility(e.target.value as Eligibility)} className={`${selectCls} ${eligibility ? 'border-orange-300! bg-orange-50!' : ''}`}>
              <option value="">All eligibility</option>
              <option value="eligible">Eligible</option>
              <option value="ineligible">Not eligible</option>
            </select>
          </label>
          <label>
            <span className="sr-only">2nd Salary Amount</span>
            <select value={amount} onChange={(e) => setAmount(e.target.value as AmountFilter)} className={`${selectCls} ${amount ? 'border-orange-300! bg-orange-50!' : ''}`}>
              <option value="">All amounts</option>
              <option value="withAmount">Has 2nd Salary amount</option>
              <option value="zero">₹0 (no incentive)</option>
            </select>
          </label>
          {groupColumns.map((k) => (
            <label key={k}>
              <span className="sr-only">{k}</span>
              <select
                value={groupFilters[k] ?? ''}
                onChange={(e) => setGroupFilters((f) => ({ ...f, [k]: e.target.value }))}
                className={`${selectCls} ${groupFilters[k] ? 'border-orange-300! bg-orange-50!' : ''}`}
                title={k}
              >
                <option value="">All · {k}</option>
                {groupOptions[k].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        {(activeChips.length > 0 || q) && (
          <div className="flex flex-wrap items-center gap-2 mt-2.5">
            {activeChips.map(([label, value, clear]) => (
              <button
                key={label}
                type="button"
                onClick={clear}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-orange-200 bg-orange-50 text-[13px] text-orange-700 cursor-pointer hover:bg-orange-100"
              >
                {label}: {value} <span aria-hidden="true">×</span>
                <span className="sr-only">Remove filter</span>
              </button>
            ))}
            <button type="button" onClick={clearAll} className="text-[13px] text-orange-600 bg-transparent border-0 p-0 cursor-pointer hover:underline">
              Clear all
            </button>
          </div>
        )}
      </div>

      {/* Headline numbers for the filtered set */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3 mb-4">
        {!data
          ? Array.from({ length: 6 }).map((_, i) => <div key={i} className="skeleton h-[74px] rounded-xl" />)
          : (
              [
                ['Parts', kpis.parts.toLocaleString('en-IN'), undefined],
                ['Eligible', kpis.eligible.toLocaleString('en-IN'), () => setEligibility('eligible')],
                ['Not eligible', kpis.ineligible.toLocaleString('en-IN'), () => setEligibility('ineligible')],
                ['₹0 amount', kpis.zero.toLocaleString('en-IN'), () => setAmount('zero')],
                ['With list price', kpis.withListPrice.toLocaleString('en-IN'), undefined],
                ['Avg 2nd Salary (paying parts)', formatINR(Math.round(kpis.average)), undefined],
              ] as [string, string, (() => void) | undefined][]
            ).map(([label, value, onClick], i) => {
              const inner = (
                <>
                  <p className="m-0 text-[13px] text-gray-500 truncate">{label}</p>
                  <p className="m-0 mt-1 text-xl font-semibold text-gray-900 tabular-nums truncate">{value}</p>
                </>
              );
              const cls = 'animate-rise rounded-xl border border-gray-200 bg-white shadow-card px-3.5 py-3 min-w-0 text-left';
              const style = { '--delay': `${i * 40}ms` } as CSSProperties;
              return onClick ? (
                <button key={label} type="button" onClick={onClick} style={style} className={`${cls} cursor-pointer hover:border-orange-300 transition-colors`} title={`Show ${label.toLowerCase()} parts`}>
                  {inner}
                </button>
              ) : (
                <div key={label} style={style} className={cls}>
                  {inner}
                </div>
              );
            })}
      </div>

      <div className="inline-flex flex-wrap rounded-lg border border-gray-200 p-0.5 bg-gray-50 mb-3" role="tablist" aria-label="View">
        {VIEWS.map(([v, label, icon]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-md border-0 text-[13px] cursor-pointer transition-colors ${
              view === v ? 'bg-white text-gray-900 shadow-card font-medium' : 'bg-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <span className={view === v ? 'text-orange-600' : 'text-gray-400'}>{icon}</span>
            {label}
          </button>
        ))}
      </div>

      {!data ? (
        <div className="rounded-xl border border-gray-200 bg-white p-4 flex flex-col gap-3 shadow-card">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-7 w-full" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState title="No parts match" description="Try a different search or clear some filters." />
      ) : view === 'charts' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <BarChart
            title="Parts by 2nd Salary Amount"
            unit="part"
            rows={BANDS.map(([label, test]) => ({ label, value: filtered.filter((p) => test(p.secondSalaryAmount)).length })).filter((r) => r.value > 0)}
          />
          <BarChart
            title="Parts by eligibility"
            unit="part"
            rows={[
              { label: 'Eligible', value: kpis.eligible },
              { label: 'Not eligible', value: kpis.ineligible },
            ].filter((r) => r.value > 0)}
            onPick={eligibility ? undefined : (v) => setEligibility(v === 'Eligible' ? 'eligible' : 'ineligible')}
          />
          {groupColumns.map((k) => (
            <BarChart
              key={k}
              title={`Parts by ${k}`}
              unit="part"
              rows={countBy(filtered, (p) => p.extra[k] || null)}
              onPick={groupFilters[k] ? undefined : (v) => setGroupFilters((f) => ({ ...f, [k]: v }))}
            />
          ))}
        </div>
      ) : (
        <PartTable parts={filtered} hasListPrice={hasListPrice} extraColumns={extraColumns} />
      )}

      {data?.source && (
        <p className="text-xs text-gray-400 mt-4 mb-0">
          Source: {data.source.fileName} · uploaded {formatDate(data.source.uploadedAt)}. Upload a new Part Number Master on the Uploads page to replace it; earlier versions stay on record.
        </p>
      )}
    </PageContainer>
  );
}

function countBy(list: PartView[], key: (p: PartView) => string | null) {
  const counts = new Map<string, number>();
  for (const p of list) {
    const k = key(p) || 'Not set';
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

// ---- Table -----------------------------------------------------------------------------------------

const th = 'sticky top-0 z-10 bg-gray-50 px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-gray-500 border-b border-gray-200 whitespace-nowrap';

function PartTable({ parts, hasListPrice, extraColumns }: { parts: PartView[]; hasListPrice: boolean; extraColumns: string[] }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'partNumber', dir: 1 });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [shownExtra, setShownExtra] = useState<string[]>([]);

  const sorted = useMemo(() => {
    const val = (p: PartView): string | number => {
      const v = p[sort.key];
      if (typeof v === 'boolean') return v ? 1 : 0;
      return v ?? (sort.key === 'listPrice' ? -1 : '');
    };
    return [...parts].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en-IN', { numeric: true });
      return c * sort.dir;
    });
  }, [parts, sort]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page, pageCount);
  const rows = sorted.slice((current - 1) * pageSize, current * pageSize);
  const extras = extraColumns.filter((c) => shownExtra.includes(c));

  const header = (key: SortKey, label: string, right = false) => (
    <th scope="col" className={`${th} ${right ? 'text-right' : 'text-left'}`} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => {
          setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'secondSalaryAmount' || key === 'listPrice' ? -1 : 1 }));
          setPage(1);
        }}
        className={`inline-flex items-center gap-1 bg-transparent border-0 p-0 cursor-pointer uppercase tracking-wider font-semibold hover:text-gray-900 ${sort.key === key ? 'text-gray-900' : 'text-gray-500'}`}
      >
        {label}
        <span className={sort.key === key ? 'text-orange-600' : 'text-gray-300'} aria-hidden="true">
          {sort.key === key && sort.dir === -1 ? '↓' : '↑'}
        </span>
      </button>
    </th>
  );

  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-card overflow-hidden">
      {extraColumns.length > 0 && (
        <div className="flex items-center justify-end px-3 py-2 border-b border-gray-200">
          <ExtraColumnPicker columns={extraColumns} selected={shownExtra} onChange={setShownExtra} />
        </div>
      )}
      <div className="overflow-auto max-h-[calc(100vh-14rem)] min-h-[280px]">
        <table className="w-max min-w-full border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              {header('partNumber', 'Part Number')}
              {header('description', 'Description')}
              {header('secondSalaryAmount', '2nd Salary Amount', true)}
              {hasListPrice && header('listPrice', 'List Price', true)}
              {header('eligible', 'Eligibility')}
              {extras.map((c) => (
                <th key={c} scope="col" className={`${th} text-left`} title={c}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => (
              <tr key={p.key} className={`${i % 2 ? 'bg-gray-50' : 'bg-white'} hover:bg-orange-50 transition-colors`}>
                <td className="px-3 py-2 border-t border-gray-100 font-semibold text-gray-900 whitespace-nowrap tabular-nums">{p.partNumber}</td>
                <td className="px-3 py-2 border-t border-gray-100 text-gray-700 max-w-[420px] truncate" title={p.description ?? undefined}>
                  {p.description || <span className="text-gray-400">—</span>}
                </td>
                <td className={`px-3 py-2 border-t border-gray-100 text-right tabular-nums whitespace-nowrap ${p.secondSalaryAmount > 0 ? 'font-semibold text-gray-900' : 'text-gray-400'}`}>
                  {formatINR(p.secondSalaryAmount)}
                </td>
                {hasListPrice && (
                  <td className="px-3 py-2 border-t border-gray-100 text-right tabular-nums whitespace-nowrap text-gray-700">
                    {p.listPrice != null ? formatINR(p.listPrice) : <span className="text-gray-400">—</span>}
                  </td>
                )}
                <td className="px-3 py-2 border-t border-gray-100 whitespace-nowrap">
                  <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${p.eligible ? 'text-success' : 'text-gray-500'}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${p.eligible ? 'bg-success' : 'bg-gray-400'}`} aria-hidden="true" />
                    {p.eligible ? 'Eligible' : 'Not eligible'}
                  </span>
                </td>
                {extras.map((c) => (
                  <td key={c} className="px-3 py-2 border-t border-gray-100 text-gray-700 whitespace-nowrap max-w-[260px] truncate" title={p.extra[c]}>
                    {p.extra[c] || <span className="text-gray-400">—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 border-t border-gray-200 text-[13px] text-gray-500">
        <span className="tabular-nums">
          Showing <strong className="text-gray-900 font-medium">{((current - 1) * pageSize + 1).toLocaleString('en-IN')}</strong>–
          <strong className="text-gray-900 font-medium">{Math.min(current * pageSize, sorted.length).toLocaleString('en-IN')}</strong> of{' '}
          <strong className="text-gray-900 font-medium">{sorted.length.toLocaleString('en-IN')}</strong> parts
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
          <button type="button" onClick={() => setPage(current - 1)} disabled={current <= 1} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            Previous
          </button>
          <span className="tabular-nums">
            {current} / {pageCount}
          </span>
          <button type="button" onClick={() => setPage(current + 1)} disabled={current >= pageCount} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

/** Lets the user add the master's other columns (kept as-is from the file) to the table. */
function ExtraColumnPicker({ columns, selected, onChange }: { columns: string[]; selected: string[]; onChange: (next: string[]) => void }) {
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

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[13px] font-medium cursor-pointer transition-colors ${
          selected.length > 0 ? 'border-orange-300 bg-orange-50 text-orange-700' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
        }`}
      >
        <Icon size={15}>
          <path d="M3 5h18M3 12h18M3 19h18M9 5v14M15 5v14" />
        </Icon>
        {selected.length > 0 ? `More columns · ${selected.length} shown` : 'Show more columns'}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-40 w-72 rounded-xl border border-gray-200 bg-white shadow-lg p-1.5">
          <div className="flex items-center justify-between px-2 py-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">Other columns in the file</span>
            <button type="button" onClick={() => onChange(selected.length === columns.length ? [] : [...columns])} className="bg-transparent border-0 p-0 cursor-pointer text-xs text-orange-600 hover:underline">
              {selected.length === columns.length ? 'Hide all' : 'Show all'}
            </button>
          </div>
          <ul className="m-0 p-0 list-none max-h-72 overflow-y-auto">
            {columns.map((c) => (
              <li key={c}>
                <label className="flex items-center gap-2.5 px-2 py-1.5 rounded-md text-[13px] text-gray-700 cursor-pointer hover:bg-gray-50">
                  <input
                    type="checkbox"
                    checked={selected.includes(c)}
                    onChange={() => onChange(selected.includes(c) ? selected.filter((x) => x !== c) : columns.filter((x) => x === c || selected.includes(x)))}
                    className="w-4 h-4 accent-orange-600 cursor-pointer"
                  />
                  <span className="truncate" title={c}>
                    {c}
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
