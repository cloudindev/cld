import type { Metadata } from 'next';
import { Database as DatabaseIcon } from 'lucide-react';
import { Card, DataTable, DefinitionList, EmptyState, uiStyles as s } from '@/components/panel/ui';
import { changeDatabaseUserPasswordAction, createDatabaseAction, createDatabaseUserAction, deleteDatabaseAction, deleteDatabaseUserAction } from '@/app/panel/web-cloud/actions';
import { ActionForm, Field, PasswordField, SelectField } from '@/components/panel/webcloud/ActionForm';
import { ProviderProblem, TicketTool, webcloudStyles as w } from '@/components/panel/webcloud/parts';
import { orNotFound } from '@/server/guards/ownership';
import { hosting } from '@/server/providers';
import { load, requireHosting } from '@/server/webcloud/hosting';

export const metadata: Metadata = { title: 'Bases de datos' };

// /panel/web-cloud/alojamientos/[id]/bases-de-datos/ · bases de datos y usuarios (Plesk REST /databases,
// /dbusers). phpMyAdmin no tiene API: ticket. Borrar es sensible (confirmar identidad). Área webcloud.
export default async function HostingDatabasesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'hosting'));
  const { service, ref } = page;
  if (!ref) return null;
  const [dbs, users] = await Promise.all([load(() => hosting().listDatabases(ref)), load(() => hosting().listDatabaseUsers(ref))]);
  const sid = service.serviceId;
  const dbName = (dbId: number) => (dbs.ok ? dbs.data.find(d => d.id === dbId)?.name : null) ?? `#${dbId}`;
  return (
    <div className={s.stack}>
      <Card title="Bases de datos" flush>
        {!dbs.ok ? (
          <div style={{ padding: 20 }}><ProviderProblem result={dbs} serviceId={sid} what="Las bases de datos" /></div>
        ) : dbs.data.length === 0 ? (
          <EmptyState icon={<DatabaseIcon size={26} />} title="No hay bases de datos" text="Crea una para tu web o tienda. Si instalas WordPress desde Apps se crea sola." />
        ) : (
          <DataTable
            caption="Bases de datos"
            rows={dbs.data}
            rowKey={d => d.id}
            columns={[
              { key: 'name', label: 'Nombre', primary: true, render: d => <span className={w.mono}>{d.name}</span> },
              { key: 'type', label: 'Tipo', render: d => (d.type === 'mysql' ? 'MySQL / MariaDB' : 'PostgreSQL') },
              { key: 'server', label: 'Servidor', render: d => <span className={w.mono}>{d.server}</span> },
              { key: 'users', label: 'Usuarios', render: d => (d.users.length ? <span className={w.chips}>{d.users.map(u => <span key={u} className={w.chip}>{u}</span>)}</span> : '—') },
              {
                key: 'actions',
                label: 'Acciones',
                align: 'right',
                render: d =>
                  page.writable ? (
                    <div className={w.cellActions}>
                      <ActionForm action={deleteDatabaseAction} serviceId={sid} hidden={{ databaseId: d.id }} submitLabel="Borrar" variant="ghost" small inline label={`Borrar la base de datos ${d.name}`} confirm={{ text: `¿Borrar ${d.name} y todos sus datos? No se puede deshacer.`, confirmLabel: 'Sí, borrar' }} />
                    </div>
                  ) : '—',
              },
            ]}
          />
        )}
      </Card>

      <Card title="Usuarios de bases de datos" flush>
        {!users.ok ? (
          <div style={{ padding: 20 }}><ProviderProblem result={users} serviceId={sid} what="Los usuarios de bases de datos" /></div>
        ) : users.data.length === 0 ? (
          <EmptyState title="No hay usuarios" text="Cada base de datos necesita un usuario para que tu web se conecte." />
        ) : (
          <DataTable
            caption="Usuarios de bases de datos"
            rows={users.data}
            rowKey={u => u.id}
            columns={[
              { key: 'login', label: 'Usuario', primary: true, render: u => <span className={w.mono}>{u.login}</span> },
              { key: 'db', label: 'Base de datos', render: u => <span className={w.mono}>{dbName(u.databaseId)}</span> },
              {
                key: 'actions',
                label: 'Acciones',
                align: 'right',
                render: u =>
                  page.writable ? (
                    <div className={w.cellActions}>
                      <ActionForm action={deleteDatabaseUserAction} serviceId={sid} hidden={{ userId: u.id }} submitLabel="Borrar" variant="ghost" small inline label={`Borrar el usuario ${u.login}`} confirm={{ text: `¿Borrar el usuario ${u.login}? Si tu web lo usa, dejará de conectarse.`, confirmLabel: 'Sí, borrar' }} />
                    </div>
                  ) : '—',
              },
            ]}
          />
        )}
      </Card>

      {page.writable && dbs.ok && (
        <div className={`${s.grid} ${s.grid3}`}>
          <Card title="Crear una base de datos">
            <ActionForm action={createDatabaseAction} serviceId={sid} submitLabel="Crear" pendingLabel="Creando…" label="Crear una base de datos" testId="create-database">
              <Field name="name" label="Nombre" required autoComplete="off" spellCheck={false} maxLength={64} help="Letras, números y guiones bajos." />
              <input type="hidden" name="type" value="mysql" />
            </ActionForm>
          </Card>
          <Card title="Añadir un usuario">
            {dbs.data.length === 0 ? (
              <p className={s.muted}>Primero crea una base de datos.</p>
            ) : (
              <ActionForm action={createDatabaseUserAction} serviceId={sid} submitLabel="Añadir usuario" pendingLabel="Creando…" label="Añadir un usuario de base de datos">
                <SelectField name="databaseId" label="Base de datos" options={dbs.data.map(d => ({ value: String(d.id), label: d.name }))} />
                <Field name="login" label="Usuario" required autoComplete="off" spellCheck={false} maxLength={32} />
                <PasswordField />
              </ActionForm>
            )}
          </Card>
          <Card title="Cambiar una contraseña">
            {!users.ok || users.data.length === 0 ? (
              <p className={s.muted}>No hay usuarios todavía.</p>
            ) : (
              <ActionForm action={changeDatabaseUserPasswordAction} serviceId={sid} submitLabel="Cambiar contraseña" label="Cambiar la contraseña de un usuario de base de datos">
                <SelectField name="userId" label="Usuario" options={users.data.map(u => ({ value: String(u.id), label: u.login }))} />
                <PasswordField label="Nueva contraseña" />
              </ActionForm>
            )}
          </Card>
        </div>
      )}

      <div className={`${s.grid} ${s.grid2}`}>
        <Card title="Conectar tu web">
          <DefinitionList
            items={[
              { label: 'Servidor', value: <span className={w.mono}>localhost</span> },
              { label: 'Puerto', value: '3306 (MySQL / MariaDB)' },
              { label: 'Desde fuera', value: 'El acceso remoto está cerrado por seguridad; pídelo por ticket si lo necesitas.' },
            ]}
          />
        </Card>
        <Card title="Por ticket">
          <ul className={w.toolList}>
            <TicketTool title="phpMyAdmin" text="Consultas, importar o exportar una base de datos: lo hacemos por ti." serviceId={sid} subject={`phpMyAdmin · ${service.domain ?? ''}`} />
          </ul>
        </Card>
      </div>
    </div>
  );
}
