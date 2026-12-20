'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  ChevronDown,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  Trophy,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { BrandLogo } from '@/components/BrandLogo';

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { profile, logout } = useAuth();
  const [dark, setDark] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved = window.localStorage.getItem('cc_theme');
    const isDark = saved === 'dark';
    setDark(isDark);
    document.documentElement.classList.toggle('dark', isDark);
  }, []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    window.localStorage.setItem('cc_theme', next ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', next);
  };

  const isAdminRoute = pathname.startsWith('/admin');

  const navItems = [
    { href: '/courses', label: 'Courses', icon: GraduationCap },
    { href: '/notes', label: 'Notes', icon: BookOpen },
    { href: '/tests', label: 'CBT Tests', icon: Trophy },
    ...(profile?.role === 'STUDENT' ? [{ href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard }] : []),
    ...(profile?.role === 'ADMIN' ? [{ href: '/admin', label: 'Admin', icon: ShieldCheck }] : []),
  ];

  const handleSignOut = async () => {
    setMenuOpen(false);
    await logout();
    router.push('/login');
  };

  return (
    <header className="sticky top-0 z-40 select-none border-b border-slate-200/75 bg-white/85 pt-[env(safe-area-inset-top)] backdrop-blur-2xl dark:border-slate-800/80 dark:bg-slate-950/85">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-4 sm:px-6">
        <Link href="/" className="group flex min-w-0 items-center gap-2.5 sm:gap-3">
          <div className="shrink-0 transition-transform duration-200 group-hover:scale-105">
            <BrandLogo size={34} />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="flex items-center gap-2">
              <span className="truncate text-[15px] font-bold tracking-tight text-slate-900 dark:text-white sm:text-base">
                ConceptCleared
              </span>
              <span className="hidden rounded-md border border-baby-200/90 bg-baby-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-baby-700 dark:border-baby-700/50 dark:bg-baby-700/20 dark:text-baby-300 sm:inline-block">
                {isAdminRoute ? 'Admin Console' : 'MHT-CET'}
              </span>
            </div>
            <div className="hidden text-[11px] text-slate-500 dark:text-slate-400 sm:block">
              {isAdminRoute ? 'Operations, Content & Payments' : 'MHT-CET Learning & CBT Engine'}
            </div>
          </div>
        </Link>

        {!isAdminRoute && (
          <nav className="hidden items-center gap-1 rounded-2xl border border-slate-200/80 bg-slate-100/70 p-1 dark:border-slate-800 dark:bg-slate-900/80 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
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

        <div className="flex items-center gap-2">
          <button
            type="button"
            suppressHydrationWarning
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="rounded-xl border border-slate-200 bg-white/90 p-2 text-slate-600 transition hover:border-baby-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {profile ? (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="flex items-center gap-2 rounded-xl border border-baby-200/90 bg-baby-50/70 px-2.5 py-1.5 text-xs font-semibold text-baby-700 transition hover:bg-baby-100/70 dark:border-slate-700 dark:bg-slate-900 dark:text-baby-300 dark:hover:bg-slate-800"
              >
                {profile.avatar_url ? (
                  <img
                    src={profile.avatar_url}
                    alt={profile.full_name}
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-baby-400 to-baby-600 text-[11px] font-bold text-white">
                    {profile.full_name.charAt(0).toUpperCase()}
                  </span>
                )}
                <span className="hidden max-w-[120px] truncate sm:inline">{profile.full_name}</span>
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
              </button>

              <AnimatePresence>
                {menuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.97 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="absolute right-0 mt-2 w-60 overflow-hidden rounded-2xl border border-slate-200/90 bg-white/95 p-1.5 shadow-xl backdrop-blur-2xl dark:border-slate-800 dark:bg-slate-900/95"
                  >
                    <div className="border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-slate-900 dark:text-white">
                          {profile.full_name}
                        </span>
                        <span className="rounded-md bg-baby-100 px-1.5 py-0.5 text-[10px] font-semibold text-baby-700 dark:bg-baby-700/30 dark:text-baby-300">
                          {profile.role}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {profile.email}
                      </div>
                    </div>

                    <div className="mt-1 space-y-0.5">
                      {profile.role === 'ADMIN' && isAdminRoute ? (
                        <Link
                          href="/"
                          onClick={() => setMenuOpen(false)}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <GraduationCap className="h-4 w-4 text-baby-500" />
                          Preview Live Site
                        </Link>
                      ) : (
                        <Link
                          href={profile.role === 'ADMIN' ? '/admin' : '/dashboard'}
                          onClick={() => setMenuOpen(false)}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          {profile.role === 'ADMIN' ? (
                            <>
                              <ShieldCheck className="h-4 w-4 text-baby-500" />
                              Admin Console
                            </>
                          ) : (
                            <>
                              <LayoutDashboard className="h-4 w-4 text-baby-500" />
                              Profile &amp; Dashboard
                            </>
                          )}
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleSignOut()}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <LogOut className="h-4 w-4" />
                        Sign out
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <Link
                href="/login"
                className="hidden whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-900 sm:inline-flex"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="inline-flex whitespace-nowrap rounded-xl bg-gradient-to-r from-baby-500 to-baby-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:opacity-95 sm:py-1.5"
              >
                Get Started
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
