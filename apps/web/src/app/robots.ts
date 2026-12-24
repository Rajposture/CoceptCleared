import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/store', '/courses', '/notes', '/tests', '/privacy', '/terms', '/delete-account'],
        disallow: ['/admin', '/api', '/auth', '/checkout', '/dashboard', '/exams', '/viewer'],
      },
    ],
    sitemap: 'https://conceptcleared.site/sitemap.xml',
  };
}
