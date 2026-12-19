import { Card, Skeleton } from '@/components/panel/ui';

export default function PanelLoading() {
  return (
    <div aria-busy="true" aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <span className="sr-only">Cargando…</span>
      <Skeleton lines={2} height={22} />
      <Card><Skeleton lines={5} /></Card>
      <Card><Skeleton lines={4} /></Card>
    </div>
  );
}
