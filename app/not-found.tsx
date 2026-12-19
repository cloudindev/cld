// Página 404 («Uhhhhhh · Parece que estás perdido»). Vive fuera del grupo (site), así que pone ella misma
// la cabecera, el pie y los scripts de la web. El panel tiene su propio 404 (app/panel/not-found.tsx).
import { buildMetadata, JsonLd } from '@/lib/seo';
import { NotFoundHero } from '@/components/notfound/NotFound';
import { SiteChrome } from '@/components/layout/SiteChrome';
import { SiteScripts } from '@/components/layout/SiteScripts';

export const metadata = buildMetadata('/no-existe-xyz/');

export default function NotFound() {
  return (
    <>
      <SiteChrome>
        <JsonLd path="/no-existe-xyz/" />
        <NotFoundHero />
      </SiteChrome>
      <SiteScripts />
    </>
  );
}
