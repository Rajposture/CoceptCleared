'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen, GraduationCap, Home, LayoutDashboard, ShieldCheck, Trophy } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

/**
 * Material-3 native Android bottom navigation bar for mobile browsers & Capacitor Android APK.
 */
export function MobileBottomNav() {
  const pathname = usePathname();
  const { profile } = useAuth();

  if (pathname.startsWith('/admin')) {
    return null;
  }

  const items = [
    { href: '/', label: 'Home', icon: Home, exact: true },
    { href: '/courses', label: 'Courses', icon: GraduationCap, exact: false },
    { href: '/notes', label: 'Notes', icon: BookOpen, exact: false },
    { href: '/tests', label: 'Tests', icon: Trophy, exact: false },
    profile?.role === 'ADMIN'
      ? { href: '/admin', label: 'Admin', icon: ShieldCheck, exact: false }
      : {
          href: profile ? '/dashboard' : '/login',
          label: profile ? 'Me' : 'Sign in',
          icon: LayoutDashboard,
          exact: false,
        },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 select-none border-t border-slate-200/80 bg-white/95 px-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.08)] backdrop-blur-xl dark:border-slate-800/90 dark:bg-slate-950/95 md:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className="group flex flex-col items-center justify-center gap-0.5 py-0.5 text-[10px] font-semibold transition active:scale-95"
            >
              <span
                className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                  active
                    ? 'bg-baby-100 text-baby-700 dark:bg-baby-600/25 dark:text-baby-300'
                    : 'text-slate-500 group-hover:text-slate-800 dark:text-slate-400 dark:group-hover:text-slate-200'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" />
              </span>
              <span
                className={
                  active
                    ? 'font-bold text-baby-700 dark:text-baby-300'
                    : 'text-slate-500 dark:text-slate-400'
                }
              >
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
