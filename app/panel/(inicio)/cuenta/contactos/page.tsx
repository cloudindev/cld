import type { Metadata } from 'next';
import Link from 'next/link';
import { UserPlus, Users } from 'lucide-react';
import { ButtonLink, Card, DataTable, EmptyState, ErrorState, OpenTicketButton, uiStyles as s } from '@/components/panel/ui';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import { customerMessageOf, isProviderError } from '@/server/providers/errors';
import type { Contact } from '@/server/providers/billing/types';

export const metadata: Metadata = { title: 'Contactos' };

const PREF_LABEL: [keyof Contact['emails'], string][] = [['invoices', 'Facturas'], ['general', 'Generales'], ['products', 'Servicios'], ['domains', 'Dominios'], ['support', 'Soporte']];

// /panel/cuenta/contactos/ · contactos del cliente (WHMCS GetContacts). Área «cuenta».
export default async function ContactsPage() {
  const ctx = await requirePanelContext('/panel/cuenta/contactos/');
  let contacts: Contact[];
  try {
    contacts = await billing().listContacts(ctx.clientId);
  } catch (error) {
    const unavailable = isProviderError(error) && (error.kind === 'permission_denied' || error.kind === 'not_configured');
    return (
      <Card title="Contactos">
        {unavailable ? (
          <EmptyState icon={<Users size={26} />} title="Los contactos todavía no están disponibles en el panel" text={customerMessageOf(error)} action={<OpenTicketButton department="facturacion" subject="Contactos de mi cuenta" />} />
        ) : (
          <ErrorState message={customerMessageOf(error)} />
        )}
      </Card>
    );
  }
  return (
    <div className={s.stack}>
      <Card title="Contactos" actions={<ButtonLink href="/panel/cuenta/contactos/nuevo/" small><UserPlus size={15} aria-hidden="true" /> Nuevo contacto</ButtonLink>} flush>
        {contacts.length === 0 ? (
          <EmptyState icon={<Users size={26} />} title="Todavía no tienes contactos" text="Añade a tu gestoría o a otra persona de tu empresa para que reciba las facturas o los avisos de tus servicios. Los contactos no pueden entrar en el panel." action={<ButtonLink href="/panel/cuenta/contactos/nuevo/" variant="secondary">Añadir contacto</ButtonLink>} />
        ) : (
          <DataTable
            caption="Contactos de la cuenta"
            rows={contacts}
            rowKey={c => c.contactId}
            columns={[
              { key: 'name', label: 'Contacto', primary: true, render: c => <><Link href={`/panel/cuenta/contactos/${c.contactId}/`}>{`${c.firstName} ${c.lastName}`.trim()}</Link>{c.companyName && <div className={s.muted} style={{ fontSize: 12, fontWeight: 400 }}>{c.companyName}</div>}</> },
              { key: 'email', label: 'Correo', render: c => c.email },
              { key: 'prefs', label: 'Recibe', render: c => PREF_LABEL.filter(([k]) => c.emails[k]).map(([, l]) => l).join(', ') || 'Nada' },
              { key: 'edit', label: '', align: 'right', render: c => <Link href={`/panel/cuenta/contactos/${c.contactId}/`} aria-label={`Editar a ${c.firstName}`}>Editar</Link> },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
