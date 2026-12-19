import { PageHeader } from '@/components/panel/ui';
import { TabNav } from '@/components/panel/ui/TabNav';
import { FlashNotice } from '@/components/panel/cuenta/flash';

// /panel/cuenta/… · Mi cuenta: datos de facturación, contactos y seguridad. Área «cuenta».
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader title="Mi cuenta" description="Tus datos de facturación, las personas de tu empresa que reciben avisos y la seguridad del acceso." crumbs={[{ href: '/panel/', label: 'Inicio' }, { label: 'Mi cuenta' }]} />
      <TabNav
        label="Secciones de Mi cuenta"
        tabs={[
          { href: '/panel/cuenta/', label: 'Datos de facturación', exact: true },
          { href: '/panel/cuenta/contactos/', label: 'Contactos' },
          { href: '/panel/cuenta/seguridad/', label: 'Seguridad' },
        ]}
      />
      <div style={{ marginTop: 20, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <FlashNotice />
        {children}
      </div>
    </>
  );
}
