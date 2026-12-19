import type { Metadata } from 'next';
import { FolderUp } from 'lucide-react';
import { Card, DataTable, DefinitionList, EmptyState, uiStyles as s } from '@/components/panel/ui';
import { changeFtpPasswordAction, createFtpUserAction, deleteFtpUserAction } from '@/app/panel/web-cloud/actions';
import { ActionForm, Field, PasswordField, SelectField } from '@/components/panel/webcloud/ActionForm';
import { ProviderProblem, TicketTool, webcloudStyles as w } from '@/components/panel/webcloud/parts';
import { orNotFound } from '@/server/guards/ownership';
import { hosting } from '@/server/providers';
import { load, requireHosting } from '@/server/webcloud/hosting';
import { formatMb } from '@/server/webcloud/policy';

export const metadata: Metadata = { title: 'FTP' };

// /panel/web-cloud/alojamientos/[id]/ftp/ · cuentas FTP adicionales (Plesk REST /ftpusers). Área webcloud.
export default async function HostingFtpPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'hosting'));
  const { service, ref } = page;
  if (!ref) return null;
  const users = await load(() => hosting().listFtpUsers(ref));
  const sid = service.serviceId;
  return (
    <div className={s.stack}>
      <Card title="Cuentas FTP" flush>
        {!users.ok ? (
          <div style={{ padding: 20 }}><ProviderProblem result={users} serviceId={sid} what="Las cuentas FTP" /></div>
        ) : users.data.length === 0 ? (
          <EmptyState icon={<FolderUp size={26} />} title="No hay cuentas FTP adicionales" text={`Puedes conectarte con el usuario principal (${service.username ?? 'el del alojamiento'}) o crear una cuenta limitada a una carpeta.`} />
        ) : (
          <DataTable
            caption="Cuentas FTP"
            rows={users.data}
            rowKey={u => u.login}
            columns={[
              { key: 'login', label: 'Usuario', primary: true, render: u => <span className={w.mono}>{u.login}</span> },
              { key: 'home', label: 'Carpeta', render: u => <span className={w.mono}>{u.home}</span> },
              { key: 'quota', label: 'Límite', render: u => (u.quotaMb ? formatMb(u.quotaMb) : 'Sin límite') },
              {
                key: 'actions',
                label: 'Acciones',
                align: 'right',
                render: u =>
                  page.writable ? (
                    <div className={w.cellActions}>
                      <ActionForm action={deleteFtpUserAction} serviceId={sid} hidden={{ login: u.login }} submitLabel="Borrar" variant="ghost" small inline label={`Borrar la cuenta ${u.login}`} confirm={{ text: `¿Borrar la cuenta FTP ${u.login}? Los ficheros no se borran.`, confirmLabel: 'Sí, borrar' }} />
                    </div>
                  ) : '—',
              },
            ]}
          />
        )}
      </Card>

      {page.writable && users.ok && (
        <div className={`${s.grid} ${s.grid2}`}>
          <Card title="Crear una cuenta FTP">
            <ActionForm action={createFtpUserAction} serviceId={sid} submitLabel="Crear cuenta" pendingLabel="Creando…" label="Crear una cuenta FTP" testId="create-ftp">
              <Field name="login" label="Usuario" required autoComplete="off" spellCheck={false} maxLength={32} />
              <PasswordField />
              <Field name="home" label="Carpeta" defaultValue="/httpdocs" help="Solo podrá ver esta carpeta y lo que hay dentro. /httpdocs es la web." spellCheck={false} />
            </ActionForm>
          </Card>
          <Card title="Cambiar la contraseña de una cuenta">
            {users.data.length === 0 ? (
              <p className={s.muted}>Primero crea una cuenta. La contraseña del usuario principal se cambia en el Resumen.</p>
            ) : (
              <ActionForm action={changeFtpPasswordAction} serviceId={sid} submitLabel="Cambiar contraseña" label="Cambiar la contraseña de una cuenta FTP">
                <SelectField name="login" label="Cuenta" options={users.data.map(u => ({ value: u.login, label: u.login }))} />
                <PasswordField label="Nueva contraseña" />
              </ActionForm>
            )}
          </Card>
        </div>
      )}

      <div className={`${s.grid} ${s.grid2}`}>
        <Card title="Datos de conexión">
          <DefinitionList
            items={[
              { label: 'Servidor', value: <span className={w.mono}>{service.domain ? `ftp.${service.domain}` : service.serverHostname ?? '—'}</span> },
              { label: 'Puerto', value: '21 (FTP con TLS explícito)' },
              { label: 'Usuario principal', value: <span className={w.mono}>{service.username ?? '—'}</span> },
            ]}
          />
        </Card>
        <Card title="Sin FTP">
          <ul className={w.toolList}>
            <TicketTool title="Gestor de ficheros" text="Si prefieres que movamos, subamos o restauremos ficheros por ti." serviceId={sid} subject={`Gestor de ficheros · ${service.domain ?? ''}`} />
          </ul>
        </Card>
      </div>
    </div>
  );
}
