'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { User } from '@/lib/api';
import { ROLE_LABELS, USER_ROLES, type UserRole } from '@/lib/roles';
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
    <section className="rounded-2xl border border-gray-200 bg-white shadow-card p-4 sm:p-5 mt-8" aria-label="Users flow">
      {users ? <RolePie counts={counts} total={users.length} activeRole={activeRole} onPick={onPickRole} /> : <SkeletonBlock className="h-48 w-full mb-5" />}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pt-5 border-t border-gray-100">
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

// ---- Users by role pie -----------------------------------------------------------------------------

// Each role keeps its own colour (fixed by role, never by rank), so filtering never repaints a slice.
const ROLE_COLORS: Record<UserRole, string> = {
  superAdmin: '#257de0',
  admin: '#6a4ce2',
  customer: '#ee7fac',
  sales: '#f47230',
  accounts: '#00b894',
  regionalSalesManager: '#f2a600',
  nationalRegionManager: '#008a17',
};

function arc(cx: number, cy: number, r: number, ir: number, a0: number, a1: number) {
  const pt = (rad: number, a: number) => [cx + rad * Math.sin(a), cy - rad * Math.cos(a)];
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = pt(r, a0);
  const [x1, y1] = pt(r, a1);
  const [x2, y2] = pt(ir, a1);
  const [x3, y3] = pt(ir, a0);
  return `M${x0} ${y0}A${r} ${r} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${ir} ${ir} 0 ${large} 0 ${x3} ${y3}Z`;
}

/** Share of accounts per role: a donut with the total in the middle and a legend that doubles as a filter. */
function RolePie({ counts, total, activeRole, onPick }: { counts: Record<UserRole, number>; total: number; activeRole: string; onPick: (r: string) => void }) {
  const [hover, setHover] = useState<UserRole | null>(null);
  const roles = USER_ROLES.filter((r) => (counts[r] ?? 0) > 0);
  const pct = (n: number) => (total ? Math.round((n / total) * 1000) / 10 : 0);

  let angle = 0;
  const slices = roles.map((role) => {
    const n = counts[role];
    // A sliver still gets a visible minimum so tiny roles can be hovered.
    const sweep = Math.max((n / (total || 1)) * Math.PI * 2, roles.length > 1 ? 0.04 : 0);
    const s = { role, n, a0: angle, a1: angle + sweep };
    angle += sweep;
    return s;
  });
  const scale = angle > 0 ? (Math.PI * 2) / angle : 1;
  const shown = hover ?? (activeRole !== 'all' ? (activeRole as UserRole) : null);

  return (
    <div>
      <h2 className="text-base! font-semibold text-gray-900! m-0! tracking-normal!">Users by role</h2>
      <p className="m-0 mb-4 text-[13px] text-gray-500">Share of all portal accounts. Click a slice or a role to list its users.</p>
      <div className="flex flex-col sm:flex-row items-center gap-6">
        <svg viewBox="0 0 200 200" className="w-44 h-44 shrink-0" role="img" aria-label={`Users by role: ${roles.map((r) => `${ROLE_LABELS[r]} ${counts[r]}`).join(', ')}`}>
          {total === 0 ? (
            <circle cx="100" cy="100" r="74" fill="none" stroke="#e5e7eb" strokeWidth="34" />
          ) : roles.length === 1 ? (
            <circle cx="100" cy="100" r="74" fill="none" stroke={ROLE_COLORS[roles[0]]} strokeWidth="34" className="cursor-pointer" onClick={() => onPick(activeRole === roles[0] ? 'all' : roles[0])} />
          ) : (
            slices.map((sl) => (
              <path
                key={sl.role}
                d={arc(100, 100, 91, 57, sl.a0 * scale, sl.a1 * scale)}
                fill={ROLE_COLORS[sl.role]}
                stroke="var(--surface, #fff)"
                strokeWidth="2"
                opacity={shown && shown !== sl.role ? 0.35 : 1}
                className="cursor-pointer transition-opacity"
                onMouseEnter={() => setHover(sl.role)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onPick(activeRole === sl.role ? 'all' : sl.role)}
              >
                <title>{`${ROLE_LABELS[sl.role]}: ${sl.n.toLocaleString('en-IN')} (${pct(sl.n)}%)`}</title>
              </path>
            ))
          )}
          <text x="100" y="96" textAnchor="middle" className="fill-gray-900" style={{ fontSize: 26, fontWeight: 600 }}>
            {(shown ? counts[shown] ?? 0 : total).toLocaleString('en-IN')}
          </text>
          <text x="100" y="118" textAnchor="middle" className="fill-gray-500" style={{ fontSize: 11 }}>
            {shown ? `${ROLE_LABELS[shown]} · ${pct(counts[shown] ?? 0)}%` : 'accounts'}
          </text>
        </svg>
        <ul className="m-0 p-0 list-none grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 w-full">
          {USER_ROLES.map((role) => {
            const n = counts[role] ?? 0;
            const active = activeRole === role;
            return (
              <li key={role}>
                <button
                  type="button"
                  onClick={() => onPick(active ? 'all' : role)}
                  onMouseEnter={() => n && setHover(role)}
                  onMouseLeave={() => setHover(null)}
                  aria-pressed={active}
                  className={`w-full flex items-center gap-2.5 rounded-lg px-2 py-1.5 border-0 text-left cursor-pointer transition-colors ${active ? 'bg-orange-50' : 'bg-transparent hover:bg-gray-50'}`}
                >
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: n ? ROLE_COLORS[role] : '#d1d5db' }} aria-hidden="true" />
                  <span className={`flex-1 truncate text-[13px] ${n ? 'text-gray-800' : 'text-gray-400'}`}>{ROLE_LABELS[role]}</span>
                  <span className={`text-[13px] font-semibold tabular-nums ${n ? 'text-gray-900' : 'text-gray-400'}`}>{n.toLocaleString('en-IN')}</span>
                  <span className="w-12 text-right text-xs tabular-nums text-gray-500">{pct(n)}%</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
