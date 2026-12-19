'use client';
import { useEffect, useState } from 'react';
import { Notice } from '@/components/panel/ui';

/**
 * Aviso de un solo uso tras una acción que cambia datos. Las acciones del área NO refrescan la página con el
 * router (revalidatePath / router.refresh): con el panel en streaming, la actualización de la página actual
 * se quedaba a veces colgada (decisión 2026-12-19 en docs/panel/decisions.md). En su lugar, al terminar bien
 * se recarga la página entera y el mensaje sobrevive en sessionStorage.
 */
const KEY = 'cld-panel-flash';

export function reloadWithFlash(message: string, to?: string): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ message, path: to ?? window.location.pathname }));
  } catch {
    // Sin sessionStorage (modo privado estricto): se recarga sin aviso.
  }
  if (to) window.location.assign(to);
  else window.location.reload();
}

export function FlashNotice() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(KEY);
      if (!raw) return;
      window.sessionStorage.removeItem(KEY);
      const data = JSON.parse(raw) as { message?: unknown; path?: unknown };
      const target = typeof data.path === 'string' ? data.path.split('?')[0] : '';
      if (typeof data.message === 'string' && target === window.location.pathname) setMessage(data.message);
    } catch {
      // Aviso corrupto: se ignora.
    }
  }, []);
  return message ? <div data-testid="flash"><Notice tone="success">{message}</Notice></div> : null;
}
