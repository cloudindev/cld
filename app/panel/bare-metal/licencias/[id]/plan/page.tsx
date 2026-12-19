import type { Metadata } from 'next';
import { PlanTab } from '@/components/panel/baremetal/Detail';

export const metadata: Metadata = { title: 'Cambiar de plan · Licencia' };

// /panel/bare-metal/licencias/[id]/plan/ · cambio de plan (UpgradeProduct: calconly para el precio y pedido con confirmación).
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <PlanTab route="licencias" params={params} />;
}
