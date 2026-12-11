'use client';

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import type { User } from '@/lib/api';
import { ROLE_LABELS, USER_ROLES, roleLabel } from '@/lib/roles';
import { formatDate, timeAgo } from '@/lib/format';
import { SkeletonBlock } from '@/components/ui/Skeleton';
import { Panel } from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import UserAvatar from '@/components/ui/UserAvatar';
import { icons } from './nav';

const delay = (ms: number) => ({ '--delay': `${ms}ms` }) as CSSProperties;

function StatCard({
  href,
  label,
  value,
  hint,
  icon,
  index,
}: {
  href: string;
  label: string;
  value: number | null;
  hint?: string;
  icon: ReactNode;
  index: number;
}) {
  return (
    <Link
      href={href}
      style={delay(index * 60)}
      className="group animate-rise flex flex-col gap-3 sm:gap-4 p-4 sm:p-5 rounded-2xl bg-white border border-gray-200 shadow-card no-underline text-inherit transition-all duration-200 hover:-translate-y-0.5 hover:shadow-elevated hover:border-orange-200"
    >
      <div className="flex items-center justify-between">
        <span className="text-[13px] sm:text-sm font-medium text-gray-500">{label}</span>
        <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-orange-50 text-orange-600 ring-1 ring-inset ring-orange-200 transition-transform duration-200 group-hover:scale-110">
          {icon}
        </span>
      </div>
      <div>
        <span className="block text-2xl sm:text-3xl font-semibold text-gray-900 tabular-nums tracking-tight">
          {value === null ? <SkeletonBlock className="h-9 w-16 inline-block" /> : value.toLocaleString()}
        </span>
        {hint && <span className="hidden sm:block text-xs text-gray-500 mt-1">{hint}</span>}
      </div>
    </Link>
  );
}

// Users per role as a ranked horizontal bar list: one measure across categories, so a single hue,
// values printed beside each bar (no legend needed), bar length relative to the largest role.
function RoleBreakdown({ users }: { users: User[] | null }) {
  if (!users) {
    return (
      <div className="flex flex-col gap-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-7 w-full" />
        ))}
      </div>
    );
  }
  const counts = USER_ROLES.map((role) => ({ role, count: users.filter((u) => u.role === role).length })).sort((a, b) => b.count - a.count);
  const max = Math.max(1, ...counts.map((c) => c.count));
  const total = users.length || 1;
  return (
    <ul className="flex flex-col gap-3.5 list-none p-0 m-0">
      {counts.map(({ role, count }) => {
        const pct = Math.round((count / total) * 100);
        return (
          <li key={role}>
            <Link
              href={`/dashboard/users?role=${role}`}
              title={`${ROLE_LABELS[role]}: ${count} user${count === 1 ? '' : 's'} (${pct}%)`}
              className="group block no-underline text-inherit"
            >
              <div className="flex items-baseline justify-between gap-3 text-sm mb-1.5">
                <span className="text-gray-700 group-hover:text-gray-900 transition-colors truncate">{ROLE_LABELS[role]}</span>
                <span className="text-gray-900 font-semibold tabular-nums">
                  {count}
                  <span className="text-gray-400 font-normal ml-1.5 text-xs">{pct}%</span>
                </span>
              </div>
              <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-orange-500 group-hover:bg-orange-600 transition-[width,background-color] duration-700 ease-out"
                  style={{ width: `${count === 0 ? 0 : Math.max(3, (count / max) * 100)}%` }}
                />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function RecentUsers({ users }: { users: User[] | null }) {
  if (!users) {
    return (
      <div className="flex flex-col gap-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="skeleton w-9 h-9 rounded-full" />
            <div className="flex-1 flex flex-col gap-1.5">
              <SkeletonBlock className="h-3.5 w-1/2" />
              <SkeletonBlock className="h-3 w-1/3" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  const recent = users
    .slice()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 6);
  if (recent.length === 0) return <p className="text-sm text-gray-500 m-0">No users yet.</p>;
  return (
    <ul className="flex flex-col list-none p-0 m-0 -my-1">
      {recent.map((u) => (
        <li key={u._id} className="flex items-center gap-3 py-2.5 border-b border-gray-100 last:border-0">
          <UserAvatar name={u.name || u.email} />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-900 truncate m-0">{u.name || '—'}</p>
            <p className="text-xs text-gray-500 truncate m-0">{u.email}</p>
          </div>
          <div className="text-right shrink-0">
            <Badge tone={u.role === 'superAdmin' ? 'accent' : 'neutral'}>{roleLabel(u.role)}</Badge>
            <p className="text-[11px] text-gray-400 mt-1 mb-0" title={formatDate(u.createdAt)}>
              {timeAgo(u.createdAt)}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** User statistics shown at the top of the Users page (moved here from the old dashboard home). */
export default function UsersOverview({ users }: { users: User[] | null }) {
  const [loadedAt, setLoadedAt] = useState(0);
  // "Now" is captured once the data arrives so the 30-day window is stable across re-renders.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (users) setLoadedAt(Date.now());
  }, [users]);

  const stats = useMemo(() => {
    if (!users || !loadedAt) return null;
    const monthAgo = loadedAt - 30 * 24 * 60 * 60 * 1000;
    return {
      total: users.length,
      team: users.filter((u) => u.role !== 'customer').length,
      customers: users.filter((u) => u.role === 'customer').length,
      newThisMonth: users.filter((u) => new Date(u.createdAt).getTime() >= monthAgo).length,
    };
  }, [users, loadedAt]);

  return (
    <div className="mb-8">
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4 mb-4">
        <StatCard index={0} href="/dashboard/users" label="Total users" value={stats?.total ?? null} hint="All accounts" icon={icons.users} />
        <StatCard index={1} href="/dashboard/users" label="Team members" value={stats?.team ?? null} hint="Everyone except customers" icon={icons.user} />
        <StatCard index={2} href="/dashboard/users?role=customer" label="Customers" value={stats?.customers ?? null} hint="Customer accounts" icon={icons.customers} />
        <StatCard index={3} href="/dashboard/users" label="New this month" value={stats?.newThisMonth ?? null} hint="Joined in the last 30 days" icon={icons.userPlus} />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="Users by role" description="Number of accounts in each role" className="animate-rise" style={delay(240)}>
          <RoleBreakdown users={users} />
        </Panel>
        <Panel title="Recent sign-ups" description="Newest accounts first" className="animate-rise" style={delay(300)}>
          <RecentUsers users={users} />
        </Panel>
      </div>
    </div>
  );
}
