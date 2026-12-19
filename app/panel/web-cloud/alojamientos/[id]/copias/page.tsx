import type { Metadata } from 'next';
import { Archive } from 'lucide-react';
import { Badge, Card, DataTable, EmptyState, OpenTicketButton, uiStyles as s } from '@/components/panel/ui';
import { createBackupAction } from '@/app/panel/web-cloud/actions';
import { ActionForm } from '@/components/panel/webcloud/ActionForm';
import { ProviderProblem, webcloudStyles as w } from '@/components/panel/webcloud/parts';
import { formatDateTime } from '@/lib/panel/format';
import { orNotFound } from '@/server/guards/ownership';
import { hosting } from '@/server/providers';
import { load, requireHosting } from '@/server/webcloud/hosting';
import { formatMb } from '@/server/webcloud/policy';

export const metadata: Metadata = { title: 'Copias de seguridad' };

// /panel/web-cloud/alojamientos/[id]/copias/ · copias del alojamiento (Plesk XML backup-manager y CLI
// pleskbackup). Restaurar sobrescribe la web y el correo: se pide por ticket (decisión 2026-12-19). Área webcloud.
export default async function HostingBackupsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'hosting'));
  const { service, ref } = page;
  if (!ref) return null;
  const backups = await load(() => hosting().listBackups(ref));
  const sid = service.serviceId;
  const KIND = { scheduled: 'Automática', manual: 'Manual' } as const;
  const STATUS = { ok: <Badge tone="success">Completa</Badge>, running: <Badge tone="info">En curso</Badge>, failed: <Badge tone="danger">Fallida</Badge> } as const;
  return (
    <div className={s.stack}>
      <Card title="Copias de seguridad" flush actions={page.writable && backups.ok ? <ActionForm action={createBackupAction} serviceId={sid} submitLabel="Hacer una copia ahora" pendingLabel="Iniciando…" variant="secondary" small inline label="Hacer una copia ahora" testId="create-backup" /> : undefined}>
        <p className={w.sectionIntro} style={{ padding: '16px 20px 0' }}>Hacemos copia de tu web, bases de datos y correo cada día. Para recuperar una, pídenosla por ticket: la restauramos nosotros para no pisar nada que no quieras.</p>
        {!backups.ok ? (
          <div style={{ padding: 20 }}><ProviderProblem result={backups} serviceId={sid} what="Las copias de seguridad" /></div>
        ) : backups.data.length === 0 ? (
          <EmptyState icon={<Archive size={26} />} title="Todavía no hay copias" text="La primera copia automática se hace esta noche." />
        ) : (
          <DataTable
            caption="Copias de seguridad"
            rows={backups.data}
            rowKey={b => b.id}
            columns={[
              { key: 'date', label: 'Fecha', nowrap: true, primary: true, render: b => formatDateTime(b.createdAt) },
              { key: 'kind', label: 'Tipo', render: b => KIND[b.kind] },
              { key: 'size', label: 'Tamaño', render: b => formatMb(b.sizeMb) },
              { key: 'status', label: 'Estado', render: b => STATUS[b.status] },
              { key: 'restore', label: 'Restaurar', align: 'right', render: b => (b.status === 'ok' ? <OpenTicketButton serviceId={sid} small label="Pedir restauración" subject={`Restaurar la copia del ${formatDateTime(b.createdAt)} · ${service.domain ?? ''}`} /> : '—') },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
