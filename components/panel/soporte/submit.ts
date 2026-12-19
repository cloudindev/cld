'use client';
import { useState } from 'react';

/** Respuesta JSON de los POST del área (ver server/soporte/http.ts). */
export type SubmitResponse =
  | { ok: true; data: { redirect: string } }
  | { ok: false; error: string; reason?: string; fieldErrors?: Partial<Record<string, string>> };

/**
 * Envía un formulario multipart por fetch (con adjuntos) y, si sale bien, carga la página de destino.
 * Sin JavaScript el mismo formulario se envía de forma normal (action + method) y el servidor redirige.
 */
export function useMultipartSubmit() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ message: string; reason?: string; fields: Partial<Record<string, string>> } | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(form.action, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' }, credentials: 'same-origin' });
      const data = (await response.json().catch(() => null)) as SubmitResponse | null;
      if (data?.ok) {
        window.location.assign(data.data.redirect);
        return;
      }
      setError({
        message: data?.error ?? 'No se ha podido enviar. Inténtalo de nuevo en unos minutos.',
        reason: data && !data.ok ? data.reason : undefined,
        fields: data && !data.ok ? (data.fieldErrors ?? {}) : {},
      });
    } catch {
      setError({ message: 'No hay conexión con el servidor. Comprueba tu conexión e inténtalo de nuevo.', fields: {} });
    }
    setPending(false);
  }

  return { pending, error, submit };
}
