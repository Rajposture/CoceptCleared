'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ChevronRight, GraduationCap, Search } from 'lucide-react';
import { cachedApiRequest } from '@/lib/api';
import { MediaThumbnail } from '@/components/MediaThumbnail';

interface Course {
  id: string;
  title: string;
  subtitle: string | null;
  thumbnail_url?: string | null;
  is_free: boolean;
  academic_programmes?: { name: string; class_level: string } | null;
  products?: { id: string; price_inr: number; mrp_inr: number } | null;
}

export default function CoursesPage() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const query = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
    cachedApiRequest<Course[]>(`/courses${query}`, {
      ttlMs: 120_000,
      onRevalidate: (fresh) => setCourses(fresh.data as Course[]),
    })
      .then((res) => setCourses(res.data))
      .catch(() => setCourses([]))
      .finally(() => setLoading(false));
  }, [search]);

  return (
    <div className="mx-auto max-w-5xl space-y-4 sm:space-y-6">
      {/* Native Mobile Sub-Screen Header */}
      <div className="flex items-center justify-between gap-2 md:hidden">
        <div className="flex items-center gap-2">
          <Link
            href="/store"
            aria-label="Back to Store"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 bg-white text-slate-700 shadow-2xs active:scale-95 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              MHT-CET Courses
            </h1>
            <p className="text-[11px] text-slate-500">PCM &amp; PCB structured batches</p>
          </div>
        </div>
        <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-bold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
          {courses.length} Batch{courses.length === 1 ? '' : 'es'}
        </span>
      </div>

      {/* Desktop Header + Search */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="hidden md:block">
          <h1 className="text-2xl font-bold">MHT-CET Courses</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            HSC-aligned video lectures, chapter PDFs, and CBT mock tests (PCM &amp; PCB).
          </p>
        </div>
        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search courses..."
            className="w-full rounded-2xl border border-slate-200/90 bg-white py-2.5 pl-10 pr-3.5 text-sm shadow-2xs outline-none focus:border-sky-400 dark:border-slate-800 dark:bg-slate-900"
          />
        </div>
      </div>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-60 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
          ))}
        </div>
      ) : courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
          No published courses found.
        </div>
      ) : (
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <Link
              key={course.id}
              href={`/courses/${course.id}`}
              className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs transition active:scale-[0.99] hover:border-sky-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="relative aspect-video w-full overflow-hidden bg-slate-900">
                <MediaThumbnail
                  src={course.thumbnail_url}
                  alt={course.title}
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  fallback={
                    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-950 via-sky-950 to-blue-900 p-4 text-center text-white">
                      <GraduationCap className="h-8 w-8 text-sky-300" />
                      <span className="mt-1.5 text-[10px] font-extrabold uppercase tracking-widest text-sky-200">
                        {course.academic_programmes?.name || 'MHT-CET BATCH'}
                      </span>
                    </div>
                  }
                />
                <span className="absolute right-2.5 top-2.5 rounded-full bg-slate-950/80 px-2.5 py-0.5 text-xs font-bold text-white backdrop-blur-sm">
                  {course.is_free ? 'Free' : `₹${course.products?.price_inr ?? 0}`}
                </span>
              </div>
              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                    <GraduationCap className="h-3.5 w-3.5" />
                    {course.academic_programmes?.name || 'MHT-CET Batch'}
                  </span>
                  <h2 className="mt-1.5 line-clamp-2 text-base font-bold text-slate-900 dark:text-white">
                    {course.title}
                  </h2>
                  {course.subtitle && (
                    <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                      {course.subtitle}
                    </p>
                  )}
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs font-bold text-sky-600 dark:border-slate-800 dark:text-sky-400">
                  <span>View Course Content</span>
                  <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
