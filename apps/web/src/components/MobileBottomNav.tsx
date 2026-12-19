'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BookOpen, GraduationCap, Home, LayoutDashboard, ShieldCheck, Trophy } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';

/**
 * Native-app style bottom navigation bar for mobile browsers & Capacitor Android APK.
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
      : { href: profile ? '/dashboard' : '/login', label: profile ? 'Dashboard' : 'Sign in', icon: LayoutDashboard, exact: false },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/90 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-xl dark:border-slate-800/90 dark:bg-slate-950/90 md:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition ${
                active
                  ? 'bg-baby-50 text-baby-600 dark:bg-baby-600/20 dark:text-baby-300'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
