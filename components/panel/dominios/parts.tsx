// Piezas de servidor del área «dominios»: avisos estándar (registrador desconocido, DNS externo,
// función no disponible) y la fila de un interruptor con su formulario.
import { Notice, OpenTicketButton } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { EXTERNAL_DNS_MESSAGE, type DnsResolution } from '@/server/providers/dns/resolve';
import { UNKNOWN_REGISTRAR_MESSAGE } from '@/server/providers/registrar/resolve';
import { DomainActionForm } from './DomainActionForm';
import s from './dominios.module.css';

/** Sin registrador: desconocido, o dominio no activo (`message` = INACTIVE_DOMAIN_MESSAGE de `registrarFor`). */
export function UnknownRegistrarNotice({ domainId, domain, what, message }: { domainId: number; domain: string; what: string; message?: string }) {
  const inactive = !!message && message !== UNKNOWN_REGISTRAR_MESSAGE;
  return (
    <Notice tone="warning" title={inactive ? 'Dominio no activo' : 'Registrador no conectado al panel'}>
      <p>{inactive ? message : UNKNOWN_REGISTRAR_MESSAGE}</p>
      <div className={f.actions} style={{ marginTop: 10 }}>
        <OpenTicketButton domainId={domainId} subject={`${what} · ${domain}`} small />
      </div>
    </Notice>
  );
}

export function ExternalDnsNotice({ reason, domainId, domain }: { reason: DnsResolution['reason']; domainId: number; domain: string }) {
  return (
    <Notice tone="info" title={reason === 'inactive' ? 'Dominio no activo' : 'DNS externo: solo lectura'}>
      <p>{EXTERNAL_DNS_MESSAGE[reason] || EXTERNAL_DNS_MESSAGE['third-party']}</p>
      <div className={f.actions} style={{ marginTop: 10 }}>
        <OpenTicketButton domainId={domainId} subject={`Zona DNS · ${domain}`} small />
      </div>
    </Notice>
  );
}

/** Algo que este dominio no permite desde el panel: explicación + «Abrir ticket» (nunca un botón falso). */
export function Unavailable({ title, children, domainId, subject }: { title: string; children: React.ReactNode; domainId: number; subject: string }) {
  return (
    <Notice tone="neutral" title={title}>
      <div>{children}</div>
      <div className={f.actions} style={{ marginTop: 10 }}>
        <OpenTicketButton domainId={domainId} subject={subject} small />
      </div>
    </Notice>
  );
}

/** Fila «título + explicación + botón» que cambia un sí/no. */
export function ToggleRow({ title, text, domain, op, field, current, onLabel, offLabel, confirmOff, testId }: {
  title: string;
  text: React.ReactNode;
  domain: string;
  op: string;
  field: string;
  current: boolean | null;
  onLabel: string;
  offLabel: string;
  confirmOff?: string;
  testId?: string;
}) {
  const next = !(current ?? false);
  return (
    <div className={s.switchRow} data-testid={testId}>
      <div className={s.switchText}>
        <p className={s.switchTitle}>{title}</p>
        <div className={s.sub}>{text}</div>
      </div>
      <DomainActionForm
        op={op}
        domain={domain}
        inline
        hidden={{ [field]: String(next) }}
        submitLabel={next ? onLabel : offLabel}
        variant={next ? 'primary' : 'secondary'}
        small
        confirmText={!next ? confirmOff : undefined}
      />
    </div>
  );
}
