import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, Notice, uiStyles as s } from '@/components/panel/ui';
import { ContactForm } from '@/components/panel/cuenta/ContactForm';
import { countryOptions } from '@/components/panel/cuenta/countries';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';

export const metadata: Metadata = { title: 'Nuevo contacto' };

// /panel/cuenta/contactos/nuevo/ · alta de contacto (WHMCS AddContact). Área «cuenta».
export default async function NewContactPage() {
  await requirePanelContext('/panel/cuenta/contactos/nuevo/');
  return (
    <div className={s.stack}>
      <p style={{ margin: 0 }}><Link href="/panel/cuenta/contactos/">← Volver a contactos</Link></p>
      {!billing().writeEnabled && <Notice tone="warning" title="Todavía no disponible">Crear contactos desde el panel aún no está activo. Si lo necesitas, abre un ticket a Facturación.</Notice>}
      <Card title="Nuevo contacto">
        <ContactForm
          countries={countryOptions('ES')}
          initial={{ firstName: '', lastName: '', companyName: '', taxId: '', address1: '', address2: '', city: '', state: '', postcode: '', country: 'ES', phone: '', email: '', emailGeneral: false, emailInvoices: true, emailDomains: false, emailProducts: false, emailSupport: false }}
        />
      </Card>
    </div>
  );
}
