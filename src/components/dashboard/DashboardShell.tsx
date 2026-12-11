'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { roleLabel } from '@/lib/roles';
import ThemeToggle, { useTheme } from '@/components/ThemeToggle';
import UserAvatar from '@/components/ui/UserAvatar';
import CommandPalette, { useCommandPaletteShortcut, type Command } from './CommandPalette';
import { breadcrumbsFor, flattenNav, icons, isGroup, navForRole, type NavGroup, type NavSection } from './nav';

export const SIDEBAR_STORAGE_KEY = 'sidebar';

// Collapsed/expanded desktop sidebar lives on <html data-sidebar> (set before paint in app/layout.tsx),
// so the CSS variant `sidebar-collapsed:` can size it without a layout jump on load.
function subscribeSidebar(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-sidebar'] });
  return () => observer.disconnect();
}

function useSidebarCollapsed() {
  const collapsed = useSyncExternalStore(
    subscribeSidebar,
    () => document.documentElement.getAttribute('data-sidebar') === 'collapsed',
    () => false
  );
  const toggle = useCallback(() => {
    const next = document.documentElement.getAttribute('data-sidebar') === 'collapsed' ? 'expanded' : 'collapsed';
    document.documentElement.setAttribute('data-sidebar', next);
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, next);
    } catch {
      // Storage unavailable: the choice still applies until the next full load.
    }
  }, []);
  return { collapsed, toggle };
}

function useIsActive() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  return (href: string) => {
    const [path, query] = href.split('?');
    if (path === '/dashboard') return pathname === '/dashboard';
    const pathMatches = pathname === path || pathname.startsWith(`${path}/`);
    if (!pathMatches) return false;
    const role = searchParams.get('role');
    if (query) return `role=${role}` === query;
    // "All Users" shouldn't light up while a role filter is applied.
    return path !== '/dashboard/users' || !role;
  };
}

const linkBase =
  'group/link relative flex items-center gap-3 rounded-xl text-sm font-medium no-underline transition-all duration-200 lg:sidebar-collapsed:justify-center';
const linkIdle = 'text-gray-600 hover:bg-gray-100 hover:text-gray-900';
const linkActive = 'bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200';

function NavLink({
  href,
  icon,
  label,
  active,
  onNavigate,
  nested = false,
}: {
  href: string;
  icon: ReactNode;
  label: string;
  active: boolean;
  onNavigate: () => void;
  nested?: boolean;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      title={label}
      aria-current={active ? 'page' : undefined}
      className={`${linkBase} ${nested ? 'px-3 py-2' : 'px-3 py-2.5'} ${active ? linkActive : linkIdle}`}
    >
      <span
        className={`${nested ? 'hidden lg:sidebar-collapsed:inline-flex' : 'inline-flex'} ${
          active ? 'text-orange-600' : 'text-gray-400 group-hover/link:text-gray-600'
        } transition-colors`}
      >
        {icon}
      </span>
      <span className="truncate lg:sidebar-collapsed:hidden">{label}</span>
    </Link>
  );
}

