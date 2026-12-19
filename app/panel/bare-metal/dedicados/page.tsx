import type { Metadata } from 'next';
import { ServiceListPage } from '@/components/panel/baremetal/ListPage';

export const metadata: Metadata = { title: 'Servidores dedicados' };

// /panel/bare-metal/dedicados/ · lista del área «baremetal» (docs/panel/areas.md). Sesión y cliente en ServiceListPage.
export default function Page() {
  return <ServiceListPage route="dedicados" />;
}
