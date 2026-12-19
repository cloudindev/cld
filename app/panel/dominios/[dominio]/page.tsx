import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, DefinitionList, Notice, uiStyles as ui } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { DomainActionForm } from '@/components/panel/dominios/DomainActionForm';
import { ToggleRow, UnknownRegistrarNotice } from '@/components/panel/dominios/parts';
import s from '@/components/panel/dominios/dominios.module.css';
import { formatDate, formatMoney } from '@/lib/panel/format';
import { tldOf, tldPrices } from '@/server/dominios/availability';
import { loadDomainDetail, routeName, zoneFor } from '@/server/dominios/load';
import { canRequestRenewal, DNS_KIND_LABEL, expiryInfo, REGISTRAR_LABEL } from '@/server/dominios/view';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import { ticketLink } from '@/components/panel/soporte/ticket-link';

export const metadata: Metadata = { title: 'Dominio' };

// /panel/dominios/<dominio>/ · Resumen: caducidad, días que quedan, renovación automática, renovar y datos.
export default async function DomainSummary({ params }: { params: Promise<{ dominio: string }> }) {
  const { dominio } = await params;
  const ctx = await requirePanelContext(`/panel/dominios/${encodeURIComponent(routeName(dominio))}/`);
  const { domain, registrar, info } = await loadDomainDetail(ctx, routeName(dominio));
  const [zone, prices] = await Promise.all([zoneFor(domain).catch(() => null), tldPrices().catch(() => [])]);
  const expiry = expiryInfo(domain.expiryDate);
  const renewPrice = prices.find(p => p.tld === tldOf(domain.domain))?.renewCents ?? null;
  const writesOn = billing().writeEnabled;
  const regInfo = info?.ok ? info.data : null;

  return (
    <div className={ui.stack}>
      {registrar.resolution.kind === 'unknown' && <UnknownRegistrarNotice domainId={domain.domainId} domain={domain.domain} what="Gestión del dominio" message={registrar.resolution.kind === 'unknown' ? registrar.resolution.message : undefined} />}
      {info && !info.ok && (
        <Notice tone="warning" title="No hemos podido leer los datos del registrador">{info.message}</Notice>
      )}

      <div className={`${ui.grid} ${ui.grid2}`}>
        <Card title="Caducidad">
          <div className={ui.stack} style={{ gap: 14 }}>
            <div>
              <span className={`${s.bigDays} ${expiry.tone === 'danger' ? s.toneDanger : expiry.tone === 'warning' ? s.toneWarning : ''}`} data-testid="days-left">
                {expiry.days === null ? '—' : expiry.days < 0 ? `−${-expiry.days}` : expiry.days}
              </span>{' '}
              <span className={ui.muted}>{expiry.days === null ? '' : Math.abs(expiry.days) === 1 ? 'día' : 'días'}</span>
              <p className={ui.muted} style={{ marginTop: 6 }}>{expiry.label} · caduca el {formatDate(domain.expiryDate)}</p>
            </div>
            {canRequestRenewal(domain) ? (
              writesOn ? (
                <DomainActionForm op="renew" domain={domain.domain} submitLabel="Renovar ahora" pendingLabel="Generando factura…" testId="renew-form">
                  <label className={f.field} style={{ maxWidth: 240 }}>
                    <span className={f.label}>Periodo</span>
                    <select className={f.select} name="years" defaultValue="1">
                      {[1, 2, 3, 5].map(y => <option key={y} value={y}>{y} {y === 1 ? 'año' : 'años'}{renewPrice !== null ? ` · ${formatMoney(renewPrice * y)}` : ''}</option>)}
                    </select>
                    <span className={f.help}>Generamos la factura; el dominio se renueva en cuanto se pague.</span>
                  </label>
                </DomainActionForm>
              ) : (
                <Notice tone="warning" title="Renovar desde el panel todavía no está disponible">
                  Te enviaremos la factura de renovación antes de que caduque. Si quieres renovarlo ya, <Link href={ticketLink({ domainId: domain.domainId, subject: `Renovar ${domain.domain}` })}>abre un ticket</Link>.
                </Notice>
              )
            ) : (
              <p className={ui.muted}>Este dominio no se puede renovar ahora ({domain.status}).</p>
            )}
          </div>
        </Card>

        <Card title="Renovación automática">
          <ToggleRow
            title={domain.autoRenew ? 'Activada' : 'Desactivada'}
            text={domain.autoRenew ? 'Generamos la factura de renovación con antelación y la cobramos con tu forma de pago habitual.' : 'Tendrás que renovarlo tú. Te avisaremos por email antes de que caduque.'}
            domain={domain.domain}
            op="autorenew"
            field="enabled"
            current={domain.autoRenew}
            onLabel="Activar"
            offLabel="Desactivar"
            confirmOff="Si la desactivas, el dominio caducará si no lo renuevas a mano. ¿Seguro?"
            testId="autorenew"
          />
        </Card>
      </div>

      <Card title="Datos del dominio">
        <DefinitionList
          items={[
            { label: 'Registrado el', value: formatDate(domain.registrationDate) },
            { label: 'Próxima factura', value: `${formatDate(domain.nextDueDate)}${domain.recurringCents > 0 ? ` · ${formatMoney(domain.recurringCents)}` : ''}` },
            { label: 'Registrador', value: registrar.resolution.kind === 'provider' ? `${REGISTRAR_LABEL[registrar.resolution.name]}${registrar.resolution.source === 'discovered' ? ' (detectado)' : ''}` : 'No conectado al panel' },
            { label: 'Servidores DNS', value: zone ? <span className={s.mono}>{zone.nameservers.join(', ') || '—'}</span> : '—' },
            { label: 'Zona DNS', value: zone ? DNS_KIND_LABEL[zone.resolution.kind] : '—' },
            { label: 'Bloqueo de transferencia', value: regInfo?.locked === true ? 'Activado' : regInfo?.locked === false ? 'Desactivado' : 'Sin dato' },
            { label: 'Privacidad del whois', value: regInfo?.privacy === true ? 'Activada' : regInfo?.privacy === false ? 'Desactivada' : domain.idProtection ? 'Activada' : 'Sin dato' },
          ]}
        />
      </Card>
    </div>
  );
}