function SidebarGroup({ item, isActive, onNavigate }: { item: NavGroup; isActive: (href: string) => boolean; onNavigate: () => void }) {
  const hasActiveChild = item.children.some((child) => isActive(child.href));
  const [open, setOpen] = useState(true);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium bg-transparent border-0 cursor-pointer text-left transition-colors lg:sidebar-collapsed:hidden ${
          hasActiveChild ? 'text-gray-900' : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
        }`}
      >
        <span className={hasActiveChild ? 'text-orange-600' : 'text-gray-400'}>{item.icon}</span>
        <span className="flex-1">{item.label}</span>
        <span className={`text-gray-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}>{icons.chevronDown}</span>
      </button>
      {/* grid-rows 0fr -> 1fr animates the height smoothly; the collapsed rail always shows the children as icons. */}
      <div className={`grid transition-[grid-template-rows] duration-300 ease-out lg:sidebar-collapsed:grid-rows-[1fr] ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="overflow-hidden">
          <div className="flex flex-col gap-0.5 mt-0.5 ml-[21px] pl-3 border-l border-gray-200 lg:sidebar-collapsed:m-0 lg:sidebar-collapsed:p-0 lg:sidebar-collapsed:border-0 lg:sidebar-collapsed:gap-1">
            {item.children.map((child) => (
              <NavLink key={child.href} {...child} active={isActive(child.href)} onNavigate={onNavigate} nested />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function SidebarNav({ sections, onNavigate }: { sections: NavSection[]; onNavigate: () => void }) {
  const isActive = useIsActive();
  return (
    <nav className="flex flex-col gap-6 lg:sidebar-collapsed:gap-3">
      {sections.map((section, i) => (
        <div key={section.title} className="flex flex-col gap-0.5 lg:sidebar-collapsed:gap-1">
          <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400 m-0 lg:sidebar-collapsed:hidden">{section.title}</p>
          {i > 0 && <div className="hidden lg:sidebar-collapsed:block h-px bg-gray-200 mx-2 mb-2" aria-hidden="true" />}
          {section.items.map((item) =>
            isGroup(item) ? (
              <SidebarGroup key={item.label} item={item} isActive={isActive} onNavigate={onNavigate} />
            ) : (
              <NavLink key={item.href} {...item} active={isActive(item.href)} onNavigate={onNavigate} />
            )
          )}
        </div>
      ))}
    </nav>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return <span className="skeleton w-9 h-9 rounded-full" aria-hidden="true" />;

  const displayName = user.name || user.email;

  async function handleLogout() {
    setOpen(false);
    await logout();
    router.push('/login');
  }

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Account menu"
        className="flex items-center gap-2.5 bg-transparent border-0 cursor-pointer text-left p-1 md:pr-2 rounded-full hover:bg-gray-100 transition-colors"
      >
        <UserAvatar name={displayName} />
        <span className="hidden md:flex flex-col leading-tight">
          <span className="font-semibold text-sm text-gray-900 max-w-[160px] truncate">{displayName}</span>
          <span className="text-xs text-gray-500">{roleLabel(user.role)}</span>
        </span>
        <span className={`hidden md:inline-flex text-gray-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}>{icons.chevronDown}</span>
      </button>

      {open && (
        <div role="menu" className="absolute right-0 top-full mt-2 w-64 bg-white rounded-2xl border border-gray-200 shadow-lifted p-1.5 z-50 animate-pop-in origin-top-right text-left">
          <div className="flex items-center gap-3 px-3 py-2.5 mb-1 border-b border-gray-100">
            <UserAvatar name={displayName} />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-900! truncate m-0">{displayName}</p>
              <p className="text-xs text-gray-500 truncate m-0">{user.email}</p>
            </div>
          </div>
          <Link
            href="/dashboard/profile"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-gray-700 no-underline hover:bg-gray-100 transition-colors"
          >
            <span className="text-gray-400">{icons.user}</span>
            My Profile
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={handleLogout}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-danger bg-transparent border-0 cursor-pointer text-left hover:bg-danger-subtle transition-colors"
          >
            {icons.logout}
            Log Out
          </button>
        </div>
      )}
    </div>
  );
}

