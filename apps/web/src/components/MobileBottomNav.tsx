'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, MessageSquare, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { apiRequest } from '@/lib/api';

/**
 * Clean 3-tab native Android bottom navigation bar: Home, Chats (with live unread dot), and Profile.
 */
export function MobileBottomNav() {
  const pathname = usePathname();
  const { profile } = useAuth();
  const [chatUnread, setChatUnread] = useState(0);

  useEffect(() => {
    if (!profile || profile.role !== 'STUDENT') {
      setChatUnread(0);
      return;
    }

    const fetchUnread = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void apiRequest<{ unreadCount: number }>('/chat/unread-count', { auth: true })
        .then((res) => setChatUnread(res.data.unreadCount))
        .catch(() => undefined);
    };

    fetchUnread();
    const id = window.setInterval(fetchUnread, 25_000);
    return () => window.clearInterval(id);
  }, [profile, pathname]);

  // Hide on Admin Console (which has its own Admin bottom bar) and distraction-free CBT exams
  if (pathname.startsWith('/admin') || pathname.startsWith('/exams/')) {
    return null;
  }

  const isHome =
    pathname === '/' ||
    pathname.startsWith('/courses') ||
    pathname.startsWith('/notes') ||
    pathname.startsWith('/tests') ||
    pathname.startsWith('/checkout') ||
    pathname.startsWith('/viewer');

  const isChats = pathname.startsWith('/chat');
  const isProfile =
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/register');

  const items = [
    {
      href: '/',
      label: 'Home',
      icon: Home,
      active: isHome,
      badge: 0,
    },
    {
      href: '/chat',
      label: 'Chats',
      icon: MessageSquare,
      active: isChats,
      badge: chatUnread,
    },
    profile?.role === 'ADMIN'
      ? {
          href: '/admin',
          label: 'Admin',
          icon: ShieldCheck,
          active: false,
          badge: 0,
        }
      : {
          href: profile ? '/dashboard' : '/login',
          label: 'Profile',
          icon: User,
          active: isProfile,
          badge: 0,
        },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 select-none border-t border-slate-200/85 bg-white/95 px-3 pb-[max(0.45rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.08)] backdrop-blur-xl dark:border-slate-800/90 dark:bg-slate-950/95 md:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-3">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              href={item.href}
              className="group flex flex-col items-center justify-center gap-0.5 py-0.5 text-[11px] font-semibold transition active:scale-95"
            >
              <span
                className={`relative flex h-7 w-14 items-center justify-center rounded-full transition-colors ${
                  item.active
                    ? 'bg-baby-100 text-baby-700 dark:bg-baby-600/25 dark:text-baby-300'
                    : 'text-slate-500 group-hover:text-slate-800 dark:text-slate-400 dark:group-hover:text-slate-200'
                }`}
              >
                <Icon className="h-[19px] w-[19px]" />
                {item.badge > 0 && (
                  <span className="absolute right-2.5 top-0.5 flex h-2.5 w-2.5 items-center justify-center rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-950" />
                )}
              </span>
              <span
                className={
                  item.active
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
