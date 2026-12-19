import type { Metadata } from 'next';
import { Lock } from 'lucide-react';
import { Badge, Card, DataTable, DefinitionList, EmptyState, Notice, uiStyles as s } from '@/components/panel/ui';
import { createProtectedDirectoryAction, deleteProtectedDirectoryAction, issueLetsEncryptAction } from '@/app/panel/web-cloud/actions';
import { ActionForm, CheckField, Field, PasswordField } from '@/components/panel/webcloud/ActionForm';
import { ProviderProblem, TicketTool, webcloudStyles as w } from '@/components/panel/webcloud/parts';
import { formatDate } from '@/lib/panel/format';
import { orNotFound } from '@/server/guards/ownership';
import { hosting } from '@/server/providers';
import { load, requireHosting } from '@/server/webcloud/hosting';

export const metadata: Metadata = { title: 'Seguridad' };

// /panel/web-cloud/alojamientos/[id]/seguridad/ · certificado Let's Encrypt (CLI de la extensión),
// directorios protegidos (Plesk XML protected-dir) y cortafuegos por ticket. Área webcloud.
export default async function HostingSecurityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'hosting'));
  const { service, ref, ctx } = page;
  if (!ref) return null;
  const [overview, caps, subs, aliases, dirs] = await Promise.all([
    load(() => hosting().overview(ref)),
    load(() => hosting().capabilities(ref)),
    load(() => hosting().listSubdomains(ref)),
    load(() => hosting().listSiteAliases(ref)),
    load(() => hosting().listProtectedDirectories(ref)),
  ]);
  const sid = service.serviceId;
  const sslAvailable = caps.ok && caps.data.includes('ssl');
  const names = [ref.domain, ...(subs.ok ? subs.data.map(d => d.name) : []), ...(aliases.ok ? aliases.data.map(a => a.name) : [])];
  return (
    <div className={s.stack}>
      <div className={`${s.grid} ${s.grid2}`}>
        <Card title="Certificado SSL">
          {!overview.ok ? (
            <ProviderProblem result={overview} serviceId={sid} what="El certificado SSL" />
          ) : (
            <DefinitionList
              items={[
                { label: 'Estado', value: overview.data.sslEnabled ? <Badge tone="success">Instalado</Badge> : <Badge tone="warning">Sin certificado</Badge> },
                { label: 'Emisor', value: overview.data.sslCertificate?.issuer ?? '—' },
                { label: 'Caduca', value: formatDate(overview.data.sslCertificate?.expiresAt ?? null) },
                { label: 'Forzar HTTPS', value: overview.data.forceHttps ? 'Sí' : <>No · <a href={`${page.base}servidor/`}>cambiar</a></> },
              ]}
            />
          )}
        </Card>
        <Card title="Emitir o renovar con Let's Encrypt">
          {!sslAvailable ? (
            <Notice tone="info">La emisión automática no está disponible en este servidor. Pídenos el certificado por ticket.</Notice>
          ) : page.writable ? (
            <ActionForm action={issueLetsEncryptAction} serviceId={sid} submitLabel="Emitir certificado" pendingLabel="Emitiendo… (puede tardar un minuto)" label="Emitir certificado Let's Encrypt" testId="issue-ssl">
              <fieldset className={w.toolList} style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className={s.muted} style={{ marginBottom: 6 }}>Dominios del certificado (sus DNS tienen que apuntar aquí)</legend>
                {names.map((n, i) => <CheckField key={n} name="domains" value={n} label={n} defaultChecked={i === 0} />)}
              </fieldset>
              <CheckField name="includeWww" label="Incluir también la versión con www" defaultChecked />
              <Field name="email" label="Correo para avisos de caducidad" type="email" defaultValue={ctx.email} autoComplete="email" />
              <p className={s.muted} style={{ margin: 0 }}>Gratis y se renueva solo cada 90 días.</p>
            </ActionForm>
          ) : (
            <p className={s.muted}>No se puede emitir mientras el alojamiento no esté activo.</p>
          )}
        </Card>
      </div>

      <Card title="Carpetas protegidas con contraseña" flush>
        {!dirs.ok ? (
          <div style={{ padding: 20 }}><ProviderProblem result={dirs} serviceId={sid} what="Las carpetas protegidas" /></div>
        ) : dirs.data.length === 0 ? (
          <EmptyState icon={<Lock size={26} />} title="Ninguna carpeta protegida" text="Protege, por ejemplo, una zona privada o una web en pruebas." />
        ) : (
          <DataTable
            caption="Carpetas protegidas"
            rows={dirs.data}
            rowKey={d => d.path}
            columns={[
              { key: 'path', label: 'Carpeta', primary: true, render: d => <span className={w.mono}>{d.path}</span> },
              { key: 'realm', label: 'Mensaje', render: d => d.realm || '—' },
              { key: 'users', label: 'Usuarios', render: d => (d.users.length ? <span className={w.chips}>{d.users.map(u => <span key={u} className={w.chip}>{u}</span>)}</span> : '—') },
              {
                key: 'actions',
                label: 'Acciones',
                align: 'right',
                render: d =>
                  page.writable ? (
                    <div className={w.cellActions}>
                      <ActionForm action={deleteProtectedDirectoryAction} serviceId={sid} hidden={{ path: d.path }} submitLabel="Quitar protección" variant="ghost" small inline label={`Quitar la protección de ${d.path}`} confirm={{ text: `¿Quitar la contraseña de ${d.path}? Quedará visible para todos.`, confirmLabel: 'Sí, quitar' }} />
                    </div>
                  ) : '—',
              },
            ]}
          />
        )}
      </Card>

      <div className={`${s.grid} ${s.grid2}`}>
        {page.writable && dirs.ok && (
          <Card title="Proteger una carpeta">
            <ActionForm action={createProtectedDirectoryAction} serviceId={sid} submitLabel="Proteger carpeta" pendingLabel="Guardando…" label="Proteger una carpeta" testId="protect-dir">
              <Field name="path" label="Carpeta" placeholder="/privado" required spellCheck={false} help="Dentro de la web (httpdocs)." />
              <Field name="realm" label="Mensaje de la ventana de acceso" defaultValue="Zona privada" maxLength={60} />
              <Field name="user" label="Usuario" required autoComplete="off" spellCheck={false} maxLength={32} />
              <PasswordField />
            </ActionForm>
          </Card>
        )}
        <Card title="Por ticket">
          <ul className={w.toolList}>
            <TicketTool title="Cortafuegos web (ModSecurity) y antimalware" text="Revisar un bloqueo, añadir una excepción o analizar la web." serviceId={sid} subject={`Cortafuegos o antimalware · ${service.domain ?? ''}`} />
            <TicketTool title="Certificado de pago o propio" text="Si tienes un certificado comprado, te lo instalamos." serviceId={sid} subject={`Instalar un certificado SSL · ${service.domain ?? ''}`} />
          </ul>
        </Card>
      </div>
    </div>
  );
}
