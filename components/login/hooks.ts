'use client';
import { useEffect, useState } from 'react';

/** `?next=` de la URL (solo rutas del panel o de la compra). Se lee en el navegador: la página sigue siendo estática. */
export function useNextParam(): string {
  const [next, setNext] = useState('');
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('next') ?? '';
    setNext(/^\/(panel|comprar)(\/|$)/.test(raw) && !raw.includes('//') ? raw : '');
  }, []);
  return next;
}

/** ¿Hay pista de sesión? (`cld_hint`, cookie no sensible que pone el acceso). */
export function useSessionHint(): boolean {
  const [hint, setHint] = useState(false);
  useEffect(() => {
    setHint(document.cookie.split(';').some(c => c.trim().startsWith('cld_hint=')));
  }, []);
  return hint;
}

/** Cuando la acción devuelve `redirect`, navega con carga completa (ver app/(site)/iniciar-sesion/actions.ts). */
export function useHardRedirect(state: { status: string; to?: string }): void {
  useEffect(() => {
    if (state.status === 'redirect' && state.to && state.to.startsWith('/')) window.location.assign(state.to);
  }, [state.status, state.to]);
}
