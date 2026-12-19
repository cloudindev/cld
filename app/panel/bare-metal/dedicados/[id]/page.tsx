import type { Metadata } from 'next';
import { OverviewTab } from '@/components/panel/baremetal/Detail';

export const metadata: Metadata = { title: 'Servidor dedicado' };

// /panel/bare-metal/dedicados/[id]/ · Resumen de la ficha. Guarda de propiedad en ownedServiceFor (404 si no es del cliente).
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <OverviewTab route="dedicados" params={params} />;
}
