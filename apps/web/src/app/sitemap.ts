import type { MetadataRoute } from 'next';

const SITE_URL = 'https://conceptcleared.site';
const API_BASE = (process.env.NEXT_PUBLIC_API_URL || 'https://api.conceptcleared.site').replace(/\/+$/, '');

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const staticPages: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, lastModified: now, changeFrequency: 'daily', priority: 1 },
    { url: `${SITE_URL}/store`, lastModified: now, changeFrequency: 'daily', priority: 0.9 },
    { url: `${SITE_URL}/courses`, lastModified: now, changeFrequency: 'daily', priority: 0.85 },
    { url: `${SITE_URL}/notes`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${SITE_URL}/tests`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${SITE_URL}/privacy`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${SITE_URL}/terms`, lastModified: now, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${SITE_URL}/delete-account`, lastModified: now, changeFrequency: 'monthly', priority: 0.3 },
  ];

  // Safely enrich with published courses when the public API is reachable
  if (/^https:\/\//i.test(API_BASE)) {
    try {
      const resp = await fetch(`${API_BASE}/api/v1/courses?limit=100`, {
        next: { revalidate: 3600 },
        signal: AbortSignal.timeout(4000),
      });
      if (resp.ok) {
        const json = (await resp.json()) as {
          success?: boolean;
          data?: Array<{ id?: string; updated_at?: string }>;
        };
        const courseEntries: MetadataRoute.Sitemap = (json.data ?? [])
          .filter((c): c is { id: string; updated_at?: string } => Boolean(c?.id))
          .map((c) => ({
            url: `${SITE_URL}/courses/${c.id}`,
            lastModified: c.updated_at ? new Date(c.updated_at) : now,
            changeFrequency: 'weekly' as const,
            priority: 0.85,
          }));
        return [...staticPages, ...courseEntries];
      }
    } catch {
      // Offline build or cold API: fall back cleanly to static pages
    }
  }

  return staticPages;
}
