// Initial-letter avatar used across the dashboard (sidebar, menus, user lists).
export default function UserAvatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const dims = size === 'sm' ? 'w-8 h-8 text-sm' : size === 'lg' ? 'w-11 h-11 text-lg' : 'w-9 h-9 text-[15px]';
  return (
    <span
      className={`inline-flex items-center justify-center ${dims} rounded-full bg-gradient-to-br from-orange-500 to-orange-600 text-white font-semibold shrink-0`}
      aria-hidden="true"
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}
