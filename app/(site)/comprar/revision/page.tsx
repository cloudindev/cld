import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CartSummary } from '@/components/compra/CartSummary';
import { CheckoutFrame } from '@/components/compra/CheckoutFrame';
import { CheckoutUnavailable } from '@/components/compra/CheckoutUnavailable';
import { ReviewForm, type PaymentOption } from '@/components/compra/ReviewForm';
import s from '@/components/compra/Checkout.module.css';
import { formatMoney } from '@/lib/panel/format';
import { whmcsDomainCart } from '@/lib/orderLinks';
import { withTax } from '@/server/compra/cart-core';
import { checkoutEnabled } from '@/server/compra/data';
import { loadCartView } from '@/server/compra/view';
import { billing, payments } from '@/server/providers';
import { customerMessageOf } from '@/server/providers/errors';
import type { ClientDetails } from '@/server/providers/billing/types';

export const metadata: Metadata = { title: { absolute: 'Revisión y pago | Cloudin' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

// /comprar/revision/ · paso 4: datos de facturación (de WHMCS, del cliente de la sesión), líneas con precios
// de WHMCS, IVA estimado, forma de pago y confirmación (AddOrder).
export default async function Page() {
  if (!checkoutEnabled()) return <CheckoutFrame step={3}><CheckoutUnavailable fallbackHref={whmcsDomainCart()} what="tus servicios" /></CheckoutFrame>;
  const { cart, ctx, quote } = await loadCartView();
  if (!ctx) redirect('/comprar/cuenta/');
  if (!cart || !quote || cart.items.length === 0) {
    return (
      <CheckoutFrame step={3}>
        <section className={s.card} data-testid="empty-cart">
          <h1 className={s.title}>No hay nada que revisar</h1>
          <p className={s.lead}>Tu carrito está vacío o el pedido ya se ha enviado.</p>
          <div className={s.actions} style={{ marginTop: 18 }}>
            <Link className={s.btn} href="/comprar/">Ver productos</Link>
            <a className={s.btnGhost} href="/panel/pedidos/">Ver mis pedidos</a>
          </div>
        </section>
      </CheckoutFrame>
    );
  }
  if (quote.issues.length > 0) redirect('/comprar/configurar/?aviso=incompleto');

  let client: ClientDetails | null = null;
  let clientError: string | null = null;
  try {
    client = await billing().getClientDetails(ctx.clientId);
  } catch (error) {
    clientError = customerMessageOf(error);
  }
  const full = client ? withTax(quote, { country: client.country, postcode: client.postcode, taxId: client.taxId }) : null;
  const transfers = cart.items.flatMap(it => (it.kind === 'domain' && it.action === 'transfer' ? [it.domain] : []));
  const methods: PaymentOption[] = [
    { value: 'stripe', title: 'Tarjeta', hint: payments().configured ? 'Pagas ahora, en el paso siguiente' : 'Pagas la factura con tarjeta desde tu panel' },
    { value: 'banktransfer', title: 'Transferencia', hint: 'Activamos el servicio al recibirla' },
    { value: 'directdebit', title: 'Domiciliación SEPA', hint: 'Cargo en tu cuenta bancaria' },
  ];
  return (
    <CheckoutFrame step={3} aside={<CartSummary quote={full ?? quote} />}>
      <header>
        <h1 className={s.title}>Revisión y pago</h1>
        <p className={s.lead}>Comprueba el pedido y tus datos de facturación antes de confirmar.</p>
      </header>
      <section className={s.card} aria-labelledby="datos-facturacion">
        <div className={s.cardHead}>
          <h2 id="datos-facturacion" className={s.h2}>Datos de facturación</h2>
          <a className={s.muted} href="/panel/cuenta/">Cambiar en mi cuenta</a>
        </div>
        {client ? (
          <dl className={s.dl}>
            <dt>Titular</dt><dd>{client.companyName ? `${client.companyName} · ` : ''}{client.firstName} {client.lastName}</dd>
            <dt>NIF</dt><dd>{client.taxId ?? '—'}</dd>
            <dt>Dirección</dt><dd>{client.address1}, {client.postcode} {client.city} ({client.state}), {client.country}</dd>
            <dt>Correo</dt><dd>{client.email}</dd>
          </dl>
        ) : (
          <p className={s.warn} role="status">No hemos podido leer tus datos de facturación ({clientError}). Puedes seguir: la factura saldrá con los datos de tu cuenta.</p>
        )}
      </section>
      <section className={s.card} aria-labelledby="lineas">
        <h2 id="lineas" className={s.h2}>Tu pedido</h2>
        <ul className={s.summaryList}>
          {quote.lines.map(l => (
            <li key={`${l.index}-${l.key}`} className={s.summaryItem}>
              <span>{l.title}<small>{l.detail}</small></span>
              <span className={s.summaryAmount}>{formatMoney(l.amountCents, quote.currency)}</span>
            </li>
          ))}
        </ul>
        <p className={s.muted} style={{ marginTop: 12 }}><Link href="/comprar/configurar/">Cambiar el pedido</Link></p>
      </section>
      <ReviewForm methods={methods} transfers={transfers} totalLabel={formatMoney(full?.totalCents ?? quote.subtotalCents, quote.currency)} />
    </CheckoutFrame>
  );
}
