import type { Metadata } from 'next';
import { OverviewTab } from '@/components/panel/baremetal/Detail';

export const metadata: Metadata = { title: 'VPS' };

// /panel/bare-metal/vps/[id]/ · Resumen de la ficha. Guarda de propiedad en ownedServiceFor (404 si no es del cliente).
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <OverviewTab route="vps" params={params} />;
}
