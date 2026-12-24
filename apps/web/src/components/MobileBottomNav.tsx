'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Library, MessageSquare, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { apiRequest } from '@/lib/api';

/**
 * Clean 4-tab native Android bottom navigation bar matching the exact EdTech app layout:
 * Home | Store | Chats (with live red unread dot) | Profile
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

  // Hide on Admin Console (which has its own Admin bottom bar), distraction-free CBT exams,
  // and full-screen native WhatsApp Chat when signed in (so Android keyboard never reveals bottom tabs)
  if (
    pathname.startsWith('/admin') ||
    pathname.startsWith('/exams/') ||
    (pathname.startsWith('/chat') && Boolean(profile))
  ) {
    return null;
  }

  const isHome = pathname === '/';
  const isStore =
    pathname.startsWith('/store') ||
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
      href: '/store',
      label: 'Store',
      icon: Library,
      active: isStore,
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
      className="fixed inset-x-0 bottom-0 z-40 select-none border-t border-slate-200/90 bg-white pb-[max(0.45rem,env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-[#0B101B] md:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-4">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              href={item.href}
              className="group relative flex flex-col items-center justify-center gap-1 pb-0.5 pt-2 text-[10.5px] transition active:scale-95"
            >
              {item.active && (
                <span className="absolute top-0 h-[2.5px] w-8 rounded-b-full bg-baby-600 dark:bg-baby-400" />
              )}
              <span
                className={`relative flex h-6 w-6 items-center justify-center transition-colors ${
                  item.active
                    ? 'text-baby-600 dark:text-baby-400'
                    : 'text-slate-400 group-hover:text-slate-700 dark:text-slate-500 dark:group-hover:text-slate-200'
                }`}
              >
                <Icon className="h-[21px] w-[21px]" strokeWidth={item.active ? 2.25 : 1.75} />
                {item.badge > 0 && (
                  <span className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-[#0B101B]" />
                )}
              </span>
              <span
                className={
                  item.active
                    ? 'font-bold tracking-tight text-baby-600 dark:text-baby-400'
                    : 'font-medium text-slate-500 dark:text-slate-400'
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
