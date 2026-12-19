import { SiteChrome } from '@/components/layout/SiteChrome';
import { SiteScripts } from '@/components/layout/SiteScripts';

// Layout de la web pública (todas las páginas de cloudin.pro, el acceso y la compra). Es lo que antes era
// app/layout.tsx: cabecera, pie, GA4 y Olabrain. Las páginas siguen siendo estáticas (SSG).
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteChrome>{children}</SiteChrome>
      <SiteScripts />
    </>
  );
}
