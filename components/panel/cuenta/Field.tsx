import f from '@/components/panel/forms.module.css';

/** Campo de formulario con etiqueta, ayuda y error accesibles (aria-describedby / aria-invalid). */
export function Field({ name, label, error, help, type = 'text', defaultValue, required, autoComplete, inputMode, maxLength, placeholder }: {
  name: string;
  label: string;
  error?: string;
  help?: string;
  type?: 'text' | 'email' | 'tel';
  defaultValue?: string | null;
  required?: boolean;
  autoComplete?: string;
  inputMode?: 'text' | 'numeric' | 'tel' | 'email';
  maxLength?: number;
  placeholder?: string;
}) {
  const id = `f-${name}`;
  const describedBy = [help ? `${id}-help` : null, error ? `${id}-err` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={f.field}>
      <label className={f.label} htmlFor={id}>{label}{required ? '' : ' (opcional)'}</label>
      <input id={id} name={name} type={type} className={f.input} defaultValue={defaultValue ?? ''} required={required} autoComplete={autoComplete} inputMode={inputMode} maxLength={maxLength} placeholder={placeholder} aria-invalid={error ? true : undefined} aria-describedby={describedBy} />
      {help && <span id={`${id}-help`} className={f.help}>{help}</span>}
      {error && <span id={`${id}-err`} className={f.error}>{error}</span>}
    </div>
  );
}

export function CountrySelect({ name = 'country', label = 'País', defaultValue, error, options }: { name?: string; label?: string; defaultValue: string; error?: string; options: { code: string; name: string }[] }) {
  const id = `f-${name}`;
  return (
    <div className={f.field}>
      <label className={f.label} htmlFor={id}>{label}</label>
      <select id={id} name={name} className={f.select} defaultValue={defaultValue} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : undefined}>
        {options.map(o => <option key={o.code} value={o.code}>{o.name}</option>)}
      </select>
      {error && <span id={`${id}-err`} className={f.error}>{error}</span>}
    </div>
  );
}
