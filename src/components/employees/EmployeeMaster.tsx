'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import PageHeader, { PageContainer } from '@/components/dashboard/PageHeader';
import { Icon, icons } from '@/components/dashboard/nav';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonBlock } from '@/components/ui/Skeleton';
import { buttonClasses } from '@/components/ui/Button';
import { formatDate, timeAgo } from '@/lib/format';
import { LOCATION_FILTERS, type EmployeeView, type EmployeesResponse, type LocationField } from '@/lib/employee-types';
import { EmployeeTable, LocationFlow, ReportingChart } from './EmployeeViews';
import CreateAccounts from './CreateAccounts';
import { useAuth } from '@/components/AuthProvider';

type Filters = Record<LocationField, string>;
const EMPTY: Filters = { zone: '', region: '', subRegion: '', branch: '', location: '' };
type View = 'charts' | 'reporting' | 'flow' | 'list';

const selectCls =
  'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 cursor-pointer focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-colors';

const viewIcons: Record<View, ReactNode> = {
  charts: <Icon size={16}><path d="M3 3v18h18M7 16V9M12 16V5M17 16v-4" /></Icon>,
  reporting: <Icon size={16}><rect x="9" y="2" width="6" height="5" rx="1" /><rect x="2" y="17" width="6" height="5" rx="1" /><rect x="16" y="17" width="6" height="5" rx="1" /><path d="M12 7v5M5 17v-2.5h14V17M12 12v2.5" /></Icon>,
  flow: <Icon size={16}><path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" /><circle cx="12" cy="10" r="2.5" /></Icon>,
  list: <Icon size={16}><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /></Icon>,
};
const VIEWS: [View, string][] = [
  ['list', 'Employee list'],
  ['charts', 'Charts'],
  ['reporting', 'Reporting chart'],
  ['flow', 'Location flow'],
];

const matches = (e: EmployeeView, f: Filters, skip?: LocationField) =>
  LOCATION_FILTERS.every(([k]) => k === skip || !f[k] || e[k] === f[k]);

