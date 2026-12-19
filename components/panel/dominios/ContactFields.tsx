// Campos de un contacto del dominio (titular, administrativo, técnico o de facturación).
import f from '@/components/panel/forms.module.css';
import type { RegistrarContact } from '@/server/providers/registrar/types';
import { FieldError } from './DomainActionForm';

function Field({ label, name, value, type = 'text', autoComplete, required = true }: { label: string; name: keyof RegistrarContact; value: string | null; type?: string; autoComplete?: string; required?: boolean }) {
  return (
    <label className={f.field}>
      <span className={f.label}>{label}</span>
      <input className={f.input} name={`contact.${name}`} defaultValue={value ?? ''} type={type} autoComplete={autoComplete} required={required} />
      <FieldError name={`contact.${name}`} />
    </label>
  );
}

export function ContactFields({ contact }: { contact: RegistrarContact | null }) {
  const c = contact;
  return (
    <div className={f.form}>
      <label className={f.field}>
        <span className={f.label}>Tipo</span>
        <select className={f.select} name="contact.type" defaultValue={c?.type ?? 'individual'}>
          <option value="individual">Particular o autónomo</option>
          <option value="organization">Empresa u organización</option>
        </select>
      </label>
      <div className={f.row}>
        <Field label="Nombre" name="firstName" value={c?.firstName ?? ''} autoComplete="given-name" />
        <Field label="Apellidos" name="lastName" value={c?.lastName ?? ''} autoComplete="family-name" />
      </div>
      <div className={f.row}>
        <Field label="Empresa (si es una organización)" name="organization" value={c?.organization ?? ''} autoComplete="organization" required={false} />
        <Field label="NIF, NIE o CIF" name="identNumber" value={c?.identNumber ?? ''} required={false} />
      </div>
      <div className={f.row}>
        <Field label="Correo electrónico" name="email" value={c?.email ?? ''} type="email" autoComplete="email" />
        <Field label="Teléfono" name="phone" value={c?.phone ?? ''} type="tel" autoComplete="tel" />
      </div>
      <Field label="Dirección" name="address" value={c?.address ?? ''} autoComplete="street-address" />
      <div className={f.row}>
        <Field label="Localidad" name="city" value={c?.city ?? ''} autoComplete="address-level2" />
        <Field label="Provincia" name="state" value={c?.state ?? ''} autoComplete="address-level1" />
      </div>
      <div className={f.row}>
        <Field label="Código postal" name="postcode" value={c?.postcode ?? ''} autoComplete="postal-code" />
        <Field label="País (dos letras)" name="country" value={c?.country ?? 'ES'} autoComplete="country" />
      </div>
    </div>
  );
}
