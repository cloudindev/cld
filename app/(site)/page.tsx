import { buildMetadata, JsonLd } from '@/lib/seo';
import { HostingPlans } from '@/components/home/HostingPlans';
import { MissionsSection } from '@/components/home/MissionsSection';
import { AiHosting } from '@/components/home/AiHosting';
import { VideoHero } from '@/components/home/VideoHero';
import { PortfolioSection } from '@/components/home/PortfolioHead';
import { Help } from '@/components/home/Help';
import { Partners } from '@/components/home/Partners';
import { Cta } from '@/components/home/Cta';
import { domainSearch } from '@/content/home';
import { domainSearchForm } from '@/lib/orderLinks';

export const metadata = buildMetadata('/');

// «¿Qué necesitas para tu empresa?» (Needs) ya no está en la home: sigue en /hosting-y-dominios-cloud-empresas/
// (ver NOTAS.md, punto 40). «Piensa como los grandes» (Think) y las tarjetas Cloud/Hosting/Dominios
// (ProductCards) tampoco: siguen en esa página. «¿Necesitas más?» (Family) se quitó de la home el 2026-12-24 y sigue
// en esa misma página (NOTAS.md, punto 63).
export default function HomePage() {
  // El buscador del hero va a la compra de la web si está activa (se decide al compilar; lib/orderLinks.ts).
  const search = domainSearchForm({ action: domainSearch.action, target: '_blank' as string | undefined });
  return (
    <>
      <JsonLd path="/" />
      <VideoHero searchAction={search.action} searchTarget={search.target} />
      <HostingPlans />
      {/* misiones de Cloudy en tres accesos enmarcados (sustituye a «Digitaliza tu negocio», ver NOTAS.md, punto 39) */}
      <MissionsSection />
      {/* «Hosting para IA»: el chip de gominola sobre su placa (a petición del cliente, ver NOTAS.md, punto 42) */}
      <AiHosting />
      <PortfolioSection />
      <Help />
      <Partners />
      <Cta />
    </>
  );
}
