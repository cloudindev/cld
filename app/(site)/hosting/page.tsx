// /hosting/ · vista general rediseñada a petición del cliente (Web, VPS e IA, con barra de anclas). Contenido en content/hosting.ts.
import { hostingOverview } from '@/content/hosting';
import { HostingOverview } from '@/components/hosting/Pages';
import { hostingMetadata } from '@/components/hosting/meta';

export const revalidate = 3600;
export const metadata = hostingMetadata(hostingOverview.path, hostingOverview.meta);

export default function HostingPage() {
  return <HostingOverview />;
}
