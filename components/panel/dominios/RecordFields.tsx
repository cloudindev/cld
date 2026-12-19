'use client';
// Campos de un registro DNS según su tipo (alta y edición en la pestaña «Zona DNS»).
import { useId, useState } from 'react';
import f from '@/components/panel/forms.module.css';
import { FieldError, useFieldInvalid } from './DomainActionForm';
import s from './dominios.module.css';

export interface RecordInitial {
  type: string;
  host: string;
  value: string;
  ttl: number;
  priority?: number | null;
}

const HELP: Record<string, string> = {
  A: 'Dirección IPv4 del servidor, por ejemplo 192.0.2.10.',
  AAAA: 'Dirección IPv6 del servidor.',
  CNAME: 'Nombre al que apunta, por ejemplo midominio.es o ghs.googlehosted.com.',
  MX: 'Servidor de correo, por ejemplo mail.midominio.es. Menor prioridad = se usa antes.',
  TXT: 'Texto libre: SPF, DKIM, verificaciones de Google o Microsoft…',
  SRV: 'Servicio: nombre _servicio._protocolo (p. ej. _sip._tls), destino, puerto, prioridad y peso.',
  CAA: 'Qué autoridades pueden emitir certificados para el dominio (p. ej. letsencrypt.org).',
};

function Field({ label, name, children, help }: { label: string; name: string; children: React.ReactNode; help?: string }) {
  return (
    <label className={f.field}>
      <span className={f.label}>{label}</span>
      {children}
      {help && <span className={f.help}>{help}</span>}
      <FieldError name={name} />
    </label>
  );
}

/** Divide «peso puerto destino» (SRV) y «flag tag "valor"» (CAA) para editarlos por partes. */
function split(initial?: RecordInitial) {
  if (!initial) return {};
  if (initial.type === 'SRV') {
    const [weight, port, target] = initial.value.split(/\s+/);
    return { weight, port, target };
  }
  if (initial.type === 'CAA') {
    const m = /^(\d+)\s+(\w+)\s+"?([^"]*)"?$/.exec(initial.value);
    return m ? { flag: m[1], tag: m[2], target: m[3] } : {};
  }
  return { target: initial.value };
}

export function RecordFields({ types, initial }: { types: readonly string[]; initial?: RecordInitial }) {
  const [type, setType] = useState(initial?.type && types.includes(initial.type) ? initial.type : (types[0] ?? 'A'));
  const id = useId();
  const parts = split(initial);
  const hostInvalid = useFieldInvalid('host') ? 'true' : undefined;
  const valueInvalid = useFieldInvalid('value') ? 'true' : undefined;
  const priorityInvalid = useFieldInvalid('priority') ? 'true' : undefined;
  const ttlInvalid = useFieldInvalid('ttl') ? 'true' : undefined;
  return (
    <div className={f.form}>
      <div className={s.grid3}>
        <Field label="Tipo" name="type">
          <select className={f.select} name="type" value={type} onChange={e => setType(e.target.value)} aria-describedby={`${id}-help`}>
            {types.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="Nombre" name="host" help="@ es el dominio; o un subdominio como www.">
          <input className={f.input} name="host" defaultValue={initial?.host ?? ''} placeholder="@" autoComplete="off" spellCheck={false} aria-invalid={hostInvalid} />
        </Field>
        <Field label="TTL (segundos)" name="ttl">
          <input className={f.input} name="ttl" type="number" min={60} max={86400} defaultValue={initial?.ttl ?? 3600} aria-invalid={ttlInvalid} />
        </Field>
      </div>
      <p className={f.help} id={`${id}-help`}>{HELP[type]}</p>
      {type === 'CAA' ? (
        <div className={s.grid3}>
          <Field label="Flag" name="flag"><input className={f.input} name="flag" type="number" min={0} max={255} defaultValue={parts.flag ?? '0'} /></Field>
          <Field label="Etiqueta" name="tag">
            <select className={f.select} name="tag" defaultValue={parts.tag ?? 'issue'}>
              <option value="issue">issue</option>
              <option value="issuewild">issuewild</option>
              <option value="iodef">iodef</option>
            </select>
          </Field>
          <Field label="Valor" name="value"><input className={f.input} name="value" defaultValue={parts.target ?? ''} placeholder="letsencrypt.org" aria-invalid={valueInvalid} /></Field>
        </div>
      ) : (
        <div className={type === 'MX' || type === 'SRV' ? s.grid3 : undefined}>
          <Field label={type === 'MX' ? 'Servidor de correo' : type === 'SRV' ? 'Destino' : 'Valor'} name="value">
            {type === 'TXT' ? (
              <textarea className={f.textarea} name="value" defaultValue={parts.target ?? ''} rows={3} maxLength={2048} spellCheck={false} aria-invalid={valueInvalid} />
            ) : (
              <input className={f.input} name="value" defaultValue={parts.target ?? ''} autoComplete="off" spellCheck={false} aria-invalid={valueInvalid} />
            )}
          </Field>
          {(type === 'MX' || type === 'SRV') && (
            <Field label="Prioridad" name="priority"><input className={f.input} name="priority" type="number" min={0} max={65535} defaultValue={initial?.priority ?? 10} aria-invalid={priorityInvalid} /></Field>
          )}
          {type === 'SRV' && (
            <>
              <Field label="Peso" name="weight"><input className={f.input} name="weight" type="number" min={0} max={65535} defaultValue={parts.weight ?? '1'} /></Field>
              <Field label="Puerto" name="port"><input className={f.input} name="port" type="number" min={1} max={65535} defaultValue={parts.port ?? ''} /></Field>
            </>
          )}
        </div>
      )}
    </div>
  );
}
