import type { Metadata } from 'next';
import { Card, DataTable, EmptyState, ErrorState, Notice, uiStyles as ui, WritesDisabledNotice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { DomainActionForm, FieldError } from '@/components/panel/dominios/DomainActionForm';
import { NameserversFields } from '@/components/panel/dominios/NameserversFields';
import { Unavailable, UnknownRegistrarNotice } from '@/components/panel/dominios/parts';
import s from '@/components/panel/dominios/dominios.module.css';
import { attempt, loadDomainDetail, routeName, zoneFor } from '@/server/dominios/load';
import { CLOUDIN_NAMESERVERS } from '@/server/dominios/validation';
import { DNS_KIND_LABEL } from '@/server/dominios/view';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: 'Servidores DNS' };

// /panel/dominios/<dominio>/dns/ · servidores DNS del dominio en su registrador y glue records.
export default async function NameserversPage({ params }: { params: Promise<{ dominio: string }> }) {
  const { dominio } = await params;
  const ctx = await requirePanelContext(`/panel/dominios/${encodeURIComponent(routeName(dominio))}/dns/`);
  const { domain, registrar } = await loadDomainDetail(ctx, routeName(dominio));
  const zone = await zoneFor(domain).catch(() => null);
  const p = registrar.provider;

  if (!p) {
    return (
      <div className={ui.stack}>
        <UnknownRegistrarNotice domainId={domain.domainId} domain={domain.domain} what="Cambiar servidores DNS" message={registrar.resolution.kind === 'unknown' ? registrar.resolution.message : undefined} />
        <Card title="Servidores DNS actuales">
          <ul className={s.nsList}>{(zone?.nameservers ?? domain.nameservers).map(n => <li key={n} className={s.mono}>{n}</li>)}</ul>
        </Card>
      </div>
    );
  }

  const [nameservers, glue] = await Promise.all([
    attempt('nameservers', () => p.getNameservers(domain.domain)),
    p.capabilities.includes('glue') ? attempt('glue', () => p.listGlueRecords(domain.domain)) : Promise.resolve(null),
  ]);
  const canEdit = p.capabilities.includes('nameservers');

  return (
    <div className={ui.stack}>
      <Card title="Servidores DNS">
        {!nameservers.ok ? (
          <ErrorState message={nameservers.message} />
        ) : (
          <div className={ui.stack} style={{ gap: 16 }}>
            <p className={ui.muted}>
              Los servidores DNS dicen dónde está la zona del dominio (sus registros A, MX, TXT…). Con los de Cloudin
              ({CLOUDIN_NAMESERVERS.join(' y ')}) la gestionas en la pestaña «Zona DNS».
              {zone && <> Ahora mismo: <strong>{DNS_KIND_LABEL[zone.resolution.kind]}</strong>.</>}
            </p>
            {!canEdit ? (
              <Unavailable title="No se pueden cambiar desde el panel" domainId={domain.domainId} subject={`Servidores DNS · ${domain.domain}`}>Este registrador no permite cambiarlos por API.</Unavailable>
            ) : !p.writeEnabled ? (
              <>
                <ul className={s.nsList}>{nameservers.data.map(n => <li key={n} className={s.mono}>{n}</li>)}</ul>
                <WritesDisabledNotice what="Cambiar los servidores DNS" />
              </>
            ) : (
              <DomainActionForm op="nameservers" domain={domain.domain} submitLabel="Guardar servidores DNS" confirmText="Cambiar los servidores DNS puede dejar la web y el correo sin funcionar unas horas si los nuevos no tienen la zona. ¿Seguir?" testId="nameservers-form">
                <NameserversFields initial={nameservers.data} cloudin={CLOUDIN_NAMESERVERS} />
                <p className={f.help}>Por seguridad te pediremos la contraseña antes de guardar.</p>
              </DomainActionForm>
            )}
          </div>
        )}
      </Card>

      {glue && (
        <Card title="Servidores DNS propios (glue records)" flush>
          {!glue.ok ? (
            <ErrorState message={glue.message} />
          ) : (
            <>
              {glue.data.length === 0 ? (
                <EmptyState title="Sin servidores DNS propios" text={`Solo hacen falta si quieres usar servidores como ns1.${domain.domain}.`} />
              ) : (
                <DataTable
                  caption="Glue records"
                  rows={glue.data}
                  rowKey={g => g.host}
                  columns={[
                    { key: 'h', label: 'Servidor', primary: true, render: g => <span className={s.mono}>{g.host}</span> },
                    { key: 'ip', label: 'IP', render: g => <span className={s.mono}>{g.ips.join(', ')}</span> },
                    {
                      key: 'x', label: 'Acciones', align: 'right',
                      render: g => (p.removeGlueRecord && p.writeEnabled ? <DomainActionForm op="glue.remove" domain={domain.domain} inline hidden={{ host: g.host }} submitLabel="Quitar" variant="danger" small confirmText={`¿Quitar ${g.host}?`} /> : null),
                    },
                  ]}
                />
              )}
              {p.addGlueRecord && (
                <div className={ui.cardBody}>
                  {p.writeEnabled ? (
                    <DomainActionForm op="glue.add" domain={domain.domain} submitLabel="Crear servidor DNS propio" variant="secondary">
                      <div className={s.grid3}>
                        <label className={f.field}><span className={f.label}>Nombre</span><input className={f.input} name="host" placeholder={`ns1.${domain.domain}`} required /><FieldError name="host" /></label>
                        <label className={f.field}><span className={f.label}>IPv4</span><input className={f.input} name="ipv4" required inputMode="decimal" /><FieldError name="ipv4" /></label>
                        <label className={f.field}><span className={f.label}>IPv6 (opcional)</span><input className={f.input} name="ipv6" /><FieldError name="ipv6" /></label>
                      </div>
                    </DomainActionForm>
                  ) : (
                    <WritesDisabledNotice what="Crear servidores DNS propios" />
                  )}
                </div>
              )}
            </>
          )}
        </Card>
      )}
      {zone?.source === 'public' && zone.nameservers.join(',') !== domain.nameservers.join(',') && (
        <Notice tone="info">Los servidores DNS que vemos en internet no coinciden con los que tenemos anotados; la zona se gestiona según los de internet.</Notice>
      )}
    </div>
  );
}
