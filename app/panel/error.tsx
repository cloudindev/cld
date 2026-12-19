'use client';
import { useEffect } from 'react';
import { buttonClass, Card, ErrorState } from '@/components/panel/ui';

// Error inesperado en una página del panel. No muestra detalles técnicos (el digest sirve para buscarlo en los logs).
export default function PanelError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('panel.error', error.digest ?? '');
  }, [error]);
  return (
    <Card>
      <ErrorState
        heading
        title="Algo ha fallado al cargar esta página"
        message={`Inténtalo de nuevo. Si sigue pasando, abre un ticket${error.digest ? ` e indica el código ${error.digest}` : ''}.`}
        action={<button type="button" className={buttonClass('primary')} onClick={reset}>Reintentar</button>}
      />
    </Card>
  );
}
