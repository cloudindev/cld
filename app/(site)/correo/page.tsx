// /correo/ · página de servicio añadida a petición del cliente (alojamiento de correo y Microsoft 365). Contenido en content/servicios.ts.
import type { Metadata } from 'next';
import { correo as page } from '@/content/servicios';
import { ServicePage } from '@/components/servicios/ServicePage';

const url = `https://cloudin.pro${page.path}`;
export const metadata: Metadata = {
  title: { absolute: page.meta.title },
  description: page.meta.description,
  alternates: { canonical: url },
  robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
  openGraph: { locale: 'es_ES', type: 'website', title: page.meta.title, description: page.meta.description, url, siteName: 'Cloudin' },
};

export default function CorreoPage() {
  return <ServicePage page={page} />;
}
