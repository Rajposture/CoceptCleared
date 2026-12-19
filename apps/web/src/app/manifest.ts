import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'ConceptCleared — MHT-CET LMS (PCM & PCB)',
    short_name: 'ConceptCleared',
    description: 'MHT-CET structured courses, protected chapter notes, and CET-pattern CBT mock tests.',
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
