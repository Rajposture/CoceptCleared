import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ConceptCleared — JEE Main & Advanced LMS',
    short_name: 'ConceptCleared',
    description: 'Protected JEE study notes, structured courses, and NTA-calibrated CBT mock examinations.',
    start_url: '/',
    display: 'standalone',
    background_color: '#030712',
    theme_color: '#0ea5e9',
    orientation: 'portrait-primary',
    icons: [
      {
        src: '/icon.svg',
        sizes: 'any',
        type: 'image/svg+xml',
      },
    ],
  };
}
