'use client';
// Formulario de una acción de Web Cloud (Server Action + useActionState): campos con su error, aviso del
// resultado (hecho, «todavía no disponible», confirmar identidad o error) y confirmación en dos pasos
// para lo que borra datos. Área webcloud.
import { createContext, startTransition, useActionState, useContext, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { buttonClass, Notice, WritesDisabledNotice, type ButtonVariant } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { IDLE_STATE, type HostingAction, type HostingActionState } from '@/server/webcloud/action-state';
import { saveFlash } from './Flash';
import w from './webcloud.module.css';

const StateContext = createContext<HostingActionState>(IDLE_STATE);

export interface ConfirmSpec {
  /** Qué va a pasar, en una frase. */
  text: string;
  confirmLabel: string;
}

export function ActionForm({
  action,
  serviceId,
  hidden,
  children,
  submitLabel,
  pendingLabel = 'Guardando…',
  variant = 'primary',
  small,
  confirm,
  inline,
  label,
  testId,
  afterOk,
}: {
  action: HostingAction;
  serviceId: number;
  hidden?: Record<string, string | number>;
  children?: React.ReactNode;
  submitLabel: string;
  pendingLabel?: string;
  variant?: ButtonVariant;
  small?: boolean;
  confirm?: ConfirmSpec;
  /** Botón suelto (p. ej. en una fila de tabla): sin hueco entre campos. */
  inline?: boolean;
  /** Nombre accesible del formulario. */
  label?: string;
  testId?: string;
  /** Tras un «ok», ir a esta ruta del panel (p. ej. la lista tras borrar un buzón) en vez de recargar esta. */
  afterOk?: string;
}) {
  const [state, formAction, pending] = useActionState(action, IDLE_STATE);
  const formRef = useRef<HTMLFormElement>(null);
  const [confirming, setConfirming] = useState(false);
  const confirmId = useId();
  const pathname = usePathname();

  const handled = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (state.status !== 'ok' || pending || handled.current === state.at) return;
    handled.current = state.at;
    formRef.current?.reset();
    setConfirming(false);
    // Datos frescos: recarga completa de la ficha. Ni `router.refresh()` ni una navegación del router
    // repintaban estas fichas de forma fiable tras una Server Action (Next 15.5; ver docs/panel/decisions.md).
    // El aviso lo enseña FlashNotice tras la recarga.
    if (afterOk && /^\/panel\/[a-z0-9/_-]*$/.test(afterOk)) {
      saveFlash(state.message ?? 'Hecho.', afterOk);
      window.location.assign(afterOk);
      return;
    }
    saveFlash(state.message ?? 'Hecho.', pathname);
    window.location.replace(window.location.pathname + window.location.search);
  }, [state, pending, pathname, afterOk]);

  const submit = (
    <button type="submit" className={buttonClass(confirm ? 'danger' : variant, small)} disabled={pending} aria-describedby={confirm ? confirmId : undefined}>
      {pending ? pendingLabel : confirm ? confirm.confirmLabel : submitLabel}
    </button>
  );

  return (
    <StateContext.Provider value={state}>
      {/* onSubmit + startTransition en vez de action={…}: así React no vacía los campos cuando la respuesta es
          un error de validación (solo se vacían tras un «ok»). */}
      <form
        ref={formRef}
        onSubmit={e => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => formAction(data));
        }}
        className={inline ? w.inlineForm : f.form}
        aria-label={label}
        data-testid={testId}
        noValidate
      >
        <input type="hidden" name="serviceId" value={serviceId} />
        {Object.entries(hidden ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {children}
        {confirm && !confirming ? (
          <div className={f.actions}>
            <button type="button" className={buttonClass(variant, small)} onClick={() => setConfirming(true)}>{submitLabel}</button>
          </div>
        ) : confirm ? (
          <div className={w.confirmBox} role="group" aria-label="Confirmar">
            <p id={confirmId}>{confirm.text}</p>
            <div className={f.actions}>
              {submit}
              <button type="button" className={buttonClass('ghost', small)} onClick={() => setConfirming(false)} disabled={pending}>Cancelar</button>
            </div>
          </div>
        ) : (
          <div className={f.actions}>{submit}</div>
        )}
        <Feedback state={state} />
      </form>
    </StateContext.Provider>
  );
}

function Feedback({ state }: { state: HostingActionState }) {
  const [next, setNext] = useState('/panel/');
  useEffect(() => setNext(window.location.pathname), []);
  if (state.status === 'idle') return <div aria-live="polite" className="sr-only" />;
  // El «ok» lo enseña FlashNotice (la página se vuelve a cargar y este formulario se monta de nuevo).
  if (state.status === 'ok') return <div aria-live="polite" className="sr-only">{state.message}</div>;
  if (state.writesDisabled) return <div aria-live="polite"><WritesDisabledNotice /></div>;
  if (state.needsReauth) {
    return (
      <div aria-live="polite">
        <Notice tone="warning" title="Confirma que eres tú">
          {state.message} <Link href={`/panel/confirmar/?next=${encodeURIComponent(next)}`}>Confirmar ahora</Link> y vuelve a pulsar el botón.
        </Notice>
      </div>
    );
  }
  return <div aria-live="polite"><Notice tone="danger">{state.message}</Notice></div>;
}

