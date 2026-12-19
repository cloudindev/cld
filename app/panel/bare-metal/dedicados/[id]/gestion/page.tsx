import type { Metadata } from 'next';
import { ManageTab } from '@/components/panel/baremetal/Detail';

export const metadata: Metadata = { title: 'Gestión · Servidor dedicado' };

// /panel/bare-metal/dedicados/[id]/gestion/ · encendido, consola, reinstalación y snapshots con InfraProvider (INFRA_PROVIDER);
// sin proveedor, cada gestión es un ticket con el servicio ya elegido.
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <ManageTab route="dedicados" params={params} />;
}
