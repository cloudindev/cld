// Correo de un alojamiento o de un plan de correo (servidor): lista de buzones, alta y ficha de cada buzón.
import { notFound } from 'next/navigation';
import { Inbox } from 'lucide-react';
import { Badge, Card, DataTable, DefinitionList, EmptyState, Notice, uiStyles as s } from '@/components/panel/ui';
import {
  changeMailboxPasswordAction,
  createMailboxAction,
  deleteMailboxAction,
  updateMailboxAliasesAction,
  updateMailboxAntispamAction,
  updateMailboxAutoresponderAction,
  updateMailboxForwardingAction,
  updateMailboxQuotaAction,
} from '@/app/panel/web-cloud/actions';
import { hosting } from '@/server/providers';
import { load, type HostingPage } from '@/server/webcloud/hosting';
import { formatMb, mailboxFromParam } from '@/server/webcloud/policy';
import { ActionForm, CheckField, Field, PasswordField, SelectField, TextAreaField } from './ActionForm';
import { ProviderProblem, UsageBar, webcloudStyles as w } from './parts';

const QUOTAS = [
  { value: '', label: 'El máximo de tu plan' },
  { value: '1024', label: '1 GB' },
  { value: '2048', label: '2 GB' },
  { value: '5120', label: '5 GB' },
  { value: '10240', label: '10 GB' },
];

export function mailboxHref(page: HostingPage, address: string): string {
  const q = `buzon/?direccion=${encodeURIComponent(address)}`;
  return page.section === 'email' ? `${page.base}${q}` : `${page.base}correo/${q}`;
}

