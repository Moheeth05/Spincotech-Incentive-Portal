import type { ReactNode } from 'react';
import type { UserRole } from '@/lib/roles';

// Navigation shared by the sidebar, the breadcrumbs and the Ctrl+K command palette.

export function Icon({ children, size = 20, className = '' }: { children: ReactNode; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {children}
    </svg>
  );
}

export const icons = {
  home: <Icon><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9.5Z" /></Icon>,
  users: <Icon><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></Icon>,
  userPlus: <Icon><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6M22 11h-6" /></Icon>,
  customers: <Icon><path d="M3 21h18M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6M9 10h.01M15 10h.01" /></Icon>,
  user: <Icon><path d="M20 21a8 8 0 0 0-16 0" /><circle cx="12" cy="7" r="4" /></Icon>,
  logout: <Icon><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></Icon>,
  search: <Icon><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></Icon>,
  chevronDown: <Icon size={16}><path d="m6 9 6 6 6-6" /></Icon>,
  chevronRight: <Icon size={14}><path d="m9 18 6-6-6-6" /></Icon>,
  sidebar: <Icon><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 3v18" /></Icon>,
  menu: <Icon size={22}><path d="M3 6h18M3 12h18M3 18h18" /></Icon>,
  close: <Icon size={22}><path d="M18 6 6 18M6 6l12 12" /></Icon>,
  theme: <Icon><circle cx="12" cy="12" r="9" /><path d="M12 3v18a9 9 0 0 0 0-18Z" fill="currentColor" /></Icon>,
};

export interface NavLeaf {
  label: string;
  href: string;
  icon: ReactNode;
}

export interface NavGroup {
  label: string;
  icon: ReactNode;
  children: NavLeaf[];
}

export type NavItem = NavLeaf | NavGroup;

export interface NavSection {
  title: string;
  items: NavItem[];
}

export function isGroup(item: NavItem): item is NavGroup {
  return 'children' in item;
}

const HOME: NavLeaf = { label: 'Dashboard', href: '/dashboard', icon: icons.home };
const PROFILE: NavLeaf = { label: 'My Profile', href: '/dashboard/profile', icon: icons.user };

const USERS_GROUP: NavGroup = {
  label: 'Users',
  icon: icons.users,
  children: [
    { label: 'All Users', href: '/dashboard/users', icon: icons.users },
    { label: 'Customers', href: '/dashboard/users?role=customer', icon: icons.customers },
    { label: 'Create User', href: '/dashboard/create-user', icon: icons.userPlus },
  ],
};

// Only superAdmins get the management pages (enforced again in proxy.ts and the API routes).
export function navForRole(role: UserRole | undefined): NavSection[] {
  if (role === 'superAdmin') {
    return [
      { title: 'Overview', items: [HOME] },
      { title: 'Management', items: [USERS_GROUP] },
      { title: 'Account', items: [PROFILE] },
    ];
  }
  return [
    { title: 'Overview', items: [HOME] },
    { title: 'Account', items: [PROFILE] },
  ];
}

export function flattenNav(sections: NavSection[]): NavLeaf[] {
  return sections.flatMap((s) => s.items.flatMap((item) => (isGroup(item) ? item.children : [item])));
}

// Breadcrumb trail for the current path. Unknown paths fall back to just "Dashboard".
const CRUMBS: Record<string, { label: string; href?: string }[]> = {
  '/dashboard': [{ label: 'Dashboard' }],
  '/dashboard/users': [{ label: 'Dashboard', href: '/dashboard' }, { label: 'Users' }],
  '/dashboard/create-user': [
    { label: 'Dashboard', href: '/dashboard' },
    { label: 'Users', href: '/dashboard/users' },
    { label: 'Create User' },
  ],
  '/dashboard/profile': [{ label: 'Dashboard', href: '/dashboard' }, { label: 'My Profile' }],
};

export function breadcrumbsFor(pathname: string) {
  return CRUMBS[pathname] ?? [{ label: 'Dashboard', href: '/dashboard' }];
}
