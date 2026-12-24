import type { Metadata } from 'next';
import React from 'react';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'https://api.conceptcleared.site').replace(/\/+$/, '');

interface PublicCourseMeta {
  id: string;
  title?: string;
  subtitle?: string | null;
  description?: string | null;
  thumbnail_url?: string | null;
  is_free?: boolean;
  products?: { price_inr?: number } | null;
}

function resolveOgImage(thumbnailUrl?: string | null): string {
  const raw = (thumbnailUrl || '').trim();
  if (!raw) return 'https://conceptcleared.site/icon-512.png';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('/api/')) return `${API_BASE}${raw}`;
  if (raw.startsWith('/')) return `https://conceptcleared.site${raw}`;
  return 'https://conceptcleared.site/icon-512.png';
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  if (!UUID_REGEX.test(id) || !/^https:\/\//i.test(API_BASE)) {
    return {
      title: 'MHT-CET Course',
      description: 'Structured MHT-CET lectures, protected chapter PDFs, and timed CBT practice on ConceptCleared.',
    };
  }

  try {
    const resp = await fetch(`${API_BASE}/api/v1/courses/${id}`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) throw new Error('Not found');
    const json = (await resp.json()) as { data?: PublicCourseMeta };
    const course = json.data;
    if (!course?.title) throw new Error('Empty course');

    const parsedPrice = course.products?.price_inr != null ? Number(course.products.price_inr) : NaN;
    const priceLabel = course.is_free
      ? 'Free'
      : Number.isFinite(parsedPrice) && parsedPrice > 0
        ? `₹${parsedPrice}`
        : null;
    const title = priceLabel ? `${course.title} (${priceLabel})` : course.title;
    const description =
      course.subtitle?.trim() ||
      course.description?.trim().slice(0, 155) ||
      'Structured MHT-CET lectures & protected chapter PDFs on ConceptCleared.';
    const imageUrl = resolveOgImage(course.thumbnail_url);

    return {
      title: course.title,
      description,
      openGraph: {
        type: 'website',
        url: `https://conceptcleared.site/courses/${id}`,
        title,
        description,
        images: [{ url: imageUrl, alt: course.title }],
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description,
        images: [imageUrl],
      },
    };
  } catch {
    return {
      title: 'MHT-CET Course',
      description: 'Structured MHT-CET lectures, protected chapter PDFs, and timed CBT practice on ConceptCleared.',
    };
  }
}

export default function CourseDetailLayout({ children }: { children: React.ReactNode }) {
  return children;
}