export async function MailboxesView({ page }: { page: HostingPage }) {
  const { service, ref } = page;
  if (!ref) return null;
  const result = await load(() => hosting().listMailboxes(ref));
  const domain = ref.domain;
  return (
    <div className={s.stack}>
      <Card title="Buzones" flush actions={result.ok ? <span className={s.muted}>{result.data.length} {result.data.length === 1 ? 'buzón' : 'buzones'}</span> : undefined}>
        {!result.ok ? (
          <div style={{ padding: 20 }}><ProviderProblem result={result} serviceId={service.serviceId} what="El correo" /></div>
        ) : result.data.length === 0 ? (
          <EmptyState icon={<Inbox size={26} />} title="Todavía no hay buzones" text={`Crea el primero, por ejemplo info@${domain}.`} />
        ) : (
          <DataTable
            caption="Buzones de correo"
            rows={result.data}
            rowKey={m => m.address}
            columns={[
              // <a> y no <Link>: la navegación del router de Next a esta ficha (con ?direccion=) se abortaba.
              { key: 'address', label: 'Buzón', primary: true, render: m => <a href={mailboxHref(page, m.address)}>{m.address}</a> },
              { key: 'usage', label: 'Espacio', render: m => <span>{formatMb(m.usedMb)}{m.quotaMb ? ` de ${formatMb(m.quotaMb)}` : ''}</span> },
              {
                key: 'extras',
                label: 'Opciones',
                render: m => (
                  <span className={w.chips}>
                    {m.aliases.length > 0 && <Badge tone="neutral">{m.aliases.length} {m.aliases.length === 1 ? 'alias' : 'alias'}</Badge>}
                    {m.forwarding.enabled && <Badge tone="info">Reenvío</Badge>}
                    {m.autoresponder.enabled && <Badge tone="warning">Autorrespuesta</Badge>}
                    {m.antispam ? <Badge tone="success">Antispam</Badge> : <Badge tone="neutral">Sin antispam</Badge>}
                    {!m.enabled && <Badge tone="danger">Desactivado</Badge>}
                  </span>
                ),
              },
              { key: 'go', label: 'Gestionar', align: 'right', render: m => <a href={mailboxHref(page, m.address)} aria-label={`Gestionar ${m.address}`}>Gestionar</a> },
            ]}
          />
        )}
      </Card>

      <div className={`${s.grid} ${s.grid2}`}>
        <Card title="Crear un buzón">
          {page.writable ? (
            <ActionForm action={createMailboxAction} serviceId={service.serviceId} submitLabel="Crear buzón" pendingLabel="Creando…" label="Crear un buzón" testId="create-mailbox">
              <Field name="localPart" label="Dirección" required autoComplete="off" spellCheck={false} maxLength={64} help={`Se creará como nombre@${domain}`} />
              <PasswordField />
              <SelectField name="quotaMb" label="Tamaño" options={QUOTAS} defaultValue="2048" />
            </ActionForm>
          ) : (
            <p className={s.muted}>No se pueden crear buzones mientras el alojamiento no esté activo.</p>
          )}
        </Card>
        <Card title="Configura tu correo">
          <p className={w.sectionIntro}>Datos para Outlook, Thunderbird, Apple Mail o el móvil. El usuario es la dirección completa.</p>
          <DefinitionList
            items={[
              { label: 'Entrante (IMAP)', value: <span className={w.mono}>mail.{domain} · puerto 993 · SSL</span> },
              { label: 'Entrante (POP3)', value: <span className={w.mono}>mail.{domain} · puerto 995 · SSL</span> },
              { label: 'Saliente (SMTP)', value: <span className={w.mono}>mail.{domain} · puerto 465 · SSL</span> },
              { label: 'Webmail', value: <a href={`https://webmail.${domain}`} target="_blank" rel="noopener noreferrer">webmail.{domain}<span className="sr-only"> (se abre en otra pestaña)</span></a> },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}

export async function MailboxEditor({ page, rawAddress }: { page: HostingPage; rawAddress: string }) {
  const { service, ref } = page;
  const address = mailboxFromParam(rawAddress);
  if (!ref || !address) notFound();
  const result = await load(() => hosting().listMailboxes(ref));
  if (!result.ok) return <ProviderProblem result={result} serviceId={service.serviceId} what="El correo" />;
  // Solo los buzones de ESTA suscripción: uno de otro alojamiento (o de otro cliente) no aparece → 404.
  const m = result.data.find(x => x.address === address);
  if (!m) notFound();
  const local = m.address.split('@')[0]!;
  const sid = service.serviceId;
  const hidden = { address: m.address };
  // Las claves vuelven a montar los formularios cuando cambian los datos (sus valores por defecto).
  const version = JSON.stringify(m);
  const disabled = !page.writable;
  return (
    <div className={s.stack}>
      <Card title="Resumen del buzón">
        <div className={s.stack}>
          <UsageBar label="Espacio usado" usedMb={m.usedMb} limitMb={m.quotaMb} />
          <DefinitionList
            items={[
              { label: 'Dirección', value: <span className={w.mono}>{m.address}</span> },
              { label: 'Estado', value: m.enabled ? <Badge tone="success">Activo</Badge> : <Badge tone="danger">Desactivado</Badge> },
              { label: 'Alias', value: m.aliases.length ? <span className={w.chips}>{m.aliases.map(a => <span key={a} className={w.chip}>{a}</span>)}</span> : '—' },
              { label: 'Webmail', value: <a href={`https://webmail.${ref.domain}`} target="_blank" rel="noopener noreferrer">Abrir el webmail<span className="sr-only"> (se abre en otra pestaña)</span></a> },
            ]}
          />
        </div>
      </Card>

      {disabled ? (
        <Notice tone="warning">Mientras el alojamiento no esté activo no se puede cambiar este buzón.</Notice>
      ) : (
        <>
          <div className={`${s.grid} ${s.grid2}`}>
            <Card title="Contraseña">
              <ActionForm action={changeMailboxPasswordAction} serviceId={sid} hidden={hidden} submitLabel="Cambiar contraseña" label="Cambiar la contraseña del buzón">
                <PasswordField label="Nueva contraseña" />
              </ActionForm>
            </Card>
            <Card title="Tamaño">
              <ActionForm key={version} action={updateMailboxQuotaAction} serviceId={sid} hidden={hidden} submitLabel="Guardar tamaño" label="Tamaño del buzón">
                <SelectField name="quotaMb" label="Tamaño máximo" options={QUOTAS} defaultValue={m.quotaMb ? String(m.quotaMb) : ''} />
              </ActionForm>
            </Card>
          </div>

          <div className={`${s.grid} ${s.grid2}`}>
            <Card title="Alias">
              <ActionForm key={version} action={updateMailboxAliasesAction} serviceId={sid} hidden={hidden} submitLabel="Guardar alias" label="Alias del buzón">
                <Field name="aliases" label="Otras direcciones que llegan a este buzón" defaultValue={m.aliases.map(a => a.split('@')[0]).join(', ')} help={`Solo la parte de antes de la @, separadas por comas. Ej.: hola, ventas → hola@${ref.domain}`} autoComplete="off" spellCheck={false} />
              </ActionForm>
            </Card>
            <Card title="Filtro antispam">
              <ActionForm key={version} action={updateMailboxAntispamAction} serviceId={sid} hidden={hidden} submitLabel="Guardar" label="Filtro antispam">
                <p className={w.sectionIntro}>Marca como spam el correo sospechoso antes de que llegue a tu bandeja.</p>
                <CheckField name="enabled" label="Activar el filtro antispam" defaultChecked={m.antispam} />
              </ActionForm>
            </Card>
          </div>

          <div className={`${s.grid} ${s.grid2}`}>
            <Card title="Reenvío">
              <ActionForm key={version} action={updateMailboxForwardingAction} serviceId={sid} hidden={hidden} submitLabel="Guardar reenvío" label="Reenvío del buzón">
                <CheckField name="enabled" label="Reenviar el correo que llega" defaultChecked={m.forwarding.enabled} />
                <TextAreaField name="addresses" label="Reenviar a" rows={3} defaultValue={m.forwarding.addresses.join('\n')} help="Una dirección por línea (máximo 10). Se guarda también una copia en este buzón." />
              </ActionForm>
            </Card>
            <Card title="Respuesta automática">
              <ActionForm key={version} action={updateMailboxAutoresponderAction} serviceId={sid} hidden={hidden} submitLabel="Guardar respuesta" label="Respuesta automática">
                <CheckField name="enabled" label="Responder automáticamente (vacaciones, ausencias…)" defaultChecked={m.autoresponder.enabled} />
                <Field name="subject" label="Asunto" defaultValue={m.autoresponder.subject ?? 'Fuera de la oficina'} maxLength={200} />
                <TextAreaField name="text" label="Mensaje" defaultValue={m.autoresponder.text ?? ''} maxLength={4000} />
              </ActionForm>
            </Card>
          </div>

          <Card title="Borrar el buzón">
            <p className={w.sectionIntro}>Se borran el buzón {m.address} y todos sus mensajes. No se puede deshacer. Por seguridad te pediremos que confirmes que eres tú.</p>
            <ActionForm
              action={deleteMailboxAction}
              serviceId={sid}
              hidden={hidden}
              afterOk={page.section === 'email' ? page.base : `${page.base}correo/`}
              submitLabel="Borrar buzón"
              pendingLabel="Borrando…"
              variant="danger"
              confirm={{ text: `¿Borrar ${local}@${ref.domain} y todos sus mensajes? No se puede deshacer.`, confirmLabel: 'Sí, borrar el buzón' }}
              label="Borrar el buzón"
              testId="delete-mailbox"
            />
          </Card>
        </>
      )}
    </div>
  );
}
