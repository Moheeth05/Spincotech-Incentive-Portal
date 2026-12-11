import type { HTMLAttributes } from 'react';

export default function Card({ className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`bg-white border border-gray-200 rounded-2xl shadow-card ${className}`} {...props} />;
}

// Card with a title row — the standard dashboard panel.
export function Panel({
  title,
  description,
  action,
  className = '',
  bodyClassName = '',
  children,
  style,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <Card className={`flex flex-col ${className}`} style={style}>
      <div className="flex items-start justify-between gap-3 px-5 pt-5">
        <div className="min-w-0">
          <h2 className="text-[15px]! font-semibold text-gray-900! m-0! tracking-normal!">{title}</h2>
          {description && <p className="text-xs text-gray-500 mt-0.5 mb-0">{description}</p>}
        </div>
        {action}
      </div>
      <div className={`p-5 pt-4 flex-1 ${bodyClassName}`}>{children}</div>
    </Card>
  );
}
