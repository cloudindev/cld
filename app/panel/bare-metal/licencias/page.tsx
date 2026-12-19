import type { Metadata } from 'next';
import { ServiceListPage } from '@/components/panel/baremetal/ListPage';

export const metadata: Metadata = { title: 'Licencias' };

// /panel/bare-metal/licencias/ · lista del área «baremetal» (docs/panel/areas.md). Sesión y cliente en ServiceListPage.
export default function Page() {
  return <ServiceListPage route="licencias" />;
}
