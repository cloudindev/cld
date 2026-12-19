import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Card, DefinitionList, uiStyles as s } from '@/components/panel/ui';
import { changeHostingPasswordAction } from '@/app/panel/web-cloud/actions';
import { ActionForm, Field, PasswordField } from '@/components/panel/webcloud/ActionForm';
import { ProviderProblem, TicketTool, UsageBar, webcloudStyles as w } from '@/components/panel/webcloud/parts';
import { billingCycleLabel, formatDate, formatMoney } from '@/lib/panel/format';
import { orNotFound } from '@/server/guards/ownership';
import { hosting } from '@/server/providers';
import { load, requireHosting } from '@/server/webcloud/hosting';

export const metadata: Metadata = { title: 'Alojamiento' };

// /panel/web-cloud/alojamientos/[id]/ · Resumen: plan, servidor, PHP, SSL, consumo, contraseña del
// alojamiento (WHMCS ModuleChangePw, acción sensible) y lo que se pide por ticket. Área webcloud.
export default async function HostingSummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'hosting'));
  const { service, ref } = page;
  const overview = ref ? await load(() => hosting().overview(ref)) : null;
  const o = overview?.ok ? overview.data : null;

  return (
    <div className={s.stack}>
      <div className={`${s.grid} ${s.grid2}`}>
        <Card title="Tu plan">
          <DefinitionList
            items={[
              { label: 'Plan', value: service.productName },
              { label: 'Dominio', value: service.domain ?? '—' },
              { label: 'Servidor', value: <span className={w.mono}>{o?.serverHostname ?? service.serverHostname ?? '—'}</span> },
              { label: 'IP', value: <span className={w.mono}>{(o?.ipAddresses.length ? o.ipAddresses : [service.dedicatedIp ?? service.serverIp].filter(Boolean)).join(', ') || '—'}</span> },
              { label: 'Usuario FTP y SSH', value: <span className={w.mono}>{service.username ?? '—'}</span> },
              { label: 'PHP', value: o?.phpVersion ? `${o.phpVersion}${o.phpHandler ? ` (${o.phpHandler})` : ''}` : '—' },
              { label: 'Bases de datos', value: o?.databaseServer ?? '—' },
              { label: 'Renovación', value: `${formatDate(service.nextDueDate)} · ${formatMoney(service.recurringCents)} ${billingCycleLabel(service.billingCycle).toLowerCase()}` },
            ]}
          />
        </Card>
        <div className={s.stack}>
          <Card title="Consumo" actions={ref ? <Link href={`${page.base}consumo/`}>Ver detalle</Link> : undefined}>
            <div className={s.stack}>
              <UsageBar label="Disco" usedMb={o?.diskUsedMb ?? service.usage.diskMb} limitMb={o ? o.diskLimitMb : service.usage.diskLimitMb} />
              <UsageBar label="Tráfico este mes" usedMb={o?.trafficUsedMb ?? service.usage.bandwidthMb} limitMb={o ? o.trafficLimitMb : service.usage.bandwidthLimitMb} />
            </div>
          </Card>
          <Card title="Certificado y HTTPS" actions={ref ? <Link href={`${page.base}seguridad/`}>Gestionar</Link> : undefined}>
            {overview && !overview.ok ? (
              <ProviderProblem result={overview} serviceId={service.serviceId} what="Los datos del servidor" />
            ) : o ? (
              <DefinitionList
                items={[
                  { label: 'Certificado SSL', value: o.sslEnabled ? <Badge tone="success">{o.sslCertificate?.issuer ?? 'Instalado'}</Badge> : <Badge tone="warning">Sin certificado</Badge> },
                  { label: 'Caduca', value: formatDate(o.sslCertificate?.expiresAt ?? null) },
                  { label: 'Forzar HTTPS', value: o.forceHttps ? <Badge tone="success">Sí</Badge> : <Badge tone="neutral">No</Badge> },
                ]}
              />
            ) : (
              <p className={s.muted}>Sin datos del servidor.</p>
            )}
          </Card>
        </div>
      </div>

      {ref && (
        <div className={`${s.grid} ${s.grid2}`}>
          <Card title="Contraseña del alojamiento">
            <p className={w.sectionIntro}>Es la del usuario principal <strong className={w.mono}>{service.username ?? ''}</strong>: FTP principal y SSH. Por seguridad te pediremos confirmar que eres tú.</p>
            {page.writable ? (
              <ActionForm action={changeHostingPasswordAction} serviceId={service.serviceId} submitLabel="Cambiar contraseña" label="Cambiar la contraseña del alojamiento" testId="hosting-password">
                <PasswordField label="Nueva contraseña" />
                <Field name="confirm" type="password" label="Repite la contraseña" autoComplete="new-password" maxLength={64} help="Escríbela otra vez para evitar errores." />
              </ActionForm>
            ) : (
              <p className={s.muted}>No se puede cambiar mientras el alojamiento no esté activo.</p>
            )}
          </Card>
          <Card title="Herramientas por ticket">
            <p className={w.sectionIntro}>Estas herramientas no tienen API: no te mandamos a Plesk. Pídenoslo y lo hacemos nosotros, normalmente en el día.</p>
            <ul className={w.toolList}>
              <TicketTool title="Gestor de ficheros" text="Subir, mover o editar ficheros de la web (o usa una cuenta FTP)." serviceId={service.serviceId} subject={`Gestor de ficheros · ${service.domain ?? ''}`} />
              <TicketTool title="Acceso SSH" text="Activar el acceso por SSH o la terminal para tu usuario." serviceId={service.serviceId} subject={`Acceso SSH · ${service.domain ?? ''}`} />
            </ul>
          </Card>
        </div>
      )}
    </div>
  );
}
