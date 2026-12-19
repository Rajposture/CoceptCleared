'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { CheckCircle2, PlayCircle } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { UpiPaymentModal } from '@/components/UpiPaymentModal';

interface LessonRow {
  id: string;
  title: string;
  duration_seconds: number;
  is_free_preview: boolean;
}

interface ModuleRow {
  id: string;
  title: string;
  description: string | null;
  lessons: LessonRow[];
}

interface CourseDetail {
  id: string;
  title: string;
  description: string | null;
  is_free: boolean;
  products?: { id: string; price_inr: number; mrp_inr: number } | null;
  course_modules: ModuleRow[];
}

interface ActiveLessonData {
  lesson: {
    id: string;
    title: string;
    description: string | null;
    video_provider: string;
    video_reference: string;
  };
  progress: { completion_percent: number; is_completed: boolean } | null;
}

export default function CourseDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [activeLesson, setActiveLesson] = useState<ActiveLessonData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showCheckout, setShowCheckout] = useState(false);

  useEffect(() => {
    apiRequest<CourseDetail>(`/courses/${params.id}`)
      .then((res) => setCourse(res.data))
      .catch((err) => setError(err instanceof ApiClientError ? err.message : 'Unable to load course'));
  }, [params.id]);

  const openLesson = async (lessonId: string) => {
    if (!profile) {
      router.push('/login');
      return;
    }
    setError(null);
    try {
      const res = await apiRequest<ActiveLessonData>(`/lessons/${lessonId}`, { auth: true });
      setActiveLesson(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Cannot open lesson');
    }
  };

  const markComplete = async (lessonId: string) => {
    try {
      await apiRequest(`/lessons/${lessonId}/progress`, {
        method: 'PATCH',
        auth: true,
        body: {
          watchedSeconds: 300,
          lastPositionSeconds: 300,
          completionPercent: 100,
          isCompleted: true,
        },
      });
      setActiveLesson((prev) =>
        prev ? { ...prev, progress: { completion_percent: 100, is_completed: true } } : prev
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update progress');
    }
  };

  if (!course) {
    return <div className="text-sm text-slate-500">{error || 'Loading course...'}</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-3xl border border-baby-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-2xl font-bold">{course.title}</h1>
          {course.description && <p className="mt-2 max-w-3xl text-sm text-slate-600 dark:text-slate-300">{course.description}</p>}
        </div>
        {!course.is_free && course.products && (
          <button
            type="button"
            onClick={() => (profile ? setShowCheckout(true) : router.push('/login'))}
            className="rounded-xl bg-baby-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-baby-600"
          >
            Enroll via UPI (₹{course.products.price_inr})
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {activeLesson && (
        <div className="rounded-2xl border border-baby-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-medium text-baby-600">{activeLesson.lesson.video_provider}</span>
              <h2 className="text-lg font-semibold">{activeLesson.lesson.title}</h2>
            </div>
            <button
              type="button"
              onClick={() => markComplete(activeLesson.lesson.id)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-600"
            >
              <CheckCircle2 className="h-4 w-4" />
              {activeLesson.progress?.is_completed ? 'Completed' : 'Mark Complete'}
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-500">Video Reference: {activeLesson.lesson.video_reference}</p>
        </div>
      )}

      <div className="space-y-4">
        {course.course_modules?.map((mod) => (
          <div key={mod.id} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-semibold text-slate-900 dark:text-white">{mod.title}</h3>
            <div className="mt-3 space-y-2">
              {mod.lessons?.map((lesson) => (
                <button
                  key={lesson.id}
                  type="button"
                  onClick={() => openLesson(lesson.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-100 px-4 py-2.5 text-left text-sm hover:border-baby-300 hover:bg-baby-50/50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                >
                  <span className="flex items-center gap-2">
                    <PlayCircle className="h-4 w-4 text-baby-500" />
                    {lesson.title}
                  </span>
                  <span className="text-xs text-slate-500">
                    {lesson.is_free_preview ? 'Free Preview' : `${Math.round(lesson.duration_seconds / 60)} min`}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {showCheckout && course.products && (
        <UpiPaymentModal
          productId={course.products.id}
          title={course.title}
          priceInr={course.products.price_inr}
          onClose={() => setShowCheckout(false)}
        />
      )}
    </div>
  );
}
