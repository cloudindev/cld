import type { Metadata } from 'next';
import Link from 'next/link';
import { Card, uiStyles as s } from '@/components/panel/ui';
import { ConfirmActionForm } from '@/components/panel/cuenta/ConfirmActionForm';
import { ContactForm } from '@/components/panel/cuenta/ContactForm';
import { countryOptions } from '@/components/panel/cuenta/countries';
import { orNotFound, requireOwnedContact } from '@/server/guards/ownership';
import { deleteContactAction } from '@/server/cuenta/actions/account';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: 'Contacto' };

// /panel/cuenta/contactos/<id>/ · editar o borrar un contacto (UpdateContact / DeleteContact). El guarda de
// propiedad va primero: un contacto de otro cliente da el 404 del panel. Área «cuenta».
export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await requirePanelContext(`/panel/cuenta/contactos/`);
  const c = await orNotFound(requireOwnedContact(ctx, id));
  return (
    <div className={s.stack}>
      <p style={{ margin: 0 }}><Link href="/panel/cuenta/contactos/">← Volver a contactos</Link></p>
      <Card title={`${c.firstName} ${c.lastName}`.trim()}>
        <ContactForm
          contactId={c.contactId}
          countries={countryOptions(c.country)}
          initial={{
            firstName: c.firstName, lastName: c.lastName, companyName: c.companyName ?? '', taxId: c.taxId ?? '', address1: c.address1, address2: c.address2 ?? '',
            city: c.city, state: c.state, postcode: c.postcode, country: c.country || 'ES', phone: c.phoneNumber ?? '', email: c.email,
            emailGeneral: c.emails.general, emailInvoices: c.emails.invoices, emailDomains: c.emails.domains, emailProducts: c.emails.products, emailSupport: c.emails.support,
          }}
        />
      </Card>
      <Card title="Borrar contacto">
        <p className={s.muted} style={{ marginTop: 0 }}>Dejará de recibir los emails que tenga marcados. No afecta a tus servicios ni a tus facturas.</p>
        <ConfirmActionForm action={deleteContactAction} fields={{ contactId: String(c.contactId) }} label="Borrar contacto" confirmText="¿Seguro que quieres borrar este contacto?" confirmLabel="Sí, borrar" redirectTo="/panel/cuenta/contactos/" />
      </Card>
    </div>
  );
}
