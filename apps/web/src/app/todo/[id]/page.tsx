'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function TodoListDetailRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace('/grocery-list');
  }, [router]);

  return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <p className="text-sm text-muted-foreground animate-pulse">Redirecting to Grocery List...</p>
    </div>
  );
}
