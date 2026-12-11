import { Suspense } from 'react';
import UsersClient from './users-client';

function UsersSkeleton() {
  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="skeleton h-9 w-32 rounded-md mb-6" />
      <div className="flex flex-col gap-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <div className="skeleton h-10 w-full rounded-md" key={i} />
        ))}
      </div>
    </div>
  );
}

export default function UsersPage() {
  return (
    <Suspense fallback={<UsersSkeleton />}>
      <UsersClient />
    </Suspense>
  );
}