export default function EmployeeMaster() {
  const { user } = useAuth();
  const [data, setData] = useState<EmployeesResponse | null>(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [query, setQuery] = useState('');
  const [view, setView] = useState<View>('list');

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/employees', { cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || 'Could not load the Employee Master.');
      setData(body as EmployeesResponse);
      setError('');
    } catch (e) {
      setError((e as Error).message);
      setData((d) => d ?? { source: null, employees: [] });
    }
  }, []);

  useEffect(() => {
    // Initial data sync from the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const all = useMemo(() => data?.employees ?? [], [data]);
  const byKey = useMemo(() => new Map(all.map((e) => [e.key, e])), [all]);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      all.filter(
        (e) =>
          matches(e, filters) &&
          (!q || `${e.code} ${e.name} ${e.designation ?? ''} ${e.email ?? ''} ${e.mobile ?? ''}`.toLowerCase().includes(q))
      ),
    [all, filters, q]
  );

  // Each dropdown offers only values that exist under the *other* active filters.
  const options = useMemo(() => {
    const out = {} as Record<LocationField, string[]>;
    for (const [k] of LOCATION_FILTERS) {
      const values = new Set<string>();
      for (const e of all) if (e[k] && matches(e, filters, k)) values.add(e[k]!);
      out[k] = [...values].sort((a, b) => a.localeCompare(b, 'en-IN', { numeric: true }));
    }
    return out;
  }, [all, filters]);

  const activeCount = LOCATION_FILTERS.filter(([k]) => filters[k]).length + (q ? 1 : 0);
  const setFilter = (k: LocationField, v: string) => setFilters((f) => ({ ...f, [k]: v }));

  const kpis = useMemo(() => {
    const distinct = (k: LocationField) => new Set(filtered.map((e) => e[k]).filter(Boolean)).size;
    return {
      employees: filtered.length,
      zones: distinct('zone'),
      regions: distinct('region'),
      subRegions: distinct('subRegion'),
      branches: distinct('branch'),
      locations: distinct('location'),
      withManager: filtered.filter((e) => e.managerKey).length,
    };
  }, [filtered]);

  if (data && !data.source) {
    return (
      <PageContainer wide>
        <PageHeader compact title="Employee Master" description="Employees, their reporting lines and where they work." />
        {error ? (
          <EmptyState title="Could not load the Employee Master" description={error} />
        ) : (
          <EmptyState
            icon={icons.customers}
            title="No Employee Master uploaded yet"
            description="Upload the Employee Master Excel file on the Uploads page. Employees, charts and the reporting chart will appear here."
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
        title="Employee Master"
        description={
          data?.source ? (
            <>
              v{data.source.version} · <span className="tabular-nums">{data.source.employees.toLocaleString('en-IN')}</span> employees from{' '}
              <span className="text-gray-700 font-medium">{data.source.fileName}</span>, uploaded {timeAgo(data.source.uploadedAt)} by {data.source.uploadedBy}
            </>
          ) : (
            'Employees, their reporting lines and where they work.'
          )
        }
        actions={
          <>
            {/* UI hint only: the API allows Super Admins alone. */}
            {user?.role === 'superAdmin' && data?.source && <CreateAccounts />}
            <Link href="/dashboard/uploads" className={buttonClasses({ variant: 'secondary' })}>
              Upload new master
            </Link>
          </>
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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-7 gap-2">
          <label className="relative sm:col-span-2 lg:col-span-1 xl:col-span-2">
            <span className="sr-only">Search employees</span>
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">{icons.search}</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search code, name, designation…"
              className={`${selectCls} pl-10 cursor-text placeholder-gray-400`}
            />
          </label>
          {LOCATION_FILTERS.map(([k, label, all]) => (
            <label key={k}>
              <span className="sr-only">{label}</span>
              <select value={filters[k]} onChange={(e) => setFilter(k, e.target.value)} className={`${selectCls} ${filters[k] ? 'border-orange-300! bg-orange-50!' : ''}`}>
                <option value="">{all}</option>
                {options[k].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        {activeCount > 0 && (
          <div className="flex flex-wrap items-center gap-2 mt-2.5">
            {LOCATION_FILTERS.filter(([k]) => filters[k]).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k, '')}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-orange-200 bg-orange-50 text-[13px] text-orange-700 cursor-pointer hover:bg-orange-100"
              >
                {label}: {filters[k]} <span aria-hidden="true">×</span>
                <span className="sr-only">Remove filter</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setFilters(EMPTY);
                setQuery('');
              }}
              className="text-[13px] text-orange-600 bg-transparent border-0 p-0 cursor-pointer hover:underline"
            >
              Clear all
            </button>
          </div>
        )}
      </div>

      {/* Headline counts for the filtered set */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-3 mb-4">
        {!data
          ? Array.from({ length: 7 }).map((_, i) => <div key={i} className="skeleton h-[74px] rounded-xl" />)
          : (
              [
                ['Employees', kpis.employees],
                ['Zones', kpis.zones],
                ['Regions', kpis.regions],
                ['Sub-Regions', kpis.subRegions],
                ['Branches', kpis.branches],
                ['Locations', kpis.locations],
                ['With reporting manager', kpis.withManager],
              ] as const
            ).map(([label, value], i) => (
              <div key={label} style={{ '--delay': `${i * 40}ms` } as React.CSSProperties} className="animate-rise rounded-xl border border-gray-200 bg-white shadow-card px-3.5 py-3 min-w-0">
                <p className="m-0 text-[13px] text-gray-500 truncate">{label}</p>
                <p className="m-0 mt-1 text-xl font-semibold text-gray-900 tabular-nums">{value.toLocaleString('en-IN')}</p>
              </div>
            ))}
      </div>

      <div className="inline-flex flex-wrap rounded-lg border border-gray-200 p-0.5 bg-gray-50 mb-3" role="tablist" aria-label="View">
        {VIEWS.map(([v, label]) => (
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
            <span className={view === v ? 'text-orange-600' : 'text-gray-400'}>{viewIcons[v]}</span>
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
        <EmptyState title="No employees match" description="Try a different search or clear some filters." />
      ) : view === 'charts' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <BarChart title="Employees by Zone" rows={countBy(filtered, (e) => e.zone)} onPick={filters.zone ? undefined : (v) => setFilter('zone', v)} />
          <BarChart title="Employees by Region" rows={countBy(filtered, (e) => e.region)} onPick={filters.region ? undefined : (v) => setFilter('region', v)} />
          <BarChart title="Employees by Branch" rows={countBy(filtered, (e) => e.branch)} onPick={filters.branch ? undefined : (v) => setFilter('branch', v)} />
          <BarChart title="Employees by Designation" rows={countBy(filtered, (e) => e.designation)} />
        </div>
      ) : view === 'reporting' ? (
        <ReportingChart employees={filtered} byKey={byKey} />
      ) : view === 'flow' ? (
        <LocationFlow employees={filtered} onPick={(k, v) => setFilter(k, v)} />
      ) : (
        <EmployeeTable employees={filtered} byKey={byKey} />
      )}

      {data?.source && (
        <p className="text-xs text-gray-400 mt-4 mb-0">
          Source: {data.source.fileName} · uploaded {formatDate(data.source.uploadedAt)}. Upload a new Employee Master on the Uploads page to replace it.
        </p>
      )}
    </PageContainer>
  );
}

function countBy(list: EmployeeView[], key: (e: EmployeeView) => string | null) {
  const counts = new Map<string, number>();
  for (const e of list) {
    const k = key(e) || 'Not set';
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

const MAX_BARS = 12;

/**
 * One measure across categories: ranked horizontal bars in a single hue, value printed beside each bar,
 * hover tooltip with the share. More than 12 categories fold into "Other". Clicking a bar filters by it.
 */
export function BarChart({
  title,
  rows,
  onPick,
  unit = 'employee',
}: {
  title: string;
  rows: { label: string; value: number }[];
  onPick?: (label: string) => void;
  /** Singular noun for the tooltip, e.g. employee → 3 employees. */
  unit?: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const total = rows.reduce((s, r) => s + r.value, 0) || 1;
  const shown = rows.length > MAX_BARS ? [...rows.slice(0, MAX_BARS - 1), { label: `Other (${rows.length - MAX_BARS + 1})`, value: rows.slice(MAX_BARS - 1).reduce((s, r) => s + r.value, 0), other: true }] : rows;
  const max = Math.max(1, ...shown.map((r) => r.value));
  return (
    <section className="rounded-xl border border-gray-200 bg-white shadow-card p-4" aria-label={title}>
      <div className="flex items-baseline justify-between gap-2 mb-3">
        <h3 className="text-sm! font-semibold text-gray-900! m-0! tracking-normal!">{title}</h3>
        <span className="text-xs text-gray-500">{rows.length.toLocaleString('en-IN')} groups</span>
      </div>
      <ul className="m-0 p-0 list-none flex flex-col gap-2">
        {shown.map((r) => {
          const pct = Math.round((r.value / total) * 1000) / 10;
          const clickable = onPick && !('other' in r) && r.label !== 'Not set';
          const content = (
            <>
              <span className="w-[34%] shrink-0 truncate text-left text-[13px] text-gray-700" title={r.label}>
                {r.label}
              </span>
              <span className="relative flex-1 h-5">
                <span
                  className={`absolute left-0 top-1/2 -translate-y-1/2 h-3 rounded-r transition-[width,background-color] duration-500 ${hover === r.label ? 'bg-orange-600' : 'bg-orange-500'}`}
                  style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%` }}
                />
              </span>
              <span className="w-14 shrink-0 text-right text-[13px] font-semibold text-gray-900 tabular-nums">{r.value.toLocaleString('en-IN')}</span>
              {hover === r.label && (
                <span role="tooltip" className="absolute right-16 -top-8 z-10 whitespace-nowrap rounded-md bg-gray-900 px-2 py-1 text-xs text-white shadow-lifted pointer-events-none">
                  {r.label}: {r.value.toLocaleString('en-IN')} {unit}{r.value === 1 ? '' : 's'} ({pct}%)
                </span>
              )}
            </>
          );
          return (
            <li key={r.label} className="relative" onMouseEnter={() => setHover(r.label)} onMouseLeave={() => setHover(null)}>
              {clickable ? (
                <button
                  type="button"
                  onClick={() => onPick!(r.label)}
                  onFocus={() => setHover(r.label)}
                  onBlur={() => setHover(null)}
                  title={`Filter by ${r.label}`}
                  className="w-full flex items-center gap-3 bg-transparent border-0 p-0 py-0.5 cursor-pointer rounded hover:bg-gray-50"
                >
                  {content}
                </button>
              ) : (
                <div className="flex items-center gap-3 py-0.5">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
