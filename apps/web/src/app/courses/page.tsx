'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { GraduationCap, Search } from 'lucide-react';
import { cachedApiRequest } from '@/lib/api';
import { SpotlightCard } from '@/components/motion/SpotlightCard';
import { FadeInView } from '@/components/motion/MotionPrimitives';
import { WhatsAppRequestCard } from '@/components/WhatsAppRequestCard';

interface Course {
  id: string;
  title: string;
  subtitle: string | null;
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
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold">MHT-CET Courses</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            HSC-aligned video lectures and chapter-wise MHT-CET problem solving (PCM &amp; PCB).
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search courses..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading courses...</div>
      ) : courses.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-800">
          No published courses found.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {courses.map((course, idx) => (
            <FadeInView key={course.id} delay={idx * 0.04}>
              <Link href={`/courses/${course.id}`} className="block h-full">
                <SpotlightCard className="flex h-full flex-col justify-between p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-baby-600 dark:text-baby-400">
                        <GraduationCap className="h-4 w-4" />
                        {course.academic_programmes?.name || 'MHT-CET Batch'}
                      </span>
                      <span className="rounded-full bg-baby-100 px-2.5 py-0.5 text-xs font-semibold text-baby-700 dark:bg-baby-700/30 dark:text-baby-300">
                        {course.is_free ? 'Free' : `₹${course.products?.price_inr ?? 0}`}
                      </span>
                    </div>
                    <h2 className="mt-3 text-lg font-semibold text-slate-900 dark:text-white">{course.title}</h2>
                    {course.subtitle && (
                      <p className="mt-1 line-clamp-2 text-sm text-slate-500 dark:text-slate-400">{course.subtitle}</p>
                    )}
                  </div>
                  <span className="mt-4 text-xs font-semibold text-baby-600 dark:text-baby-400">
                    Open syllabus &rarr;
                  </span>
                </SpotlightCard>
              </Link>
            </FadeInView>
          ))}
        </div>
      )}
      <WhatsAppRequestCard defaultQuery={search} compact />
    </div>
  );
}
