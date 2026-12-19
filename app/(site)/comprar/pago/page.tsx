import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { CheckoutEvent } from '@/components/compra/CheckoutEvent';
import { CheckoutFrame } from '@/components/compra/CheckoutFrame';
import { PaymentBox } from '@/components/compra/PaymentBox';
import s from '@/components/compra/Checkout.module.css';
import { formatMoney } from '@/lib/panel/format';
import { loadCart } from '@/server/compra/cart';
import { buyerOf, paymentDeps } from '@/server/compra/order';
import { orderInvoice } from '@/server/compra/order-core';
import { env } from '@/server/env';
import { payments } from '@/server/providers';

export const metadata: Metadata = { title: { absolute: 'Pago | Cloudin' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

// /comprar/pago/ · pago con tarjeta de la factura del pedido recién creado (Stripe o pasarela simulada).
// Solo el dueño del carrito y de la factura llega aquí; si no, a la confirmación (que explica qué pasa).
export default async function Page() {
  const { cart, ctx } = await loadCart(true);
  if (!ctx) redirect('/iniciar-sesion/?next=%2Fcomprar%2Fpago%2F');
  if (!cart || cart.paymentMethod !== 'stripe' || !cart.whmcsInvoiceId) redirect('/comprar/confirmacion/');
  const owned = await orderInvoice(paymentDeps(), buyerOf(ctx, null), cart);
  if (owned.kind !== 'ok') redirect('/comprar/confirmacion/');
  const invoice = owned.invoice;
  if (invoice.status === 'Paid' || invoice.balanceCents <= 0 || !payments().configured) redirect('/comprar/confirmacion/');
  const amount = formatMoney(invoice.balanceCents, invoice.currencyCode ?? 'EUR');
  return (
    <CheckoutFrame step={3} lockSteps>
      <CheckoutEvent name="add_payment_info" value={invoice.totalCents / 100} items={[]} once={`pay-${invoice.invoiceId}`} />
      <header>
        <h1 className={s.title}>Paga tu pedido</h1>
        <p className={s.lead}>Pedido creado. Falta el pago de la factura {invoice.invoiceNumber ?? `#${invoice.invoiceId}`}: {amount} (IVA incluido).</p>
      </header>
      <section className={s.card}>
        <PaymentBox mode={payments().name === 'mock' ? 'mock' : 'stripe'} publishableKey={env().NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? null} amountLabel={amount} invoiceHref={`/panel/facturas/${invoice.invoiceId}/`} />
        <p className={s.muted} style={{ marginTop: 14 }}>
          ¿Prefieres pagar más tarde o de otra forma? La factura queda en tu panel: <a href={`/panel/facturas/${invoice.invoiceId}/`}>ver la factura</a>.
        </p>
      </section>
    </CheckoutFrame>
  );
}
