'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  Bell,
  ChevronDown,
  ExternalLink,
  Home,
  Library,
  LogOut,
  MessageSquare,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { BrandLogo } from '@/components/BrandLogo';
import { AndroidAppDownloadButton } from '@/components/AndroidAppDownloadButton';

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { profile, logout } = useAuth();
  const [dark, setDark] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const isAdminRoute = pathname.startsWith('/admin');
  // Course detail sub-pages, exams, and full-screen signed-in Chat render their own native Android AppBar on mobile
  const isNativeSubScreenMobile =
    /^\/courses\/[^/]+$/.test(pathname) ||
    pathname.startsWith('/exams/') ||
    (pathname.startsWith('/chat') && Boolean(profile));

  useEffect(() => {
    const stored = typeof window !== 'undefined' ? window.localStorage.getItem('cc_theme') : null;
    const initialDark = stored === 'dark';
    setDark(initialDark);
    document.documentElement.classList.toggle('dark', initialDark);
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    window.localStorage.setItem('cc_theme', next ? 'dark' : 'light');
  };

  // Clean 4-tab navigation matching MobileBottomNav: Home | Store | Chats | Profile
  const navItems =
    profile?.role === 'ADMIN'
      ? [{ href: '/admin', label: 'Admin', icon: ShieldCheck, match: (p: string) => p.startsWith('/admin') }]
      : [
          {
            href: '/',
            label: 'Home',
            icon: Home,
            match: (p: string) => p === '/',
          },
          {
            href: '/store',
            label: 'Store',
            icon: Library,
            match: (p: string) =>
              p.startsWith('/store') ||
              p.startsWith('/courses') ||
              p.startsWith('/notes') ||
              p.startsWith('/tests') ||
              p.startsWith('/checkout') ||
              p.startsWith('/viewer'),
          },
          {
            href: '/chat',
            label: 'Chats',
            icon: MessageSquare,
            match: (p: string) => p.startsWith('/chat'),
          },
          {
            href: profile ? '/dashboard' : '/login',
            label: 'Profile',
            icon: User,
            match: (p: string) => p.startsWith('/dashboard'),
          },
        ];

  const handleSignOut = async () => {
    setMenuOpen(false);
    await logout();
    router.push('/login');
  };

  return (
    <header
      className={`sticky top-0 z-40 select-none border-b border-slate-200/65 bg-white/90 pt-[env(safe-area-inset-top)] backdrop-blur-2xl dark:border-slate-800/75 dark:bg-[#0B101B]/90 ${
        isNativeSubScreenMobile ? 'hidden md:block' : 'block'
      }`}
    >
      <div className="mx-auto flex h-[54px] max-w-7xl items-center justify-between gap-2 px-3.5 sm:h-16 sm:gap-4 sm:px-6">
        <Link href={isAdminRoute ? '/admin' : '/'} className="group flex min-w-0 items-center gap-2.5 sm:gap-3">
          <div className="shrink-0 transition-transform duration-200 group-hover:scale-105">
            <BrandLogo size={34} />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-2">
              <span className="truncate text-[15px] font-bold tracking-tight text-slate-900 dark:text-white sm:text-base">
                ConceptCleared
              </span>
              <span className="hidden rounded-md border border-baby-200/90 bg-baby-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-baby-700 dark:border-baby-700/50 dark:bg-baby-700/20 dark:text-baby-300 sm:inline-block">
                {isAdminRoute ? 'Admin' : 'MHT-CET'}
              </span>
            </div>
          </div>
        </Link>

        {/* Desktop: Clean 3-Tab Pill Bar (Home | Chats | Profile) */}
        {!isAdminRoute && (
          <nav className="hidden items-center gap-1 rounded-2xl border border-slate-200/80 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-900/80 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = item.match(pathname);
              return (
                <Link
                  key={item.label}
                  href={item.href}
                  className={`relative flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'text-baby-700 dark:text-baby-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="navbar-active-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-xl bg-white shadow-sm dark:bg-slate-800"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5" />
                  <span className="relative z-10">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        )}

        <div className="flex items-center gap-1.5 sm:gap-2">
          {!isAdminRoute && <AndroidAppDownloadButton variant="navbar" />}
          {profile?.role === 'ADMIN' && isAdminRoute && (
            <Link
              href="/"
              title="Preview Student App"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white/90 px-2.5 text-xs font-semibold text-slate-700 transition hover:border-baby-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 sm:px-3"
            >
              <ExternalLink className="h-3.5 w-3.5 text-baby-500" />
              <span className="hidden sm:inline">Preview App</span>
            </Link>
          )}
          {profile?.role === 'STUDENT' && !isAdminRoute && (
            <Link
              href="/dashboard?tab=notifications"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('cc-dashboard-tab', { detail: 'notifications' }));
                }
              }}
              aria-label="Notifications"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/90 text-slate-600 transition hover:border-baby-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            >
              <Bell className="h-4 w-4" />
            </Link>
          )}

          <button
            type="button"
            suppressHydrationWarning
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white/90 text-slate-600 transition hover:border-baby-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {profile ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white py-1 pl-1.5 pr-2 text-xs font-medium text-slate-800 shadow-2xs transition hover:border-baby-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 sm:pr-2.5"
              >
                {profile.avatar_url ? (
                  <img
                    src={profile.avatar_url}
                    alt={profile.full_name}
                    className="h-7 w-7 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-baby-400 to-baby-600 text-[11px] font-bold text-white">
                    {profile.full_name.charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="hidden max-w-[110px] truncate sm:inline">{profile.full_name}</span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
                    <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {profile.full_name}
                      </p>
                      <p className="truncate text-xs text-slate-500">{profile.email}</p>
                    </div>
                    <div className="p-1.5">
                      {profile.role === 'ADMIN' ? (
                        <>
                          <Link
                            href="/admin"
                            onClick={() => setMenuOpen(false)}
                            className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <ShieldCheck className="h-4 w-4 text-baby-500" />
                            Admin Console
                          </Link>
                          <Link
                            href="/"
                            onClick={() => setMenuOpen(false)}
                            className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <ExternalLink className="h-4 w-4 text-slate-400" />
                            Preview Student App
                          </Link>
                        </>
                      ) : (
                        <>
                          <Link
                            href="/store"
                            onClick={() => setMenuOpen(false)}
                            className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Library className="h-4 w-4 text-sky-500" />
                            Store (Courses, PDFs &amp; Tests)
                          </Link>
                          <Link
                            href="/dashboard"
                            onClick={() => setMenuOpen(false)}
                            className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <User className="h-4 w-4 text-baby-500" />
                            Profile &amp; Progress
                          </Link>
                          <Link
                            href="/chat"
                            onClick={() => setMenuOpen(false)}
                            className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <MessageSquare className="h-4 w-4 text-emerald-500" />
                            Mentor &amp; Admin Chat
                          </Link>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleSignOut()}
                        className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <LogOut className="h-4 w-4" />
                        Sign out
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            <Link
              href="/login"
              className="whitespace-nowrap rounded-xl bg-baby-500 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-baby-600"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
