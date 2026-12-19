import type { Metadata } from 'next';
import { OverviewTab } from '@/components/panel/baremetal/Detail';

export const metadata: Metadata = { title: 'IP adicional' };

// /panel/bare-metal/ip/[id]/ · Resumen de la ficha. Guarda de propiedad en ownedServiceFor (404 si no es del cliente).
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <OverviewTab route="ip" params={params} />;
}
