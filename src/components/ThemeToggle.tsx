'use client';

import { useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';

export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'theme';

// Runs in <head> before first paint (see app/layout.tsx): a saved theme wins, otherwise follow the OS setting.
// It also restores the collapsed dashboard sidebar (key "sidebar", see DashboardShell) so it doesn't jump on load.
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark"){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.setAttribute("data-theme",t);if(localStorage.getItem("sidebar")==="collapsed")document.documentElement.setAttribute("data-sidebar","collapsed")}catch(e){}})()`;

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

function getTheme(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}

export function useTheme() {
  // The server can't know the theme, so it renders as light; the client snapshot takes over after hydration.
  const theme = useSyncExternalStore(subscribe, getTheme, () => 'light' as Theme);

  function setTheme(next: Theme) {
    const root = document.documentElement;
    // Cross-fade colours for the switch only (see .theme-transition in globals.css), then drop it so
    // ordinary hovers keep their own timing.
    root.classList.add('theme-transition');
    window.setTimeout(() => root.classList.remove('theme-transition'), 350);
    root.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage can be unavailable (private mode); the theme still applies for this page view.
    }
  }

  return { theme, setTheme, toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}

const SunIcon = (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
  </svg>
);

const MoonIcon = (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" />
  </svg>
);

export default function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, toggle } = useTheme();
  const label = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center w-10 h-10 rounded-full border-0 cursor-pointer transition-colors ${className}`}
    >
      {theme === 'dark' ? SunIcon : MoonIcon}
    </button>
  );
}

// Pages outside the dashboard have no header, so they get a floating button instead.
// The dashboard puts the toggle in its own header (see DashboardShell).
export function FloatingThemeToggle() {
  const pathname = usePathname();
  if (pathname?.startsWith('/dashboard')) return null;
  return (
    <ThemeToggle className="fixed bottom-5 right-5 z-50 bg-white text-gray-700 border! border-solid! border-gray-200! shadow-elevated hover:text-orange-600" />
  );
}
