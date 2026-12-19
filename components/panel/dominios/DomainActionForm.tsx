'use client';
// Formulario de una acción sobre un dominio (área «dominios»): manda `op` + `domain` a la Server Action
// única, enseña el resultado y, si hace falta confirmar la identidad, lleva a /panel/confirmar/.
import Link from 'next/link';
import { createContext, useActionState, useContext, useEffect, useRef } from 'react';
import { domainAction } from '@/app/panel/dominios/actions';
import { buttonClass, Notice, type ButtonVariant } from '@/components/panel/ui';
import type { DomainActionResult } from '@/server/dominios/mutations';
import f from '@/components/panel/forms.module.css';
import s from './dominios.module.css';

const FieldErrorsContext = createContext<Record<string, string>>({});

/** Error de un campo concreto (lo da zod en el servidor). */
export function FieldError({ name, id }: { name: string; id?: string }) {
  const errors = useContext(FieldErrorsContext);
  const message = errors[name];
  return message ? <span className={f.error} id={id} role="alert">{message}</span> : null;
}

export function useFieldInvalid(name: string): boolean {
  return !!useContext(FieldErrorsContext)[name];
}

export interface DomainActionFormProps {
  op: string;
  domain: string;
  submitLabel: React.ReactNode;
  pendingLabel?: string;
  variant?: ButtonVariant;
  small?: boolean;
  /** Pregunta de confirmación antes de enviar (acciones destructivas). */
  confirmText?: string;
  hidden?: Record<string, string>;
  /** Formulario en línea (un botón en una tabla). */
  inline?: boolean;
  children?: React.ReactNode | ((state: DomainActionResult | null) => React.ReactNode);
  /** Enseña el mensaje de éxito (por defecto sí). */
  showSuccess?: boolean;
  className?: string;
  testId?: string;
  /** Recargar la página al acabar bien para ver los datos nuevos (por defecto sí; no en el authcode). */
  reloadOnSuccess?: boolean;
}

/** Aviso que sobrevive a la recarga tras una acción correcta (lo pinta `DomainFlash`). */
export const FLASH_KEY = 'cld-domain-flash';
export interface DomainFlashData { path: string; message: string; invoiceId: number | null; at: number }

export function DomainActionForm({ op, domain, submitLabel, pendingLabel = 'Guardando…', variant = 'primary', small, confirmText, hidden, inline, children, showSuccess = true, className, testId, reloadOnSuccess = true }: DomainActionFormProps) {
  const [state, action, pending] = useActionState(domainAction, null);
  const formRef = useRef<HTMLFormElement>(null);

  // Cambio hecho: se guarda el aviso y se recarga la página para leer otra vez al proveedor.
  useEffect(() => {
    if (!state?.ok || !reloadOnSuccess) return;
    const flash: DomainFlashData = { path: window.location.pathname, message: state.message ?? 'Hecho.', invoiceId: state.invoiceId ?? null, at: Date.now() };
    try {
      window.sessionStorage.setItem(FLASH_KEY, JSON.stringify(flash));
    } catch {
      // Sin sessionStorage el aviso se pierde, pero los datos se recargan igual.
    }
    window.location.reload();
  }, [state, reloadOnSuccess]);

  // Acción sensible sin confirmación reciente: a /panel/confirmar/ y de vuelta aquí.
  useEffect(() => {
    if (state?.code === 'reauth') {
      const next = `${window.location.pathname}${window.location.search}`;
      window.location.assign(`/panel/confirmar/?next=${encodeURIComponent(next)}`);
    }
  }, [state]);

  const body = typeof children === 'function' ? children(state) : children;
  const message = state && (state.ok ? (showSuccess ? state.message : null) : state.error);

  return (
    <FieldErrorsContext.Provider value={state?.ok === false ? (state.fields ?? {}) : {}}>
      <form
        ref={formRef}
        action={action}
        className={[inline ? s.inlineForm : f.form, className].filter(Boolean).join(' ')}
        data-testid={testId}
        onSubmit={e => {
          if (confirmText && !window.confirm(confirmText)) e.preventDefault();
        }}
      >
        <input type="hidden" name="op" value={op} />
        <input type="hidden" name="domain" value={domain} />
        {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {body}
        <div className={inline ? s.inlineActions : f.actions}>
          <button type="submit" className={buttonClass(variant, small)} disabled={pending} aria-busy={pending}>
            {pending ? pendingLabel : submitLabel}
          </button>
        </div>
        {message && !inline && <ResultNotice state={state} />}
        {message && inline && !state.ok && <span className={f.error} role="alert">{state.error}</span>}
      </form>
    </FieldErrorsContext.Provider>
  );
}

function ResultNotice({ state }: { state: DomainActionResult }) {
  if (state.ok) return <Notice tone="success">{state.message}{state.invoiceId ? <> <Link href={`/panel/facturas/${state.invoiceId}/`}>Ver la factura</Link>.</> : null}</Notice>;
  if (state.code === 'reauth') return <Notice tone="info">{state.error} Te llevamos a confirmarla…</Notice>;
  if (state.code === 'writes_disabled') {
    return (
      <Notice tone="warning" title="Todavía no disponible desde el panel">
        {state.error} <Link href="/panel/soporte/nuevo/">Abrir ticket</Link>
      </Notice>
    );
  }
  return <Notice tone={state.code === 'unsupported' ? 'warning' : 'danger'}>{state.error}</Notice>;
}
