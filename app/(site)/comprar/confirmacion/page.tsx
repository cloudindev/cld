import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CheckoutEvent } from '@/components/compra/CheckoutEvent';
import { CheckoutFrame } from '@/components/compra/CheckoutFrame';
import s from '@/components/compra/Checkout.module.css';
import { formatMoney } from '@/lib/panel/format';
import { PAYMENT_METHODS, isPaymentMethod } from '@/server/compra/cart-core';
import { loadCart } from '@/server/compra/cart';
import { buyerOf, paymentDeps } from '@/server/compra/order';
import { orderInvoice } from '@/server/compra/order-core';
import { payments } from '@/server/providers';
import type { InvoiceDetail } from '@/server/providers/billing/types';
import { ticketLink } from '@/components/panel/soporte/ticket-link';
import { ordersOf } from '@/server/cuenta/orders';

export const metadata: Metadata = { title: { absolute: '¡Pedido recibido! | Cloudin' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

// /comprar/confirmacion/ · paso 5: número de pedido, factura, cómo pagar y enlaces al panel. Solo enseña el
// pedido del carrito de ESTA cuenta y una factura de ESTE cliente (orderInvoice comprueba las dos cosas).
export default async function Page() {
  const { cart, ctx } = await loadCart(true);
  if (!ctx) redirect('/iniciar-sesion/?next=%2Fcomprar%2Fconfirmacion%2F');
  if (cart?.status === 'failed') {
    return (
      <CheckoutFrame step={4} lockSteps>
        <section className={s.card} data-testid="order-unknown">
          <h1 className={s.title}>No hemos podido confirmar tu pedido</h1>
          <p className={s.lead}>La conexión con nuestro sistema de facturación se cortó al enviarlo. No lo repitas: en unos minutos revisa tus pedidos o abre un ticket y lo comprobamos por ti.</p>
          <div className={s.actions} style={{ marginTop: 18 }}>
            <a className={s.btn} href="/panel/pedidos/">Ver mis pedidos</a>
            <a className={s.btnGhost} href={ticketLink({ department: 'facturacion', subject: 'Pedido sin confirmar' })}>Abrir un ticket</a>
          </div>
        </section>
      </CheckoutFrame>
    );
  }
  const owned = cart && cart.whmcsOrderId ? await orderInvoice(paymentDeps(), buyerOf(ctx, null), cart).catch(() => ({ kind: 'not_found' as const })) : ({ kind: 'not_found' } as const);
  if (!cart || !cart.whmcsOrderId || cart.accountId !== ctx.accountId) {
    return (
      <CheckoutFrame step={4} lockSteps>
        <section className={s.card} data-testid="no-order">
          <h1 className={s.title}>No hay ningún pedido reciente</h1>
          <p className={s.lead}>Si acabas de hacer uno, lo encontrarás en tu panel.</p>
          <div className={s.actions} style={{ marginTop: 18 }}>
            <a className={s.btn} href="/panel/pedidos/">Ver mis pedidos</a>
            <Link className={s.btnGhost} href="/comprar/">Contratar algo nuevo</Link>
          </div>
        </section>
      </CheckoutFrame>
    );
  }
  const invoice = owned.kind === 'ok' ? owned.invoice : null;
  // El panel (Pedidos) enseña el número de pedido de WHMCS (ordernum), no el id interno que devuelve AddOrder:
  // se busca entre los pedidos de ESTE cliente; si GetOrders falla, queda el id.
  const order = await ordersOf(ctx.clientId).then(list => list.find(o => o.orderId === cart.whmcsOrderId) ?? null).catch(() => null);
  const orderRef = order?.orderNumber ?? String(cart.whmcsOrderId);
  const method = isPaymentMethod(cart.paymentMethod) ? cart.paymentMethod : null;
  const paid = invoice ? invoice.status === 'Paid' || invoice.balanceCents <= 0 : cart.status === 'paid';
  const value = (cart.quote?.subtotalCents ?? invoice?.subtotalCents ?? 0) / 100;
  return (
    <CheckoutFrame step={4} lockSteps>
      <CheckoutEvent
        name="purchase"
        transactionId={String(cart.whmcsOrderId)}
        value={value}
        items={cart.items.map(it => ({ item_id: it.kind === 'product' ? String(it.pid) : `dominio-${it.kind === 'domain' ? it.action : 'otro'}`, item_name: it.kind === 'product' ? `Producto ${it.pid}` : 'Dominio', price: 0 }))}
        once={`purchase-${cart.whmcsOrderId}`}
      />
      <section className={s.hero} data-testid="order-confirmed">
        <span className={s.heroMark} aria-hidden="true">✓</span>
        <h1 className={s.title}>¡Pedido recibido!</h1>
        <p className={s.lead}>Gracias. Tu pedido n.º {orderRef} ya está en marcha. Te avisaremos por correo cuando el servicio esté activo.</p>
      </section>
      <section className={s.card} aria-labelledby="resumen-pedido">
        <h2 id="resumen-pedido" className={s.h2}>Resumen</h2>
        <dl className={s.dl}>
          <dt>Pedido</dt><dd>n.º {orderRef}</dd>
          {invoice && <><dt>Factura</dt><dd>{invoice.invoiceNumber ?? `#${invoice.invoiceId}`}</dd></>}
          {invoice && <><dt>Total</dt><dd>{formatMoney(invoice.totalCents, invoice.currencyCode ?? 'EUR')} (IVA incluido)</dd></>}
          {method && <><dt>Forma de pago</dt><dd>{PAYMENT_METHODS[method]}</dd></>}
          <dt>Estado del pago</dt><dd data-testid="payment-status">{paid ? 'Pagado' : 'Pendiente de pago'}</dd>
        </dl>
      </section>
      {!paid && invoice && <HowToPay method={method} invoice={invoice} />}
      {!invoice && <p className={s.notice}>La factura estará en tu panel en unos minutos.</p>}
      <section className={s.cardSoft} aria-labelledby="siguientes">
        <h2 id="siguientes" className={s.h2}>¿Y ahora?</h2>
        <div className={s.actions}>
          <a className={s.btn} href="/panel/">Ir a mi panel</a>
          <a className={s.btnGhost} href={order ? `/panel/pedidos/${order.orderId}/` : '/panel/pedidos/'}>{order ? 'Ver el pedido' : 'Mis pedidos'}</a>
          {invoice && <a className={s.btnGhost} href={`/panel/facturas/${invoice.invoiceId}/`}>Ver la factura</a>}
        </div>
      </section>
    </CheckoutFrame>
  );
}

function HowToPay({ method, invoice }: { method: keyof typeof PAYMENT_METHODS | null; invoice: InvoiceDetail }) {
  const amount = formatMoney(invoice.balanceCents, invoice.currencyCode ?? 'EUR');
  const ref = invoice.invoiceNumber ?? `#${invoice.invoiceId}`;
  if (method === 'stripe') {
    return (
      <section className={s.warn} data-testid="how-to-pay">
        <span className={s.noticeTitle}>Falta el pago: {amount}</span>
        {payments().configured ? <>Puedes <Link href="/comprar/pago/">pagar ahora con tarjeta</Link> o más tarde desde la factura.</> : <>Paga la factura con tarjeta desde tu panel: <a href={`/panel/facturas/${invoice.invoiceId}/`}>pagar la factura {ref}</a>.</>}
      </section>
    );
  }
  if (method === 'directdebit') {
    return (
      <section className={s.notice} data-testid="how-to-pay">
        <span className={s.noticeTitle}>Domiciliación bancaria</span>
        Cargaremos {amount} en tu cuenta. Si todavía no tienes una cuenta bancaria guardada, añádela en <a href="/panel/formas-de-pago/">Formas de pago</a> para que podamos activar el servicio.
      </section>
    );
  }
  return (
    <section className={s.notice} data-testid="how-to-pay">
      <span className={s.noticeTitle}>Pago por transferencia: {amount}</span>
      Haz la transferencia indicando la factura <strong>{ref}</strong> como concepto. Los datos de la cuenta están en la <a href={`/panel/facturas/${invoice.invoiceId}/`}>factura</a> y en el correo que te hemos enviado. Activamos el servicio al recibirla.
    </section>
  );
}
