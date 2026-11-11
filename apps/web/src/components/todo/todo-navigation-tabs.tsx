'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Sun, Folder, CalendarClock, CheckCircle2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export function TodoNavigationTabs() {
  const pathname = usePathname();

  const tabs = [
    {
      name: 'My Day',
      href: '/todo/my-day',
      icon: Sun,
      isActive: pathname === '/todo/my-day',
    },
    {
      name: 'All Lists',
      href: '/todo',
      icon: Folder,
      isActive: pathname === '/todo' || (pathname.startsWith('/todo/') && !['/todo/my-day', '/todo/upcoming', '/todo/completed'].includes(pathname)),
    },
    {
      name: 'Upcoming',
      href: '/todo/upcoming',
      icon: CalendarClock,
      isActive: pathname === '/todo/upcoming',
    },
    {
      name: 'Completed',
      href: '/todo/completed',
      icon: CheckCircle2,
      isActive: pathname === '/todo/completed',
    },
  ];

  return (
    <div className="flex items-center gap-1.5 p-1 bg-muted/50 rounded-xl border border-border w-fit mb-6 overflow-x-auto max-w-full">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        return (
          <Link
            key={tab.name}
            href={tab.href}
            prefetch={true}
            className={cn(
              'flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 whitespace-nowrap',
              tab.isActive
                ? 'bg-background text-foreground shadow-xs font-semibold'
                : 'text-muted-foreground hover:text-foreground hover:bg-background/50'
            )}
          >
            <Icon className={cn('h-3.5 w-3.5', tab.isActive ? 'text-primary' : 'text-muted-foreground')} />
            <span>{tab.name}</span>
          </Link>
        );
      })}
    </div>
  );
}
