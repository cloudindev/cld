import type { Metadata } from 'next';
import { Card, DataTable, EmptyState, ErrorState, uiStyles as ui, WritesDisabledNotice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { DomainActionForm, FieldError } from '@/components/panel/dominios/DomainActionForm';
import { ExternalDnsNotice, ToggleRow, Unavailable } from '@/components/panel/dominios/parts';
import s from '@/components/panel/dominios/dominios.module.css';
import { attempt, loadDomainDetail, routeName, zoneFor } from '@/server/dominios/load';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: 'Redirecciones' };

const TYPE_LABEL = { 301: 'Permanente (301)', 302: 'Temporal (302)', frame: 'Enmascarada (frame)' } as const;

// /panel/dominios/<dominio>/redirecciones/ · redirecciones web, de correo y parking (según dónde esté la zona).
export default async function RedirectsPage({ params }: { params: Promise<{ dominio: string }> }) {
  const { dominio } = await params;
  const ctx = await requirePanelContext(`/panel/dominios/${encodeURIComponent(routeName(dominio))}/redirecciones/`);
  const { domain } = await loadDomainDetail(ctx, routeName(dominio));
  const zone = await attempt('zone', () => zoneFor(domain));
  if (!zone.ok) return <Card><ErrorState message={zone.message} /></Card>;
  const { provider, resolution } = zone.data;
  if (provider.readOnly) return <ExternalDnsNotice reason={resolution.reason} domainId={domain.domainId} domain={domain.domain} />;

  const caps = provider.capabilities;
  const [redirects, forwards, parking] = await Promise.all([
    caps.includes('web-redirects') ? attempt('redirects', () => provider.listWebRedirects(domain.domain)) : Promise.resolve(null),
    caps.includes('mail-forwards') ? attempt('forwards', () => provider.listMailForwards(domain.domain)) : Promise.resolve(null),
    caps.includes('parking') && provider.getParking ? attempt('parking', () => provider.getParking!(domain.domain)) : Promise.resolve(null),
  ]);
  const hosted = provider.kind === 'plesk';

  return (
    <div className={ui.stack}>
      {!provider.writeEnabled && <WritesDisabledNotice what="Cambiar las redirecciones" />}
      <Card title="Redirecciones web" flush={!!redirects}>
        {!redirects ? (
          <Unavailable title={hosted ? 'Se configuran en el alojamiento' : 'No disponibles para este dominio'} domainId={domain.domainId} subject={`Redirección web · ${domain.domain}`}>
            {hosted ? <>Este dominio usa los servidores de Cloudin: las redirecciones se hacen en su alojamiento (<a href="/panel/web-cloud/alojamientos/">Web Cloud › Alojamientos</a>) o te las ponemos nosotros.</> : 'Su proveedor de DNS no permite redirecciones por API.'}
          </Unavailable>
        ) : !redirects.ok ? (
          <ErrorState message={redirects.message} />
        ) : (
          <>
            {redirects.data.length === 0 ? (
              <EmptyState title="Sin redirecciones" text="Lleva el dominio (o un subdominio) a otra web." />
            ) : (
              <DataTable
                caption="Redirecciones web"
                rows={redirects.data}
                rowKey={r => r.id}
                columns={[
                  { key: 's', label: 'Origen', primary: true, render: r => <span className={s.mono}>{r.source}</span> },
                  { key: 't', label: 'Destino', render: r => <span className={s.recordValue}>{r.target}</span> },
                  { key: 'k', label: 'Tipo', render: r => TYPE_LABEL[r.type] },
                  { key: 'x', label: 'Acciones', align: 'right', render: r => (provider.writeEnabled ? <DomainActionForm op="redirect.delete" domain={domain.domain} inline hidden={{ id: r.id }} submitLabel="Borrar" variant="danger" small confirmText="¿Borrar la redirección?" /> : null) },
                ]}
              />
            )}
            {provider.writeEnabled && (
              <div className={ui.cardBody}>
                <DomainActionForm op="redirect.add" domain={domain.domain} submitLabel="Crear redirección" variant="secondary" testId="redirect-add">
                  <div className={s.grid3}>
                    <label className={f.field}><span className={f.label}>Desde</span><input className={f.input} name="source" placeholder="@ o www" defaultValue="@" /><span className={f.help}>@ es {domain.domain}</span><FieldError name="source" /></label>
                    <label className={f.field}><span className={f.label}>Hacia</span><input className={f.input} name="target" type="url" placeholder="https://" required /><FieldError name="target" /></label>
                    <label className={f.field}>
                      <span className={f.label}>Tipo</span>
                      <select className={f.select} name="type" defaultValue="301"><option value="301">Permanente (301)</option><option value="302">Temporal (302)</option><option value="frame">Enmascarada (frame)</option></select>
                    </label>
                  </div>
                </DomainActionForm>
              </div>
            )}
          </>
        )}
      </Card>

      <Card title="Redirecciones de correo" flush={!!forwards}>
        {!forwards ? (
          <Unavailable title="Se configuran en el servicio de correo" domainId={domain.domainId} subject={`Redirección de correo · ${domain.domain}`}>
            Las redirecciones de correo de este dominio se hacen en su correo (<a href="/panel/web-cloud/correo/">Web Cloud › Correo</a>). Si no tienes correo con nosotros, abre un ticket y te ayudamos.
          </Unavailable>
        ) : !forwards.ok ? (
          <ErrorState message={forwards.message} />
        ) : (
          <>
            {forwards.data.length === 0 ? <EmptyState title="Sin redirecciones de correo" /> : (
              <DataTable
                caption="Redirecciones de correo"
                rows={forwards.data}
                rowKey={r => r.id}
                columns={[
                  { key: 'f', label: 'Desde', primary: true, render: r => <span className={s.mono}>{r.from}@{domain.domain}</span> },
                  { key: 't', label: 'Hacia', render: r => r.to.join(', ') },
                  { key: 'x', label: 'Acciones', align: 'right', render: r => (provider.writeEnabled ? <DomainActionForm op="forward.delete" domain={domain.domain} inline hidden={{ id: r.id }} submitLabel="Borrar" variant="danger" small confirmText="¿Borrar la redirección de correo?" /> : null) },
                ]}
              />
            )}
            {provider.writeEnabled && (
              <div className={ui.cardBody}>
                <DomainActionForm op="forward.add" domain={domain.domain} submitLabel="Crear redirección de correo" variant="secondary">
                  <div className={f.row}>
                    <label className={f.field}><span className={f.label}>Dirección</span><input className={f.input} name="from" placeholder="info" required /><span className={f.help}>La parte de antes de @{domain.domain}</span><FieldError name="from" /></label>
                    <label className={f.field}><span className={f.label}>Reenviar a</span><input className={f.input} name="to" placeholder="tu@gmail.com" required /><span className={f.help}>Hasta cinco, separadas por comas</span><FieldError name="to" /></label>
                  </div>
                </DomainActionForm>
              </div>
            )}
          </>
        )}
      </Card>

      {parking && (
        <Card title="Parking">
          {!parking.ok ? (
            <ErrorState message={parking.message} />
          ) : (
            <ToggleRow
              title={parking.data.enabled ? 'Página de parking activa' : 'Página de parking desactivada'}
              text="Una página sencilla del registrador mientras el dominio no tiene web."
              domain={domain.domain}
              op="parking"
              field="enabled"
              current={parking.data.enabled}
              onLabel="Activar parking"
              offLabel="Desactivar parking"
              confirmOff="¿Desactivar la página de parking?"
              testId="parking"
            />
          )}
        </Card>
      )}
    </div>
  );
}
