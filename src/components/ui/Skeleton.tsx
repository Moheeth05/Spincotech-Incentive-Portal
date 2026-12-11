export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`skeleton rounded-md ${className}`} />;
}

export function TableRowSkeleton({ columns = 4 }: { columns?: number }) {
  return (
    <tr>
      {Array.from({ length: columns }).map((_, i) => (
        <td className="px-4 py-3" key={i}>
          <SkeletonBlock className="h-4 w-full" />
        </td>
      ))}
    </tr>
  );
}
