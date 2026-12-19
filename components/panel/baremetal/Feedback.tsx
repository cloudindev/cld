'use client';
// Respuesta de una acción del área «baremetal»: éxito, error, «confirma que eres tú» o «todavía no disponible».
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Notice, WritesDisabledNotice } from '@/components/panel/ui';
import type { OpResult } from '@/server/baremetal/operations';
import s from './baremetal.module.css';

export type FormState<T extends object> = OpResult<T> | { ok: null };

export function Feedback<T extends object>({ state, success }: { state: FormState<T>; success?: React.ReactNode }) {
  const pathname = usePathname() ?? '/panel/';
  if (state.ok === null) return null;
  if (state.ok) return success ? <div className={s.feedback}><Notice tone="success">{success}</Notice></div> : null;
  if (state.code === 'needs_reauth') {
    return (
      <div className={s.feedback}>
        <Notice tone="warning" title="Confirma que eres tú">
          {state.message} <Link href={`/panel/confirmar/?next=${encodeURIComponent(pathname)}`}>Confirmar ahora</Link>
        </Notice>
      </div>
    );
  }
  if (state.code === 'writes_disabled') return <div className={s.feedback}><WritesDisabledNotice /></div>;
  return <div className={s.feedback}><Notice tone={state.code === 'unavailable' ? 'warning' : 'danger'}>{state.message}</Notice></div>;
}

/**
 * Token de idempotencia del formulario: el primero viene del servidor (mismo HTML en servidor y cliente) y
 * cambia tras cada respuesta, para que el siguiente envío sea una acción nueva y un doble clic no.
 */
export function useFormToken(initial: string, state: unknown): string {
  const [token, setToken] = useState(initial);
  useEffect(() => {
    if (!state || typeof state !== 'object' || !('ok' in state) || (state as { ok: unknown }).ok === null) return;
    setToken(newToken());
  }, [state]);
  return token;
}

function newToken(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
