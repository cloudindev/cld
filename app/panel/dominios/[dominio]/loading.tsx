import { Card, Skeleton, uiStyles as ui } from '@/components/panel/ui';

// Carga de una pestaña de la ficha del dominio (la cabecera y las pestañas ya están pintadas).
export default function Loading() {
  return (
    <div className={ui.stack} aria-busy="true" aria-label="Cargando">
      <Card><Skeleton lines={4} /></Card>
      <Card><Skeleton lines={6} /></Card>
    </div>
  );
}