function Breadcrumbs() {
  const pathname = usePathname();
  const crumbs = breadcrumbsFor(pathname);
  return (
    <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-sm min-w-0">
      {crumbs.map((c, i) => (
        <span key={c.label} className="flex items-center gap-1.5 min-w-0">
          {i > 0 && <span className="text-gray-300">{icons.chevronRight}</span>}
          {c.href ? (
            <Link href={c.href} className="text-gray-500 no-underline hover:text-gray-900 transition-colors truncate">
              {c.label}
            </Link>
          ) : (
            <span className="font-semibold text-gray-900 truncate" aria-current="page">
              {c.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}

export default function DashboardShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { collapsed, toggle: toggleCollapsed } = useSidebarCollapsed();
  const { toggle: toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const sections = useMemo(() => navForRole(user?.role), [user?.role]);

  useCommandPaletteShortcut(setPaletteOpen);

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMobileOpen(false);
  }, [pathname]);

  const commands = useMemo<Command[]>(() => {
    const pages: Command[] = flattenNav(sections).map((leaf) => ({
      id: `go:${leaf.href}`,
      label: leaf.label,
      group: 'Pages',
      icon: leaf.icon,
      run: () => router.push(leaf.href),
    }));
    return [
      ...pages,
      { id: 'theme', label: 'Toggle light / dark mode', group: 'Actions', icon: icons.theme, run: toggleTheme },
      { id: 'sidebar', label: 'Collapse / expand sidebar', group: 'Actions', icon: icons.sidebar, hint: 'Desktop', run: toggleCollapsed },
      {
        id: 'logout',
        label: 'Log out',
        group: 'Actions',
        icon: icons.logout,
        run: () => {
          logout().then(() => router.push('/login'));
        },
      },
    ];
  }, [sections, router, toggleTheme, toggleCollapsed, logout]);

  const displayName = user ? user.name || user.email : '';

  return (
    <div className="fixed inset-0 z-40 flex bg-gray-50 text-left">
      {/* Mobile drawer backdrop */}
      <div
        className={`lg:hidden fixed inset-0 z-40 bg-gray-950/40 backdrop-blur-[2px] transition-opacity duration-300 ${
          mobileOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={() => setMobileOpen(false)}
        aria-hidden="true"
      />

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 flex flex-col w-[264px] lg:sidebar-collapsed:w-[76px] shrink-0 bg-white border-r border-gray-200 transition-[width,transform] duration-300 ease-out lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0 shadow-lifted' : '-translate-x-full'
        }`}
      >
        <div className="h-16 shrink-0 flex items-center gap-3 px-4 border-b border-gray-200 lg:sidebar-collapsed:justify-center lg:sidebar-collapsed:px-0">
          <Link href="/dashboard" className="flex items-center justify-center w-10 h-10 rounded-xl bg-[#fff] border border-gray-200 shadow-card shrink-0" title="Dashboard">
            <img src="/logo.png" alt="Spinco" className="h-7 w-auto" />
          </Link>
          <div className="min-w-0 leading-tight lg:sidebar-collapsed:hidden">
            <p className="font-bold text-[15px] text-gray-900! m-0 truncate">Spinco</p>
            <p className="text-xs text-gray-500 m-0 truncate">Incentive Portal</p>
          </div>
          <button
            type="button"
            className="lg:hidden ml-auto inline-flex items-center justify-center w-9 h-9 bg-transparent border-0 text-gray-500 cursor-pointer rounded-lg hover:bg-gray-100"
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
          >
            {icons.close}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-5 lg:sidebar-collapsed:px-3">
          <Suspense fallback={null}>
            <SidebarNav sections={sections} onNavigate={() => setMobileOpen(false)} />
          </Suspense>
        </div>

        {user && (
          <div className="shrink-0 border-t border-gray-200 p-3">
            <Link
              href="/dashboard/profile"
              title={displayName}
              className="flex items-center gap-3 p-2 rounded-xl no-underline hover:bg-gray-100 transition-colors lg:sidebar-collapsed:justify-center lg:sidebar-collapsed:p-1"
            >
              <UserAvatar name={displayName} />
              <span className="min-w-0 leading-tight lg:sidebar-collapsed:hidden">
                <span className="block text-sm font-semibold text-gray-900 truncate">{displayName}</span>
                <span className="block text-xs text-gray-500 truncate">{roleLabel(user.role)}</span>
              </span>
            </Link>
          </div>
        )}
      </aside>

      <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden">
        <header className="sticky top-0 z-30 h-16 flex items-center gap-2 sm:gap-3 px-4 sm:px-6 bg-white/75 backdrop-blur-xl border-b border-gray-200">
          <button
            type="button"
            className="lg:hidden inline-flex items-center justify-center w-9 h-9 bg-transparent border-0 text-gray-600 cursor-pointer rounded-lg hover:bg-gray-100"
            aria-label="Open menu"
            onClick={() => setMobileOpen(true)}
          >
            {icons.menu}
          </button>
          <button
            type="button"
            className="hidden lg:inline-flex items-center justify-center w-9 h-9 bg-transparent border-0 text-gray-500 cursor-pointer rounded-lg hover:bg-gray-100 hover:text-gray-900 transition-colors"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={toggleCollapsed}
          >
            {icons.sidebar}
          </button>
          <span className="hidden lg:block w-px h-5 bg-gray-200" aria-hidden="true" />
          <Breadcrumbs />

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Search (Ctrl+K)"
              className="flex items-center gap-2 h-9 px-2.5 md:pl-3 md:pr-2 md:w-56 rounded-xl border border-gray-200 bg-gray-50 text-gray-500 text-sm cursor-pointer hover:border-gray-300 hover:text-gray-700 transition-colors"
            >
              {icons.search}
              <span className="hidden md:inline flex-1 text-left">Search…</span>
              <kbd className="hidden md:inline-flex text-[11px] font-medium font-sans text-gray-500 bg-white border border-gray-200 rounded-md px-1.5 py-0.5">Ctrl K</kbd>
            </button>
            <ThemeToggle className="bg-transparent text-gray-500 hover:bg-gray-100 hover:text-gray-900" />
            <UserMenu />
          </div>
        </header>

        <main key={pathname} className="animate-page">
          {children}
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
    </div>
  );
}