/** Error del campo `name` en la última respuesta. */
export function useFieldError(name: string): string | undefined {
  return useContext(StateContext).fieldErrors?.[name];
}

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'name'> & { name: string; label: string; help?: React.ReactNode };

/** Campo con etiqueta, ayuda y el error de la acción (accesible: aria-invalid y aria-describedby). */
export function Field({ name, label, help, className, ...rest }: InputProps) {
  const id = useId();
  const error = useFieldError(name);
  const describedBy = [help ? `${id}-help` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <label className={f.field} htmlFor={id}>
      <span className={f.label}>{label}</span>
      <input id={id} name={name} className={className ?? f.input} aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...rest} />
      {help && <span id={`${id}-help`} className={f.help}>{help}</span>}
      {error && <span id={`${id}-error`} className={f.error}>{error}</span>}
    </label>
  );
}

export function SelectField({ name, label, help, options, defaultValue }: { name: string; label: string; help?: React.ReactNode; options: { value: string; label: string }[]; defaultValue?: string }) {
  const id = useId();
  const error = useFieldError(name);
  return (
    <label className={f.field} htmlFor={id}>
      <span className={f.label}>{label}</span>
      <select id={id} name={name} className={f.select} defaultValue={defaultValue} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : help ? `${id}-help` : undefined}>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {help && <span id={`${id}-help`} className={f.help}>{help}</span>}
      {error && <span id={`${id}-error`} className={f.error}>{error}</span>}
    </label>
  );
}

export function TextAreaField({ name, label, help, defaultValue, rows = 4, maxLength }: { name: string; label: string; help?: React.ReactNode; defaultValue?: string; rows?: number; maxLength?: number }) {
  const id = useId();
  const error = useFieldError(name);
  return (
    <label className={f.field} htmlFor={id}>
      <span className={f.label}>{label}</span>
      <textarea id={id} name={name} className={f.textarea} rows={rows} maxLength={maxLength} defaultValue={defaultValue} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : help ? `${id}-help` : undefined} />
      {help && <span id={`${id}-help`} className={f.help}>{help}</span>}
      {error && <span id={`${id}-error`} className={f.error}>{error}</span>}
    </label>
  );
}

export function CheckField({ name, label, defaultChecked, value = 'on' }: { name: string; label: React.ReactNode; defaultChecked?: boolean; value?: string }) {
  const error = useFieldError(name);
  return (
    <span className={f.field}>
      <label className={f.check}>
        <input type="checkbox" name={name} value={value} defaultChecked={defaultChecked} />
        {label}
      </label>
      {error && <span className={f.error}>{error}</span>}
    </span>
  );
}

/** Contraseña con «mostrar» y «generar» (aleatoria, cumple la política: 16 caracteres). */
export function PasswordField({ name = 'password', label = 'Contraseña', help = 'Mínimo 10 caracteres, con mayúsculas, minúsculas y números.', autoComplete = 'new-password' }: { name?: string; label?: string; help?: React.ReactNode; autoComplete?: string }) {
  const id = useId();
  const error = useFieldError(name);
  const [visible, setVisible] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const generate = () => {
    const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!#$%&*+=?@_'];
    const all = sets.join('');
    const pick = (s: string) => s[crypto.getRandomValues(new Uint32Array(1))[0]! % s.length]!;
    const chars = [...sets.map(pick), ...Array.from({ length: 12 }, () => pick(all))];
    for (let i = chars.length - 1; i > 0; i--) {
      const j = crypto.getRandomValues(new Uint32Array(1))[0]! % (i + 1);
      [chars[i], chars[j]] = [chars[j]!, chars[i]!];
    }
    if (inputRef.current) inputRef.current.value = chars.join('');
    setVisible(true);
  };
  return (
    <div className={f.field}>
      <label className={f.label} htmlFor={id}>{label}</label>
      <div className={w.passwordRow}>
        <input ref={inputRef} id={id} name={name} type={visible ? 'text' : 'password'} className={f.input} autoComplete={autoComplete} spellCheck={false} maxLength={64} aria-invalid={error ? true : undefined} aria-describedby={`${id}-help${error ? ` ${id}-error` : ''}`} />
        <button type="button" className={buttonClass('ghost', true)} onClick={() => setVisible(v => !v)} aria-label={visible ? 'Ocultar la contraseña' : 'Mostrar la contraseña'} aria-pressed={visible}>
          {visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
        </button>
        <button type="button" className={buttonClass('secondary', true)} onClick={generate}>
          <KeyRound size={16} aria-hidden="true" /> Generar
        </button>
      </div>
      <span id={`${id}-help`} className={f.help}>{help}</span>
      {error && <span id={`${id}-error`} className={f.error}>{error}</span>}
    </div>
  );
}
