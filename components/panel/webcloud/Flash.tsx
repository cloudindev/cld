'use client';
// Aviso de «hecho» de las acciones de Web Cloud. Tras un «ok», ActionForm guarda el mensaje en
// sessionStorage y recarga la página (datos frescos de Plesk); este componente, en el layout de la ficha,
// lo enseña una vez y lo borra. Área webcloud.
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';
import { buttonClass, Notice } from '@/components/panel/ui';

const KEY = 'webcloud:flash';
const MAX_AGE_MS = 60_000;

/** Lo llama ActionForm justo antes de recargar. */
export function saveFlash(message: string, path: string): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ message, path, at: Date.now() }));
  } catch {
    // Sin sessionStorage (modo privado estricto) simplemente no hay aviso.
  }
}

function takeFlash(path: string): string | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const v = JSON.parse(raw) as { message?: unknown; path?: unknown; at?: unknown };
    if (typeof v.message !== 'string' || v.path !== path || typeof v.at !== 'number' || Date.now() - v.at > MAX_AGE_MS) return null;
    return v.message.slice(0, 300);
  } catch {
    return null;
  }
}

export function FlashNotice() {
  const pathname = usePathname();
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    setMessage(takeFlash(pathname));
  }, [pathname]);
  return (
    <div aria-live="polite" data-testid="webcloud-flash" style={message ? undefined : { display: 'contents' }}>
      {message && (
        <Notice tone="success">
          <span style={{ display: 'flex', gap: 12, alignItems: 'flex-start', justifyContent: 'space-between' }}>
            <span>{message}</span>
            <button type="button" className={buttonClass('ghost', true)} onClick={() => setMessage(null)} aria-label="Cerrar el aviso"><X size={14} aria-hidden="true" /></button>
          </span>
        </Notice>
      )}
    </div>
  );
}
