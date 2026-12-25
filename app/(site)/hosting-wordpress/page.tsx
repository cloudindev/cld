// /hosting-wordpress/ · página de hosting (ver NOTAS.md, punto 67). Contenido en content/hosting.ts.
import { hostingWordpress as page } from '@/content/hosting';
import { HostingProductPage } from '@/components/hosting/Pages';
import { hostingMetadata } from '@/components/hosting/meta';

export const revalidate = 3600;
export const metadata = hostingMetadata(page.path, page.meta);

export default function Page() {
  return <HostingProductPage page={page} />;
}
