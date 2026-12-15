'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { User } from '@/lib/api';
import { ROLE_LABELS, type UserRole } from '@/lib/roles';
import { Icon } from '@/components/dashboard/nav';
import { SkeletonBlock } from '@/components/ui/Skeleton';
import { ReportingChart } from '@/components/employees/EmployeeViews';
import type { EmployeeView, EmployeesResponse } from '@/lib/employee-types';

type View = 'roles' | 'reporting';

/**
 * "Users flow": the portal's role hierarchy with live counts (click a role to filter the table below),
 * and the reporting chart of employees who have a login, from the Employee Master.
 */
export default function UsersFlow({ users, activeRole, onPickRole }: { users: User[] | null; activeRole: string; onPickRole: (role: string) => void }) {
  const [view, setView] = useState<View>('roles');

  const counts = useMemo(() => {
    const c = {} as Record<UserRole, number>;
    for (const u of users ?? []) c[u.role] = (c[u.role] ?? 0) + 1;
    return c;
  }, [users]);

  return (
    <section className="rounded-2xl border border-gray-200 bg-white shadow-card p-4 sm:p-5 mb-6" aria-label="Users flow">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-base! font-semibold text-gray-900! m-0! tracking-normal!">Users flow</h2>
          <p className="m-0 text-[13px] text-gray-500">{view === 'roles' ? 'How roles sit in the portal. Click a role to list its users below.' : 'Who reports to whom, for employees with a portal login.'}</p>
        </div>
        <div className="inline-flex rounded-lg border border-gray-200 p-0.5 bg-gray-50" role="tablist" aria-label="Flow view">
          {(
            [
              ['roles', 'Role hierarchy'],
              ['reporting', 'Reporting chart'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`px-3 h-8 rounded-md border-0 text-[13px] cursor-pointer transition-colors ${
                view === v ? 'bg-white text-gray-900 shadow-card font-medium' : 'bg-transparent text-gray-500 hover:text-gray-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {!users ? (
        <SkeletonBlock className="h-56 w-full" />
      ) : view === 'roles' ? (
        <RoleHierarchy counts={counts} activeRole={activeRole} onPick={onPickRole} />
      ) : (
        <UsersReporting users={users} />
      )}
    </section>
  );
}

// ---- Role hierarchy --------------------------------------------------------------------------------

const Line = ({ className = '' }: { className?: string }) => <span aria-hidden="true" className={`block mx-auto w-0.5 h-6 bg-gray-300 ${className}`} />;

function RoleNode({ role, count, active, onPick, note }: { role: UserRole; count: number; active: boolean; onPick: (r: string) => void; note?: string }) {
  return (
    <button
      type="button"
      onClick={() => onPick(active ? 'all' : role)}
      aria-pressed={active}
      title={active ? 'Show all users' : `Show ${ROLE_LABELS[role]} users`}
      className={`relative mx-auto flex w-full max-w-[220px] flex-col items-center rounded-xl border px-3 py-2.5 text-center cursor-pointer transition-colors ${
        active ? 'border-orange-400 bg-orange-50 ring-2 ring-orange-200' : 'border-gray-200 bg-white hover:border-orange-300 hover:bg-orange-50/40'
      }`}
    >
      <span className="text-[13px] font-semibold text-gray-900">{ROLE_LABELS[role]}</span>
      <span className={`mt-0.5 text-xl font-semibold tabular-nums ${count ? 'text-orange-600' : 'text-gray-300'}`}>{count.toLocaleString('en-IN')}</span>
      {note && <span className="text-[11px] text-gray-500">{note}</span>}
    </button>
  );
}

function RoleHierarchy({ counts, activeRole, onPick }: { counts: Record<UserRole, number>; activeRole: string; onPick: (r: string) => void }) {
  const node = (role: UserRole, note?: string) => <RoleNode role={role} count={counts[role] ?? 0} active={activeRole === role} onPick={onPick} note={note} />;
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[620px] px-2 py-1">
        {node('superAdmin', 'Full access')}
        <Line />
        {/* Branch bar from the first to the last column's centre */}
        <div className="relative grid grid-cols-3 gap-4">
          <span aria-hidden="true" className="absolute top-0 left-[16.66%] right-[16.66%] h-0.5 bg-gray-300" />
          <div>
            <Line />
            {node('admin')}
          </div>
          <div>
            <Line />
            {node('accounts', 'Uploads & masters')}
          </div>
          <div>
            <Line />
            {node('nationalRegionManager', 'Sales leadership')}
            <Line />
            {node('regionalSalesManager')}
            <Line />
            {node('sales', 'Sales team')}
          </div>
        </div>
        <div className="mt-5 flex items-center justify-center gap-3 border-t border-dashed border-gray-200 pt-4">
          <span className="text-[12px] text-gray-500">Outside the team:</span>
          <div className="w-[220px]">{node('customer', 'Own account only')}</div>
        </div>
      </div>
    </div>
  );
}

// ---- Reporting chart of users ---------------------------------------------------------------------

function UsersReporting({ users }: { users: User[] }) {
  const [data, setData] = useState<EmployeesResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/employees', { cache: 'no-store' })
      .then(async (res) => {
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.message || 'Could not load the Employee Master.');
        setData(body as EmployeesResponse);
      })
      .catch((e) => setError((e as Error).message));
  }, []);

  // Employees with a login, plus their managers up the chain so every tree stays connected.
  const { employees, byKey, withLogin } = useMemo(() => {
    const all = data?.employees ?? [];
    const byKey = new Map(all.map((e) => [e.key, e]));
    const codes = new Set(users.map((u) => u.employeeCode?.trim().toUpperCase()).filter((c): c is string => !!c));
    const keep = new Set<string>();
    for (const e of all) {
      if (!codes.has(e.key)) continue;
      let cur: EmployeeView | undefined = e;
      while (cur && !keep.has(cur.key)) {
        keep.add(cur.key);
        cur = cur.managerKey ? byKey.get(cur.managerKey) : undefined;
      }
    }
    return { employees: all.filter((e) => keep.has(e.key)), byKey, withLogin: all.filter((e) => codes.has(e.key)).length };
  }, [data, users]);

  if (error) return <Notice>{error}</Notice>;
  if (!data) return <SkeletonBlock className="h-56 w-full" />;
  if (!data.source) return <Notice>No Employee Master is in use yet. Upload one to see reporting lines.</Notice>;
  if (withLogin === 0) return <Notice>No portal user is linked to an employee yet. Use “Create Sales logins” on the Employee Master page.</Notice>;

  return (
    <>
      <p className="m-0 mb-3 text-[13px] text-gray-500">
        {withLogin.toLocaleString('en-IN')} of {data.employees.length.toLocaleString('en-IN')} employees have a login
        {employees.length > withLogin && ` · ${(employees.length - withLogin).toLocaleString('en-IN')} managers without a login shown to keep the chart connected`}
      </p>
      <ReportingChart employees={employees} byKey={byKey} />
    </>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-gray-200 bg-gray-50 p-4 text-sm text-gray-600">
      <Icon size={18} className="text-gray-400">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8h.01M11 12h1v4h1" />
      </Icon>
      {children}
    </div>
  );
}
