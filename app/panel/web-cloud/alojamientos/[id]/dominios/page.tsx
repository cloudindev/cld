import type { Metadata } from 'next';
import { Globe } from 'lucide-react';
import { Badge, Card, DataTable, EmptyState, uiStyles as s } from '@/components/panel/ui';
import { createSiteAliasAction, createSubdomainAction, deleteSiteAliasAction, deleteSubdomainAction } from '@/app/panel/web-cloud/actions';
import { ActionForm, CheckField, Field } from '@/components/panel/webcloud/ActionForm';
import { ProviderProblem, TicketTool, webcloudStyles as w } from '@/components/panel/webcloud/parts';
import { orNotFound } from '@/server/guards/ownership';
import { hosting } from '@/server/providers';
import { load, requireHosting } from '@/server/webcloud/hosting';

export const metadata: Metadata = { title: 'Dominios del alojamiento' };

// /panel/web-cloud/alojamientos/[id]/dominios/ · subdominios y alias (Plesk XML `subdomain`, `site-alias`).
// Borrar un subdominio borra su carpeta: es sensible. Área webcloud.
export default async function HostingDomainsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'hosting'));
  const { service, ref } = page;
  if (!ref) return null;
  const [subs, aliases] = await Promise.all([load(() => hosting().listSubdomains(ref)), load(() => hosting().listSiteAliases(ref))]);
  const sid = service.serviceId;
  return (
    <div className={s.stack}>
      <Card title="Subdominios" flush>
        {!subs.ok ? (
          <div style={{ padding: 20 }}><ProviderProblem result={subs} serviceId={sid} what="Los subdominios" /></div>
        ) : subs.data.length === 0 ? (
          <EmptyState icon={<Globe size={26} />} title="No hay subdominios" text={`Por ejemplo tienda.${ref.domain} o blog.${ref.domain}, cada uno con su propia carpeta.`} />
        ) : (
          <DataTable
            caption="Subdominios"
            rows={subs.data}
            rowKey={d => d.name}
            columns={[
              { key: 'name', label: 'Subdominio', primary: true, render: d => <a href={`https://${d.name}`} target="_blank" rel="noopener noreferrer">{d.name}<span className="sr-only"> (se abre en otra pestaña)</span></a> },
              { key: 'root', label: 'Carpeta', render: d => <span className={w.mono}>{d.documentRoot}</span> },
              {
                key: 'actions',
                label: 'Acciones',
                align: 'right',
                render: d =>
                  page.writable ? (
                    <div className={w.cellActions}>
                      <ActionForm action={deleteSubdomainAction} serviceId={sid} hidden={{ name: d.name }} submitLabel="Borrar" variant="ghost" small inline label={`Borrar ${d.name}`} confirm={{ text: `¿Borrar ${d.name} y los ficheros de su carpeta? No se puede deshacer.`, confirmLabel: 'Sí, borrar' }} />
                    </div>
                  ) : '—',
              },
            ]}
          />
        )}
      </Card>

      <Card title="Alias de dominio" flush>
        <p className={w.sectionIntro} style={{ padding: '16px 20px 0' }}>Otros dominios que muestran la misma web (por ejemplo, la versión .com de tu .es). Sus DNS tienen que apuntar a este alojamiento.</p>
        {!aliases.ok ? (
          <div style={{ padding: 20 }}><ProviderProblem result={aliases} serviceId={sid} what="Los alias de dominio" /></div>
        ) : aliases.data.length === 0 ? (
          <EmptyState title="No hay alias" />
        ) : (
          <DataTable
            caption="Alias de dominio"
            rows={aliases.data}
            rowKey={a => a.name}
            columns={[
              { key: 'name', label: 'Dominio', primary: true, render: a => a.name },
              { key: 'use', label: 'Uso', render: a => <span className={w.chips}>{a.web && <Badge tone="info">Web</Badge>}{a.mail && <Badge tone="neutral">Correo</Badge>}</span> },
              {
                key: 'actions',
                label: 'Acciones',
                align: 'right',
                render: a =>
                  page.writable ? (
                    <div className={w.cellActions}>
                      <ActionForm action={deleteSiteAliasAction} serviceId={sid} hidden={{ name: a.name }} submitLabel="Quitar" variant="ghost" small inline label={`Quitar el alias ${a.name}`} confirm={{ text: `¿Quitar el alias ${a.name}? La web dejará de verse con ese dominio.`, confirmLabel: 'Sí, quitar' }} />
                    </div>
                  ) : '—',
              },
            ]}
          />
        )}
      </Card>

      {page.writable && (
        <div className={`${s.grid} ${s.grid2}`}>
          <Card title="Crear un subdominio">
            <ActionForm action={createSubdomainAction} serviceId={sid} submitLabel="Crear subdominio" pendingLabel="Creando…" label="Crear un subdominio" testId="create-subdomain">
              <Field name="name" label="Nombre" required autoComplete="off" spellCheck={false} maxLength={63} help={`Se creará como nombre.${ref.domain}, con su carpeta /nombre.${ref.domain}`} />
            </ActionForm>
          </Card>
          <Card title="Añadir un alias">
            <ActionForm action={createSiteAliasAction} serviceId={sid} submitLabel="Añadir alias" pendingLabel="Añadiendo…" label="Añadir un alias de dominio">
              <Field name="name" label="Dominio" required autoComplete="off" spellCheck={false} placeholder="mitienda.com" />
              <CheckField name="mail" label="Recibir también el correo de este dominio en los buzones del alojamiento" />
            </ActionForm>
          </Card>
        </div>
      )}

      <Card title="Otros dominios">
        <ul className={w.toolList}>
          <TicketTool title="Añadir un dominio con su propia web" text="Si quieres alojar otra web distinta en este plan, la configuramos nosotros." serviceId={sid} subject={`Añadir un dominio adicional · ${service.domain ?? ''}`} />
        </ul>
        <p className={s.muted} style={{ marginTop: 12 }}>La zona DNS y los servidores DNS de tus dominios están en <a href="/panel/dominios/">Dominios</a>.</p>
      </Card>
    </div>
  );
}
