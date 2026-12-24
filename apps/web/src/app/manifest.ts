import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ConceptCleared — MHT-CET Preparation',
    short_name: 'ConceptCleared',
    description:
      'MHT-CET structured batches, protected chapter PDFs, formula books, CBT mock tests, and direct mentor doubt chat.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f8fafc',
    theme_color: '#0284c7',
    categories: ['education', 'books'],
    icons: [
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      {
        name: 'Course Store',
        short_name: 'Store',
        url: '/store',
        icons: [{ src: '/icon-192.png', sizes: '192x192' }],
      },
      {
        name: 'Study PDFs',
        short_name: 'PDFs',
        url: '/notes',
        icons: [{ src: '/icon-192.png', sizes: '192x192' }],
      },
      {
        name: 'CBT Mock Tests',
        short_name: 'Mocks',
        url: '/tests',
        icons: [{ src: '/icon-192.png', sizes: '192x192' }],
      },
      {
        name: 'Mentor Chat',
        short_name: 'Chat',
        url: '/chat',
        icons: [{ src: '/icon-192.png', sizes: '192x192' }],
      },
    ],
  };
}
