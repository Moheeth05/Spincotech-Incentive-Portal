'use client';

import { useMemo, useState } from 'react';
import { Icon } from '@/components/dashboard/nav';
import UserAvatar from '@/components/ui/UserAvatar';
import { buttonClasses } from '@/components/ui/Button';
import { LOCATION_FILTERS, type EmployeeView, type LocationField } from '@/lib/employee-types';

const chevron = (open: boolean) => (
  <Icon size={14} className={`transition-transform duration-200 ${open ? 'rotate-90' : ''}`}>
    <path d="m9 18 6-6-6-6" />
  </Icon>
);

const place = (e: EmployeeView) => [e.branch, e.location].filter(Boolean).join(' · ') || e.region || e.zone || '';

// ---- Reporting chart -----------------------------------------------------------------------------

interface Node {
  e: EmployeeView;
  children: Node[];
  size: number; // everyone below, at any depth
}

/**
 * Who reports to whom, as a collapsible flow chart. Built from the filtered employees; anyone whose
 * manager is outside the filter (or has none) starts a branch at the top.
 */
export function ReportingChart({ employees, byKey }: { employees: EmployeeView[]; byKey: Map<string, EmployeeView> }) {
  const { roots, depthOpen } = useMemo(() => {
    const inSet = new Set(employees.map((e) => e.key));
    const kids = new Map<string, EmployeeView[]>();
    const tops: EmployeeView[] = [];
    for (const e of employees) {
      if (e.managerKey && inSet.has(e.managerKey)) kids.set(e.managerKey, [...(kids.get(e.managerKey) ?? []), e]);
      else tops.push(e);
    }
    const build = (e: EmployeeView): Node => {
      const children = (kids.get(e.key) ?? []).map(build).sort((a, b) => b.size - a.size || a.e.name.localeCompare(b.e.name));
      return { e, children, size: children.reduce((s, c) => s + 1 + c.size, 0) };
    };
    const roots = tops.map(build).sort((a, b) => b.size - a.size || a.e.name.localeCompare(b.e.name));
    // Open two levels by default, one when the chart is large.
    return { roots, depthOpen: employees.length > 400 ? 1 : 2 };
  }, [employees]);

  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [expandAll, setExpandAll] = useState<boolean | null>(null);
  const isOpen = (key: string, depth: number) => open[key] ?? expandAll ?? depth < depthOpen;
  const toggle = (key: string, depth: number) => setOpen((o) => ({ ...o, [key]: !isOpen(key, depth) }));

  const managers = roots.filter((r) => r.children.length > 0);
  const solo = roots.filter((r) => r.children.length === 0);
  const linked = employees.filter((e) => e.managerKey).length;

  if (linked === 0) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white shadow-card p-6 text-sm text-gray-600">
        No reporting lines in this selection. The Employee Master needs a “Reporting Manager” column (manager’s employee code or name) to draw this chart.
      </div>
    );
  }

  const renderNode = (n: Node, depth: number): React.ReactNode => {
    const expanded = isOpen(n.e.key, depth);
    return (
      <div className="relative">
        <div className="flex items-center gap-2">
          {n.children.length > 0 ? (
            <button
              type="button"
              onClick={() => toggle(n.e.key, depth)}
              aria-expanded={expanded}
              aria-label={`${expanded ? 'Collapse' : 'Expand'} ${n.e.name}`}
              className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-gray-200 bg-white text-gray-500 cursor-pointer hover:text-gray-900 hover:border-gray-300 shrink-0"
            >
              {chevron(expanded)}
            </button>
          ) : (
            <span className="w-6 shrink-0" aria-hidden="true" />
          )}
          <div className={`flex items-center gap-2.5 min-w-0 rounded-lg border px-2.5 py-1.5 bg-white ${depth === 0 ? 'border-orange-200 shadow-card' : 'border-gray-200'}`}>
            <UserAvatar name={n.e.name} />
            <div className="min-w-0">
              <p className="m-0 text-[13px] font-semibold text-gray-900 truncate">
                {n.e.name} <span className="font-normal text-gray-400">· {n.e.code}</span>
              </p>
              <p className="m-0 text-xs text-gray-500 truncate">{[n.e.designation, place(n.e)].filter(Boolean).join(' · ') || '—'}</p>
            </div>
            {n.children.length > 0 && (
              <span className="ml-1 shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-700 tabular-nums" title={`${n.children.length} direct, ${n.size} in total`}>
                {n.children.length} direct · {n.size} total
              </span>
            )}
          </div>
        </div>
        {expanded && n.children.length > 0 && (
          <ul className="m-0 list-none pl-0 ml-3 mt-1.5 border-l-2 border-gray-200 flex flex-col gap-1.5">
            {n.children.map((c) => (
              <li key={c.e.key} className="relative pl-5 before:content-[''] before:absolute before:left-0 before:top-[18px] before:w-4 before:border-t-2 before:border-gray-200">
                {renderNode(c, depth + 1)}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white shadow-card p-4" aria-label="Reporting chart">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="m-0 text-[13px] text-gray-500">
          {managers.length.toLocaleString('en-IN')} reporting tree{managers.length === 1 ? '' : 's'} · {linked.toLocaleString('en-IN')} employees with a manager in this selection
        </p>
        <div className="flex gap-2">
          <button type="button" onClick={() => { setOpen({}); setExpandAll(true); }} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            Expand all
          </button>
          <button type="button" onClick={() => { setOpen({}); setExpandAll(false); }} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            Collapse all
          </button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <ul className="m-0 p-0 list-none flex flex-col gap-3 min-w-max">{managers.map((n) => <li key={n.e.key}>{renderNode(n, 0)}</li>)}</ul>
      </div>
      {solo.length > 0 && (
        <details className="mt-4 border-t border-gray-100 pt-3">
          <summary className="cursor-pointer text-[13px] text-gray-600">
            {solo.length.toLocaleString('en-IN')} employee{solo.length === 1 ? '' : 's'} with no reports and no manager in this selection
          </summary>
          <ul className="m-0 mt-2 p-0 list-none grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-1.5">
            {solo.slice(0, 300).map((n) => (
              <li key={n.e.key} className="text-[13px] text-gray-700 truncate">
                {n.e.name} <span className="text-gray-400">· {n.e.code}</span>
                {n.e.managerRaw && !n.e.managerKey && <span className="text-warning"> · manager “{n.e.managerRaw}” not found</span>}
                {n.e.managerKey && byKey.get(n.e.managerKey) && <span className="text-gray-400"> · reports to {byKey.get(n.e.managerKey)!.name} (outside filter)</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

// ---- Location flow -------------------------------------------------------------------------------

interface Place {
  label: string;
  field: LocationField;
  count: number;
  children: Place[];
}

/** Zone → Region → Sub-Region → Branch → Location, with headcount at every level. */
export function LocationFlow({ employees, onPick }: { employees: EmployeeView[]; onPick: (field: LocationField, value: string) => void }) {
  const tree = useMemo(() => {
    const levels = LOCATION_FILTERS.map(([k]) => k);
    const build = (list: EmployeeView[], depth: number): Place[] => {
      if (depth >= levels.length) return [];
      const field = levels[depth];
      const groups = new Map<string, EmployeeView[]>();
      for (const e of list) {
        const k = e[field] || 'Not set';
        groups.set(k, [...(groups.get(k) ?? []), e]);
      }
      return [...groups.entries()]
        .map(([label, members]) => ({ label, field, count: members.length, children: build(members, depth + 1) }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    };
    return build(employees, 0);
  }, [employees]);

  const [open, setOpen] = useState<Record<string, boolean>>({});
  const total = employees.length || 1;
  const labelOf = Object.fromEntries(LOCATION_FILTERS.map(([k, l]) => [k, l])) as Record<LocationField, string>;

  const renderPlace = (p: Place, path: string, depth: number): React.ReactNode => {
    const key = `${path}/${p.label}`;
    // A level whose only value is "Not set" adds nothing: show its children directly.
    const expanded = open[key] ?? depth < 1;
    const hasKids = p.children.length > 0 && !(p.children.length === 1 && p.children[0].label === 'Not set' && p.children[0].children.length === 0);
    return (
      <div>
        <div className="flex items-center gap-2 py-1">
          {hasKids ? (
            <button
              type="button"
              onClick={() => setOpen((o) => ({ ...o, [key]: !expanded }))}
              aria-expanded={expanded}
              className="inline-flex items-center justify-center w-6 h-6 rounded-md border border-gray-200 bg-white text-gray-500 cursor-pointer hover:text-gray-900 shrink-0"
              aria-label={`${expanded ? 'Collapse' : 'Expand'} ${p.label}`}
            >
              {chevron(expanded)}
            </button>
          ) : (
            <span className="w-6 shrink-0" aria-hidden="true" />
          )}
          <span className="text-[11px] uppercase tracking-wide text-gray-400 w-20 shrink-0">{labelOf[p.field]}</span>
          {p.label === 'Not set' ? (
            <span className="text-[13px] text-gray-400 italic">Not set</span>
          ) : (
            <button type="button" onClick={() => onPick(p.field, p.label)} className="bg-transparent border-0 p-0 cursor-pointer text-[13px] font-medium text-gray-900 hover:text-orange-700 hover:underline truncate max-w-[280px]" title={`Filter by ${p.label}`}>
              {p.label}
            </button>
          )}
          <span className="hidden sm:block flex-1 max-w-[220px] h-2 rounded-full bg-gray-100 overflow-hidden" aria-hidden="true">
            <span className="block h-full rounded-full bg-orange-500" style={{ width: `${Math.max(2, (p.count / total) * 100)}%` }} />
          </span>
          <span className="text-[13px] font-semibold text-gray-900 tabular-nums">{p.count.toLocaleString('en-IN')}</span>
          <span className="text-xs text-gray-400 tabular-nums">{Math.round((p.count / total) * 100)}%</span>
        </div>
        {hasKids && expanded && (
          <ul className="m-0 list-none pl-0 ml-3 border-l-2 border-gray-200">
            {p.children.map((c) => (
              <li key={c.label} className="pl-4">
                {renderPlace(c, key, depth + 1)}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white shadow-card p-4" aria-label="Location flow">
      <p className="m-0 mb-2 text-[13px] text-gray-500">Headcount from Zone down to Location. Click a name to filter by it.</p>
      <div className="overflow-x-auto">
        <ul className="m-0 p-0 list-none min-w-max">{tree.map((p) => <li key={p.label}>{renderPlace(p, '', 0)}</li>)}</ul>
      </div>
    </section>
  );
}

// ---- Employee list -------------------------------------------------------------------------------

const PAGE_SIZE = 25;

export function EmployeeTable({ employees, byKey }: { employees: EmployeeView[]; byKey: Map<string, EmployeeView> }) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(employees.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const rows = employees.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const headers = ['Employee', 'Designation', 'Zone', 'Region', 'Sub-Region', 'Branch', 'Location', 'Reporting manager', 'Contact'];

  return (
    <div className="rounded-xl border border-gray-200 bg-white shadow-card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h} scope="col" className="bg-gray-50 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-gray-500 border-b border-gray-200 whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="[&>tr:first-child>td]:border-t-0">
            {rows.map((e) => {
              const manager = e.managerKey ? byKey.get(e.managerKey) : null;
              const td = 'px-3 py-2 border-t border-gray-100 whitespace-nowrap group-hover:bg-orange-50 transition-colors';
              return (
                <tr key={e.key} className="group">
                  <td className={td}>
                    <div className="flex items-center gap-2.5">
                      <UserAvatar name={e.name} />
                      <div className="min-w-0">
                        <p className="m-0 font-medium text-gray-900 truncate max-w-[220px]">{e.name}</p>
                        <p className="m-0 text-xs text-gray-500">{e.code}</p>
                      </div>
                    </div>
                  </td>
                  <td className={`${td} text-gray-700`}>{e.designation ?? '—'}</td>
                  {(['zone', 'region', 'subRegion', 'branch', 'location'] as const).map((k) => (
                    <td key={k} className={`${td} text-gray-700`}>
                      {e[k] ?? '—'}
                    </td>
                  ))}
                  <td className={`${td} text-gray-700`}>
                    {manager ? (
                      <>
                        {manager.name} <span className="text-gray-400">· {manager.code}</span>
                      </>
                    ) : e.managerRaw ? (
                      <span className="text-warning" title="Not found in the Employee Master">
                        {e.managerRaw} (not found)
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className={`${td} text-gray-700`}>
                    {e.email && <span className="block">{e.email}</span>}
                    {e.mobile && <span className="block text-xs text-gray-500">{e.mobile}</span>}
                    {!e.email && !e.mobile && '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 border-t border-gray-200 text-[13px] text-gray-500">
        <span className="tabular-nums">
          Showing <strong className="text-gray-900 font-medium">{((current - 1) * PAGE_SIZE + 1).toLocaleString('en-IN')}</strong>–
          <strong className="text-gray-900 font-medium">{Math.min(current * PAGE_SIZE, employees.length).toLocaleString('en-IN')}</strong> of{' '}
          <strong className="text-gray-900 font-medium">{employees.length.toLocaleString('en-IN')}</strong>
        </span>
        {pageCount > 1 && (
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setPage(current - 1)} disabled={current === 1} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
              Previous
            </button>
            <span className="tabular-nums">
              {current} / {pageCount}
            </span>
            <button type="button" onClick={() => setPage(current + 1)} disabled={current === pageCount} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
