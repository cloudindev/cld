import type { Metadata } from 'next';
import { buttonClass, Card, DataTable, EmptyState, ErrorState, Notice, uiStyles as ui, WritesDisabledNotice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { DomainActionForm } from '@/components/panel/dominios/DomainActionForm';
import { ExternalDnsNotice, Unavailable } from '@/components/panel/dominios/parts';
import { RecordFields } from '@/components/panel/dominios/RecordFields';
import s from '@/components/panel/dominios/dominios.module.css';
import { attempt, loadDomainDetail, routeName, zoneFor } from '@/server/dominios/load';
import { MAIL_TEMPLATES } from '@/server/dominios/templates';
import { DNS_KIND_LABEL, recordTypesFor } from '@/server/dominios/view';
import { requirePanelContext } from '@/server/panel/context';
import type { DnsRecord } from '@/server/providers/dns/types';

export const metadata: Metadata = { title: 'Zona DNS' };

const ORDER: Record<string, number> = { NS: 0, A: 1, AAAA: 2, CNAME: 3, MX: 4, TXT: 5, SRV: 6, CAA: 7 };

// /panel/dominios/<dominio>/zona/ · registros DNS (A, AAAA, CNAME, MX, TXT, SRV, CAA), plantillas de correo y
// restaurar la zona. Dónde se cambia lo decide `zoneFor` (servidores DNS del dominio).
export default async function ZonePage({ params }: { params: Promise<{ dominio: string }> }) {
  const { dominio } = await params;
  const ctx = await requirePanelContext(`/panel/dominios/${encodeURIComponent(routeName(dominio))}/zona/`);
  const { domain } = await loadDomainDetail(ctx, routeName(dominio));
  const zone = await attempt('zone', () => zoneFor(domain));
  if (!zone.ok) return <Card><ErrorState message={zone.message} /></Card>;

  const { provider, resolution } = zone.data;
  // Dominio no activo: ni registros (aunque sean públicos) ni formularios; solo la explicación.
  if (resolution.reason === 'inactive') return <ExternalDnsNotice reason={resolution.reason} domainId={domain.domainId} domain={domain.domain} />;
  const records = await attempt('records', () => provider.listRecords(domain.domain));
  const types = recordTypesFor(provider.kind);
  const editable = !provider.readOnly && provider.writeEnabled && provider.capabilities.includes('records');
  const sorted = records.ok ? [...records.data].sort((a, b) => (ORDER[a.type] ?? 9) - (ORDER[b.type] ?? 9) || a.host.localeCompare(b.host)) : [];

  return (
    <div className={ui.stack}>
      {provider.readOnly ? (
        <ExternalDnsNotice reason={resolution.reason} domainId={domain.domainId} domain={domain.domain} />
      ) : (
        <p className={ui.muted}>Zona gestionada en: <strong>{DNS_KIND_LABEL[provider.kind]}</strong>. Los cambios tardan de unos minutos a unas horas en verse en todo internet.</p>
      )}
      {!provider.readOnly && !provider.writeEnabled && records.ok && <WritesDisabledNotice what="Cambiar la zona DNS" />}

      <Card title="Registros" flush>
        {!records.ok ? (
          records.kind === 'not_configured' || records.kind === 'permission_denied' ? (
            <div className={ui.cardBody}>
              <Unavailable title="La zona todavía no se puede ver desde el panel" domainId={domain.domainId} subject={`Zona DNS · ${domain.domain}`}>{records.message}</Unavailable>
            </div>
          ) : (
            <ErrorState message={records.message} />
          )
        ) : sorted.length === 0 ? (
          <EmptyState title="La zona no tiene registros" text={editable ? 'Añade el primero más abajo o aplica una plantilla.' : undefined} />
        ) : (
          <DataTable<DnsRecord>
            caption="Registros de la zona DNS"
            rows={sorted}
            rowKey={r => r.id}
            columns={[
              { key: 'h', label: 'Nombre', primary: true, render: r => <span className={s.mono}>{r.host}</span> },
              { key: 't', label: 'Tipo', render: r => <span className={s.typeBadge}>{r.type}</span> },
              { key: 'v', label: 'Valor', render: r => <span className={s.recordValue}>{r.priority !== null && r.priority !== undefined ? `${r.priority} ` : ''}{r.value}</span> },
              { key: 'ttl', label: 'TTL', render: r => r.ttl },
              {
                key: 'a',
                label: 'Acciones',
                align: 'right',
                render: r =>
                  r.readOnly || !editable ? (
                    <span className={ui.muted}>{r.readOnly ? 'Fijo' : '—'}</span>
                  ) : (
                    <div className={s.rowActions}>
                      <details className={s.editRow}>
                        <summary className={buttonClass('secondary', true)}>Editar</summary>
                        <div className={s.editPanel}>
                          <DomainActionForm op="record.update" domain={domain.domain} hidden={{ id: r.id }} submitLabel="Guardar cambios" small>
                            <RecordFields types={types} initial={{ type: r.type, host: r.host, value: r.value, ttl: r.ttl, priority: r.priority }} />
                          </DomainActionForm>
                        </div>
                      </details>
                      <DomainActionForm op="record.delete" domain={domain.domain} inline hidden={{ id: r.id }} submitLabel="Borrar" variant="secondary" small confirmText={`¿Borrar el registro ${r.type} de ${r.host}?`} testId={`delete-${r.type}-${r.host}`} />
                    </div>
                  ),
              },
            ]}
          />
        )}
      </Card>

      {editable && (
        <>
          <Card title="Añadir registro">
            <DomainActionForm op="record.add" domain={domain.domain} submitLabel="Añadir registro" testId="add-record">
              <RecordFields types={types} />
            </DomainActionForm>
          </Card>

          <Card title="Plantillas de correo">
            <p className={ui.muted} style={{ marginBottom: 14 }}>Pone los registros que pide cada proveedor y quita los MX y el SPF anteriores. Después añade el TXT de verificación que te den.</p>
            <div className={s.templates}>
              {MAIL_TEMPLATES.map(t => (
                <div key={t.id} className={s.template}>
                  <p className={s.templateTitle}>{t.label}</p>
                  <p className={s.sub}>{t.description}</p>
                  <DomainActionForm op="zone.template" domain={domain.domain} hidden={{ template: t.id }} submitLabel={`Aplicar ${t.label}`} variant="secondary" small confirmText={`Se cambiarán los MX y el SPF de ${domain.domain} para usar ${t.label}. El correo actual dejará de recibir. ¿Seguir?`} testId={`template-${t.id}`} />
                </div>
              ))}
            </div>
          </Card>

          {provider.capabilities.includes('reset') && (
            <Card title="Restaurar la zona por defecto">
              <DomainActionForm op="zone.reset" domain={domain.domain} submitLabel="Restaurar zona" variant="danger" confirmText="Se borrarán todos los registros y se pondrán los de por defecto. ¿Seguro?">
                <Notice tone="warning">Borra todos los registros que hayas creado y deja la zona como recién creada. Te pediremos la contraseña.</Notice>
                <label className={f.field} style={{ maxWidth: 320 }}>
                  <span className={f.label}>Escribe RESTAURAR para confirmar</span>
                  <input className={f.input} name="confirm" autoComplete="off" required pattern="RESTAURAR" />
                </label>
              </DomainActionForm>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
