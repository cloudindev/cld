import { Card, Skeleton } from '@/components/panel/ui';

export default function HostingTabLoading() {
  return (
    <div aria-busy="true" aria-live="polite" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <span className="sr-only">Cargando…</span>
      <Card><Skeleton lines={4} /></Card>
      <Card><Skeleton lines={3} /></Card>
    </div>
  );
}
