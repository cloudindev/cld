import type { Metadata } from 'next';
import { Card, uiStyles as s } from '@/components/panel/ui';
import { ProviderProblem, TicketTool, UsageBar, webcloudStyles as w } from '@/components/panel/webcloud/parts';
import { orNotFound } from '@/server/guards/ownership';
import { hosting } from '@/server/providers';
import type { HostingUsage } from '@/server/providers/hosting/types';
import { load, requireHosting } from '@/server/webcloud/hosting';
import { formatMb } from '@/server/webcloud/policy';

export const metadata: Metadata = { title: 'Consumo' };

const PART: Record<HostingUsage['breakdown'][number]['key'], { label: string; color: string }> = {
  web: { label: 'Web', color: '#09c1b8' },
  mail: { label: 'Correo', color: '#0044eb' },
  databases: { label: 'Bases de datos', color: '#5b7bfb' },
  logs: { label: 'Registros', color: '#e0a100' },
  backups: { label: 'Copias', color: '#01213a' },
  other: { label: 'Otros', color: '#8a99a8' },
};

const RESOURCE: Record<HostingUsage['resources'][number]['key'], string> = {
  mailboxes: 'Buzones',
  databases: 'Bases de datos',
  ftp: 'Cuentas FTP',
  subdomains: 'Subdominios',
  aliases: 'Alias de dominio',
};

// /panel/web-cloud/alojamientos/[id]/consumo/ · disco, tráfico, desglose y recursos del plan (Plesk XML
// webspace: gen_info, limits, stat, disk_usage). Las estadísticas de visitas (AWStats) van por ticket. Área webcloud.
export default async function HostingUsagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'hosting'));
  const { service, ref } = page;
  if (!ref) return null;
  const usage = await load(() => hosting().usage(ref));
  const sid = service.serviceId;
  if (!usage.ok) return <Card title="Consumo"><ProviderProblem result={usage} serviceId={sid} what="El consumo" /></Card>;
  const u = usage.data;
  const parts = u.breakdown.filter(p => p.usedMb > 0);
  const total = parts.reduce((n, p) => n + p.usedMb, 0);
  return (
    <div className={s.stack}>
      <div className={`${s.grid} ${s.grid2}`}>
        <Card title="Disco">
          <div className={s.stack}>
            <UsageBar label="Espacio usado" usedMb={u.diskUsedMb} limitMb={u.diskLimitMb} />
            {total > 0 && (
              <>
                <div className={w.stacked} role="img" aria-label={`Reparto del disco: ${parts.map(p => `${PART[p.key].label} ${formatMb(p.usedMb)}`).join(', ')}`}>
                  {parts.map(p => <span key={p.key} style={{ width: `${(p.usedMb / total) * 100}%`, background: PART[p.key].color }} />)}
                </div>
                <ul className={w.legend}>
                  {parts.map(p => (
                    <li key={p.key}><span className={w.swatch} style={{ background: PART[p.key].color }} aria-hidden="true" />{PART[p.key].label}: <strong>{formatMb(p.usedMb)}</strong></li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </Card>
        <Card title="Tráfico">
          <div className={s.stack}>
            <UsageBar label="Este mes" usedMb={u.trafficUsedMb} limitMb={u.trafficLimitMb} />
            <p className={s.muted} style={{ margin: 0 }}>Se reinicia el día 1 de cada mes.</p>
          </div>
        </Card>
      </div>
      <Card title="Recursos del plan">
        <div className={`${s.grid} ${s.grid3}`}>
          {u.resources.map(r => <UsageBar key={r.key} label={RESOURCE[r.key]} unit="count" used={r.used} limit={r.limit} />)}
        </div>
      </Card>
      <Card title="Estadísticas de visitas">
        <ul className={w.toolList}>
          <TicketTool title="Informe de visitas (AWStats)" text="Te enviamos el informe de visitas del mes que quieras." serviceId={sid} subject={`Estadísticas de visitas · ${service.domain ?? ''}`} />
        </ul>
      </Card>
    </div>
  );
}
