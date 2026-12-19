import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRightLeft, Globe, Plus } from 'lucide-react';
import { ButtonLink, Card, DataTable, EmptyState, ErrorState, PageHeader, Stat, StatusBadge, uiStyles as ui } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import s from '@/components/panel/dominios/dominios.module.css';
import { formatDate } from '@/lib/panel/format';
import { loadDomainList } from '@/server/dominios/load';
import { DNS_KIND_LABEL, expiryInfo } from '@/server/dominios/view';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: 'Mis dominios' };

// /panel/dominios/ · lista de dominios del cliente (WHMCS), con vencimiento, renovación automática,
// registrador y dónde está su DNS. Área «dominios».
export default async function DomainsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const ctx = await requirePanelContext('/panel/dominios/');
  const sp = await searchParams;
  const q = (Array.isArray(sp.q) ? sp.q[0] : sp.q)?.trim().toLowerCase().slice(0, 100) ?? '';
  const list = await loadDomainList(ctx);

  const header = (
    <PageHeader
      title="Mis dominios"
      description="Tus dominios, cuándo caducan y dónde están sus DNS. Entra en uno para cambiar su zona, servidores DNS, contactos o seguridad."
      crumbs={[{ href: '/panel/dominios/', label: 'Dominios' }, { label: 'Mis dominios' }]}
      actions={
        <>
          <ButtonLink href="/panel/dominios/transferir/" variant="secondary"><ArrowRightLeft size={16} aria-hidden="true" /> Transferir</ButtonLink>
          <ButtonLink href="/panel/dominios/registrar/"><Plus size={16} aria-hidden="true" /> Registrar dominio</ButtonLink>
        </>
      }
    />
  );

  if (!list.ok) {
    return (
      <div className={ui.stack}>
        {header}
        <Card><ErrorState message={list.message} /></Card>
      </div>
    );
  }

  const all = list.data;
  const rows = q ? all.filter(r => r.domain.domain.includes(q)) : all;
  const now = new Date();
  const soon = all.filter(r => { const d = expiryInfo(r.domain.expiryDate, now).days; return d !== null && d >= 0 && d <= 30; }).length;
  const expired = all.filter(r => { const d = expiryInfo(r.domain.expiryDate, now).days; return d !== null && d < 0; }).length;

  return (
    <div className={ui.stack}>
      {header}
      {all.length > 0 && (
        <div className={`${ui.grid} ${ui.grid3}`}>
          <Stat label="Dominios" value={all.length} hint="En tu cuenta" />
          <Stat label="Caducan en 30 días" value={soon} hint={soon > 0 ? 'Revisa su renovación' : 'Nada urgente'} tone={soon > 0 ? 'warning' : undefined} />
          <Stat label="Caducados" value={expired} hint={expired > 0 ? 'Renuévalos cuanto antes' : 'Ninguno'} tone={expired > 0 ? 'danger' : undefined} />
        </div>
      )}
      <Card flush>
        {all.length === 0 ? (
          <EmptyState
            icon={<Globe size={26} />}
            title="Todavía no tienes dominios"
            text="Busca el nombre para tu proyecto y regístralo en un minuto, o trae el que ya tienes en otro proveedor."
            action={<div className={f.actions}><ButtonLink href="/panel/dominios/registrar/">Registrar dominio</ButtonLink><ButtonLink href="/panel/dominios/transferir/" variant="secondary">Transferir</ButtonLink></div>}
          />
        ) : (
          <>
            <form className={s.toolbar} method="get" role="search">
              <label className={s.search}>
                <span className="sr-only">Buscar dominio</span>
                <input className={f.input} type="search" name="q" defaultValue={q} placeholder="Buscar dominio…" />
              </label>
              <span className={ui.muted} aria-live="polite">{rows.length === all.length ? `${all.length} ${all.length === 1 ? 'dominio' : 'dominios'}` : `${rows.length} de ${all.length}`}</span>
            </form>
            {rows.length === 0 ? (
              <EmptyState title="Ningún dominio coincide" text={<>No hay dominios con «{q}». <Link href="/panel/dominios/">Ver todos</Link></>} />
            ) : (
              <DataTable
                caption="Tus dominios"
                rows={rows}
                rowKey={r => r.domain.domainId}
                columns={[
                  {
                    key: 'name',
                    label: 'Dominio',
                    primary: true,
                    render: r => (
                      <>
                        <Link className={s.domainName} href={`/panel/dominios/${encodeURIComponent(r.domain.domain)}/`}>{r.domain.domain}</Link>
                        <span className={s.sub}>{r.registrarLabel === 'Sin asignar' ? 'Registrador sin asignar' : r.registrarLabel}</span>
                      </>
                    ),
                  },
                  { key: 'st', label: 'Estado', render: r => <StatusBadge status={r.domain.status} /> },
                  {
                    key: 'exp',
                    label: 'Caduca',
                    render: r => {
                      const e = expiryInfo(r.domain.expiryDate, now);
                      return <span className={`${s.expiry} ${e.tone === 'danger' ? s.toneDanger : e.tone === 'warning' ? s.toneWarning : ''}`}>{formatDate(r.domain.expiryDate)}<span className={s.sub}>{e.label}</span></span>;
                    },
                  },
                  { key: 'auto', label: 'Renovación', nowrap: true, render: r => (r.domain.autoRenew ? 'Automática' : 'Manual') },
                  { key: 'dns', label: 'DNS', render: r => DNS_KIND_LABEL[r.dnsKind] },
                  { key: 'go', label: 'Acciones', align: 'right', render: r => <ButtonLink href={`/panel/dominios/${encodeURIComponent(r.domain.domain)}/`} variant="secondary" small>Gestionar</ButtonLink> },
                ]}
              />
            )}
          </>
        )}
      </Card>
    </div>
  );
}
