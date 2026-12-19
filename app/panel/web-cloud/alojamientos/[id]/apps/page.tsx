import type { Metadata } from 'next';
import { LayoutGrid } from 'lucide-react';
import { Badge, Card, DataTable, EmptyState, Notice, uiStyles as s } from '@/components/panel/ui';
import { installWordPressAction, updateWordPressAction } from '@/app/panel/web-cloud/actions';
import { ActionForm, Field, PasswordField, SelectField } from '@/components/panel/webcloud/ActionForm';
import { ProviderProblem, TicketTool, webcloudStyles as w } from '@/components/panel/webcloud/parts';
import { orNotFound } from '@/server/guards/ownership';
import { hosting } from '@/server/providers';
import { load, requireHosting } from '@/server/webcloud/hosting';
import { WP_LANGUAGES } from '@/server/webcloud/schemas';

export const metadata: Metadata = { title: 'Apps' };

// /panel/web-cloud/alojamientos/[id]/apps/ · WordPress (CLI de WP Toolkit por la API de Plesk). Área webcloud.
export default async function HostingAppsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'hosting'));
  const { service, ref, ctx } = page;
  if (!ref) return null;
  const caps = await load(() => hosting().capabilities(ref));
  const sid = service.serviceId;
  if (caps.ok && !caps.data.includes('wordpress')) {
    return (
      <Card title="WordPress">
        <Notice tone="info" title="WP Toolkit no está disponible en este servidor">Si quieres instalar o actualizar WordPress, ábrenos un ticket y lo hacemos nosotros.</Notice>
        <ul className={w.toolList} style={{ marginTop: 14 }}>
          <TicketTool title="Instalar WordPress" text="Lo dejamos instalado con tu usuario y en español." serviceId={sid} subject={`Instalar WordPress · ${service.domain ?? ''}`} />
        </ul>
      </Card>
    );
  }
  const wp = await load(() => hosting().listWordPress(ref));
  return (
    <div className={s.stack}>
      <Card title="WordPress" flush>
        {!wp.ok ? (
          <div style={{ padding: 20 }}><ProviderProblem result={wp} serviceId={sid} what="WordPress" /></div>
        ) : wp.data.length === 0 ? (
          <EmptyState icon={<LayoutGrid size={26} />} title="No hay ningún WordPress" text="Instálalo en un minuto con el formulario de abajo." />
        ) : (
          <DataTable
            caption="Instalaciones de WordPress"
            rows={wp.data}
            rowKey={i => i.id}
            columns={[
              { key: 'url', label: 'Web', primary: true, render: i => <a href={i.url} target="_blank" rel="noopener noreferrer">{i.url.replace(/^https?:\/\//, '')}<span className="sr-only"> (se abre en otra pestaña)</span></a> },
              { key: 'version', label: 'Versión', render: i => <span>{i.version} {i.updateAvailable ? <Badge tone="warning">Actualización</Badge> : <Badge tone="success">Al día</Badge>}</span> },
              { key: 'plugins', label: 'Plugins y temas', render: i => (i.pluginsWithUpdates + i.themesWithUpdates > 0 ? `${i.pluginsWithUpdates} plugins y ${i.themesWithUpdates} temas por actualizar` : 'Al día') },
              { key: 'admin', label: 'Escritorio', render: i => <a href={`${i.url.replace(/\/$/, '')}/wp-admin/`} target="_blank" rel="noopener noreferrer">Entrar<span className="sr-only"> en el escritorio de WordPress (se abre en otra pestaña)</span></a> },
              {
                key: 'actions',
                label: 'Acciones',
                align: 'right',
                render: i =>
                  page.writable && i.updateAvailable ? (
                    <div className={w.cellActions}>
                      <ActionForm action={updateWordPressAction} serviceId={sid} hidden={{ instanceId: i.id }} submitLabel="Actualizar" pendingLabel="Actualizando…" variant="secondary" small inline label={`Actualizar WordPress de ${i.url}`} />
                    </div>
                  ) : '—',
              },
            ]}
          />
        )}
      </Card>

      {page.writable && (
        <Card title="Instalar WordPress">
          <ActionForm action={installWordPressAction} serviceId={sid} submitLabel="Instalar WordPress" pendingLabel="Instalando… (puede tardar un minuto)" label="Instalar WordPress" testId="install-wordpress">
            <div className={`${s.grid} ${s.grid2}`}>
              <Field name="path" label="Carpeta" placeholder="(vacío = la raíz de la web)" help={`Vacío para ${ref.domain}; «blog» para ${ref.domain}/blog`} autoComplete="off" spellCheck={false} maxLength={40} />
              <Field name="title" label="Título de la web" required maxLength={100} />
              <Field name="adminUser" label="Usuario administrador" required autoComplete="off" spellCheck={false} maxLength={40} />
              <Field name="adminEmail" label="Correo del administrador" type="email" required defaultValue={ctx.email} autoComplete="email" />
              <PasswordField name="adminPassword" label="Contraseña del administrador" />
              <SelectField name="language" label="Idioma" options={WP_LANGUAGES.map(l => ({ value: l.value, label: l.label }))} defaultValue="es_ES" />
            </div>
          </ActionForm>
        </Card>
      )}

      <Card title="Otras aplicaciones">
        <ul className={w.toolList}>
          <TicketTool title="PrestaShop, Moodle, Joomla y otras" text="La tienda de aplicaciones no se puede manejar desde aquí: te la instalamos nosotros." serviceId={sid} subject={`Instalar una aplicación · ${service.domain ?? ''}`} />
        </ul>
      </Card>
    </div>
  );
}
