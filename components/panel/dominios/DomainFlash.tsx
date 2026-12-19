'use client';
// Aviso de «cambio hecho» después de la recarga que sigue a una acción del área «dominios».
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Notice } from '@/components/panel/ui';
import { FLASH_KEY, type DomainFlashData } from './DomainActionForm';

export function DomainFlash() {
  const [flash, setFlash] = useState<DomainFlashData | null>(null);
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(FLASH_KEY);
      if (!raw) return;
      window.sessionStorage.removeItem(FLASH_KEY);
      const data = JSON.parse(raw) as Partial<DomainFlashData>;
      if (typeof data.message === 'string' && data.path === window.location.pathname && typeof data.at === 'number' && Date.now() - data.at < 30_000) {
        setFlash({ path: data.path, message: data.message, invoiceId: typeof data.invoiceId === 'number' ? data.invoiceId : null, at: data.at });
      }
    } catch {
      // aviso no disponible: no pasa nada
    }
  }, []);
  if (!flash) return null;
  return (
    <div style={{ marginBottom: 16 }} data-testid="domain-flash">
      <Notice tone="success">
        {flash.message}
        {flash.invoiceId ? <> <Link href={`/panel/facturas/${flash.invoiceId}/`}>Ver la factura</Link>.</> : null}
      </Notice>
    </div>
  );
}
