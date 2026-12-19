import type { Metadata } from 'next';
import { CancelTab } from '@/components/panel/baremetal/Detail';

export const metadata: Metadata = { title: 'Cancelar · Servidor dedicado' };

// /panel/bare-metal/dedicados/[id]/cancelar/ · solicitud de cancelación (AddCancelRequest), con re-autenticación y auditoría.
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return <CancelTab route="dedicados" params={params} />;
}
