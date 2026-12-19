import type { Metadata } from 'next';
import { Card, ErrorState, Notice, OpenTicketButton, uiStyles as s } from '@/components/panel/ui';
import { BillingDetailsForm } from '@/components/panel/cuenta/BillingDetailsForm';
import { countryOptions } from '@/components/panel/cuenta/countries';
import { formatDate } from '@/lib/panel/format';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import { customerMessageOf } from '@/server/providers/errors';

export const metadata: Metadata = { title: 'Mi cuenta' };

// /panel/cuenta/ · datos de facturación (WHMCS GetClientsDetails → UpdateClient, con VIES). Área «cuenta».
export default async function AccountPage() {
  const ctx = await requirePanelContext('/panel/cuenta/');
  let client;
  try {
    client = await billing().getClientDetails(ctx.clientId);
  } catch (error) {
    return <Card><ErrorState message={customerMessageOf(error)} action={<OpenTicketButton department="facturacion" subject="Datos de facturación" />} /></Card>;
  }
  const writable = billing().writeEnabled;
  return (
    <div className={s.stack}>
      {!writable && (
        <Notice tone="warning" title="Todavía no se pueden guardar cambios desde el panel">
          Puedes revisar tus datos. Para cambiarlos ahora, abre un ticket a Facturación y lo hacemos nosotros.
        </Notice>
      )}
      <Card title="Datos de facturación" actions={<span className={s.muted} style={{ fontSize: 13 }}>Cliente n.º {ctx.clientId}{client.createdAt ? ` · desde ${formatDate(client.createdAt)}` : ''}</span>}>
        <BillingDetailsForm
          email={client.email}
          countries={countryOptions(client.country)}
          initial={{
            firstName: client.firstName,
            lastName: client.lastName,
            companyName: client.companyName ?? '',
            taxId: client.taxId ?? '',
            address1: client.address1,
            address2: client.address2 ?? '',
            city: client.city,
            state: client.state,
            postcode: client.postcode,
            country: client.country || 'ES',
            phone: client.phoneNumber ?? '',
          }}
        />
      </Card>
    </div>
  );
}
