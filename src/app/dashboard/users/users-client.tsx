'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import Link from 'next/link';
import PageHeader, { PageContainer } from '@/components/dashboard/PageHeader';
import { buttonClasses } from '@/components/ui/Button';
import { getUsers, ApiError, type User } from '@/lib/api';
import { ROLE_LABELS, USER_ROLES, isUserRole, roleLabel } from '@/lib/roles';
import { formatDate, timeAgo } from '@/lib/format';
import { TableContainer, Table, Thead, Th, Tr, Td } from '@/components/ui/Table';
import Badge from '@/components/ui/Badge';
import EmptyState from '@/components/ui/EmptyState';
import { SkeletonBlock } from '@/components/ui/Skeleton';
import UserAvatar from '@/components/ui/UserAvatar';
import { Icon, icons } from '@/components/dashboard/nav';
import UsersOverview from '@/components/dashboard/UsersOverview';
import UsersFlow from '@/components/dashboard/UsersFlow';

// Role tabs right above the table. Other roles stay reachable from the role dropdown.
const ROLE_TABS = [
  { label: 'All Users', value: 'all' },
  { label: 'Accounts', value: 'accounts' },
  { label: 'Sales', value: 'sales' },
  { label: 'Regional Sales Manager', value: 'regionalSalesManager' },
  { label: 'National Region Manager', value: 'nationalRegionManager' },
] as const;

type SortKey = 'name' | 'role' | 'createdAt';
type SortDir = 'asc' | 'desc';

const PAGE_SIZE = 10;

