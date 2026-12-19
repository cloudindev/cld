import { OpenTicketButton, PageHeader, StatusBadge } from '@/components/panel/ui';
import { TabNav } from '@/components/panel/ui/TabNav';
import { DomainFlash } from '@/components/panel/dominios/DomainFlash';
import s from '@/components/panel/dominios/dominios.module.css';
import { loadDomainDetail, routeName } from '@/server/dominios/load';
import { domainTabs, REGISTRAR_LABEL } from '@/server/dominios/view';
import { requirePanelContext } from '@/server/panel/context';

// Ficha de un dominio: cabecera y pestañas (como en dinahosting / la consola de OVH). El guarda de
// propiedad va aquí y en cada pestaña (la carga se comparte en la misma petición): si el dominio no es
// del cliente, 404 del panel sin ningún dato. Área «dominios».
export default async function DomainLayout({ children, params }: { children: React.ReactNode; params: Promise<{ dominio: string }> }) {
  const { dominio } = await params;
  const ctx = await requirePanelContext(`/panel/dominios/${encodeURIComponent(routeName(dominio))}/`);
  const { domain, registrar } = await loadDomainDetail(ctx, routeName(dominio));
  const registrarLabel = registrar.resolution.kind === 'provider' ? REGISTRAR_LABEL[registrar.resolution.name] : 'Registrador no conectado';

  return (
    <div>
      <PageHeader
        eyebrow="Dominio"
        title={domain.domain}
        crumbs={[{ href: '/panel/dominios/', label: 'Dominios' }, { href: '/panel/dominios/', label: 'Mis dominios' }, { label: domain.domain }]}
        description={
          <span className={s.headerMeta}>
            <StatusBadge status={domain.status} />
            <span className={s.chip}>{registrarLabel}</span>
            {domain.autoRenew ? <span className={`${s.chip} ${s.chipLilac}`}>Renovación automática</span> : <span className={`${s.chip} ${s.chipSand}`}>Renovación manual</span>}
          </span>
        }
        actions={<OpenTicketButton domainId={domain.domainId} subject={`Dominio ${domain.domain}`} />}
      />
      <TabNav tabs={domainTabs(domain.domain)} label="Secciones del dominio" />
      <DomainFlash />
      {children}
    </div>
  );
}
