// Metadatos de las páginas de hosting (como /correo/: propios, sin pasar por content/seo.json).
import type { Metadata } from 'next';

export function hostingMetadata(path: string, meta: { title: string; description: string }): Metadata {
  const url = `https://cloudin.pro${path}`;
  return {
    title: { absolute: meta.title },
    description: meta.description,
    alternates: { canonical: url },
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    openGraph: { locale: 'es_ES', type: 'website', title: meta.title, description: meta.description, url, siteName: 'Cloudin' },
  };
}