const fieldCls =
  'h-10 rounded-xl border border-gray-200 bg-white text-sm text-gray-900 shadow-card focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition-colors';

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
}: {
  label: string;
  sortKey: SortKey;
  sort: { key: SortKey; dir: SortDir };
  onSort: (key: SortKey) => void;
}) {
  const active = sort.key === sortKey;
  return (
    <Th aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 bg-transparent border-0 p-0 cursor-pointer uppercase tracking-wider text-xs font-semibold transition-colors ${
          active ? 'text-gray-900' : 'text-gray-500 hover:text-gray-900'
        }`}
      >
        {label}
        <Icon size={14} className={`transition-transform duration-200 ${active ? 'opacity-100' : 'opacity-30'} ${active && sort.dir === 'asc' ? 'rotate-180' : ''}`}>
          <path d="m6 9 6 6 6-6" />
        </Icon>
      </button>
    </Th>
  );
}

export default function UsersClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [users, setUsers] = useState<User[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const roleParam = searchParams.get('role');
  const filter = isUserRole(roleParam) ? roleParam : 'all';
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'createdAt', dir: 'desc' });
  const [page, setPage] = useState(1);

  function handleFilterChange(value: string) {
    setPage(1);
    router.replace(value === 'all' ? pathname : `${pathname}?role=${encodeURIComponent(value)}`);
  }

  function handleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'createdAt' ? 'desc' : 'asc' }));
  }

  // Load everyone once; role filter, search, sort and paging all happen client-side so they're instant.
  useEffect(() => {
    getUsers()
      .then((data) => {
        setUsers(data);
        setStatus('ready');
      })
      .catch((err) => {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          router.replace('/login');
          return;
        }
        setStatus('error');
      });
  }, [router]);

  const roleCounts = useMemo(() => {
    const counts: Record<string, number> = { all: users.length };
    for (const u of users) counts[u.role] = (counts[u.role] ?? 0) + 1;
    return counts;
  }, [users]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = users.filter(
      (u) => (filter === 'all' || u.role === filter) && (!q || `${u.name} ${u.email} ${roleLabel(u.role)}`.toLowerCase().includes(q))
    );
    const dir = sort.dir === 'asc' ? 1 : -1;
    return filtered.sort((a, b) => {
      if (sort.key === 'createdAt') return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
      const av = sort.key === 'name' ? a.name || a.email : roleLabel(a.role);
      const bv = sort.key === 'name' ? b.name || b.email : roleLabel(b.role);
      return av.localeCompare(bv) * dir;
    });
  }, [users, filter, query, sort]);

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <PageContainer>
      <PageHeader
        title="Users"
        description="Everyone with access to the portal, at a glance."
        actions={
          <Link href="/dashboard/create-user" className={buttonClasses({ className: 'bg-orange-600! text-white! hover:bg-orange-700!' })}>
            {icons.userPlus}
            Create User
          </Link>
        }
      />


      <UsersOverview users={status === 'ready' ? users : status === 'error' ? [] : null} />

      <div id="users-table" className="flex flex-wrap items-center gap-1 p-1 mb-3 rounded-xl bg-gray-100 border border-gray-200 w-fit max-w-full overflow-x-auto" role="tablist" aria-label="Users by role">
        {ROLE_TABS.map((tab) => {
          const active = filter === tab.value;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleFilterChange(tab.value)}
              className={`inline-flex items-center gap-2 h-9 px-3 rounded-lg text-sm font-medium border-0 cursor-pointer whitespace-nowrap transition-colors ${
                active ? 'bg-white text-orange-700 shadow-card ring-1 ring-inset ring-orange-200' : 'bg-transparent text-gray-600 hover:text-gray-900'
              }`}
            >
              {tab.label}
              <span className={`text-xs tabular-nums ${active ? 'text-orange-500' : 'text-gray-400'}`}>{status === 'ready' ? (roleCounts[tab.value] ?? 0).toLocaleString('en-IN') : '–'}</span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <label className="relative flex-1 sm:max-w-sm">
          <span className="sr-only">Search users</span>
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">{icons.search}</span>
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, email or role…"
            className={`${fieldCls} w-full pl-10 pr-3 placeholder-gray-400`}
          />
        </label>
        <label className="sm:w-64">
          <span className="sr-only">Filter by role</span>
          <select value={filter} onChange={(e) => handleFilterChange(e.target.value)} className={`${fieldCls} w-full px-3 cursor-pointer`}>
            <option value="all">All roles ({roleCounts.all ?? 0})</option>
            {USER_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]} ({roleCounts[role] ?? 0})
              </option>
            ))}
          </select>
        </label>
      </div>

      {status === 'loading' && (
        <div className="rounded-2xl border border-gray-200 bg-white p-4 flex flex-col gap-3 shadow-card">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <div className="skeleton w-9 h-9 rounded-full" />
              <SkeletonBlock className="h-4 flex-1" />
            </div>
          ))}
        </div>
      )}
      {status === 'error' && <EmptyState title="Could not load users" description="Please try again shortly." />}
      {status === 'ready' && visible.length === 0 && (
        <EmptyState
          icon={<Icon size={36}><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></Icon>}
          title="No users match"
          description={query ? `Nothing matches “${query}”. Try a different search or role.` : 'No accounts have this role yet.'}
          action={
            (query || filter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  handleFilterChange('all');
                }}
                className={buttonClasses({ variant: 'secondary', size: 'sm' })}
              >
                Clear filters
              </button>
            )
          }
        />
      )}

      {status === 'ready' && visible.length > 0 && (
        <div className="animate-fade-in">
          <TableContainer>
            <Table className="whitespace-nowrap">
              <Thead>
                <tr>
                  <SortHeader label="User" sortKey="name" sort={sort} onSort={handleSort} />
                  <SortHeader label="Role" sortKey="role" sort={sort} onSort={handleSort} />
                  <Th>Verified</Th>
                  <SortHeader label="Joined" sortKey="createdAt" sort={sort} onSort={handleSort} />
                </tr>
              </Thead>
              <tbody>
                {pageRows.map((user) => {
                  const verified = user.role === 'superAdmin' || user.isVerified;
                  return (
                    <Tr key={user._id}>
                      <Td>
                        <div className="flex items-center gap-3">
                          <UserAvatar name={user.name || user.email} />
                          <div className="min-w-0">
                            <p className="font-medium text-gray-900 m-0 truncate">{user.name || '—'}</p>
                            <p className="text-xs text-gray-500 m-0 truncate">{user.email}</p>
                          </div>
                        </div>
                      </Td>
                      <Td>
                        <Badge tone={user.role === 'superAdmin' ? 'accent' : 'neutral'}>{roleLabel(user.role)}</Badge>
                      </Td>
                      <Td>
                        <span className={`inline-flex items-center gap-1.5 text-sm ${verified ? 'text-success' : 'text-gray-500'}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${verified ? 'bg-success' : 'bg-gray-400'}`} aria-hidden="true" />
                          {verified ? 'Verified' : 'Pending'}
                        </span>
                      </Td>
                      <Td>
                        <span className="text-gray-900">{formatDate(user.createdAt)}</span>
                        <span className="block text-xs text-gray-500">{timeAgo(user.createdAt)}</span>
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </TableContainer>

          <div className="flex flex-wrap items-center justify-between gap-3 mt-4 text-sm text-gray-500">
            <span>
              Showing <strong className="text-gray-900 font-medium">{(currentPage - 1) * PAGE_SIZE + 1}</strong>–
              <strong className="text-gray-900 font-medium">{Math.min(currentPage * PAGE_SIZE, visible.length)}</strong> of{' '}
              <strong className="text-gray-900 font-medium">{visible.length}</strong>
            </span>
            {pageCount > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage(currentPage - 1)}
                  disabled={currentPage === 1}
                  className={buttonClasses({ variant: 'secondary', size: 'sm' })}
                >
                  Previous
                </button>
                <span className="tabular-nums">
                  {currentPage} / {pageCount}
                </span>
                <button
                  type="button"
                  onClick={() => setPage(currentPage + 1)}
                  disabled={currentPage === pageCount}
                  className={buttonClasses({ variant: 'secondary', size: 'sm' })}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <UsersFlow users={status === 'ready' ? users : status === 'error' ? [] : null} activeRole={filter}
        onPickRole={(role) => {
          handleFilterChange(role);
          // The chart sits below the table: bring the filtered list into view.
          document.getElementById('users-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}
      />
    </PageContainer>
  );
}
