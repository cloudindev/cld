import type { Metadata } from 'next';
import Link from 'next/link';
import { CheckoutLoginForm, CheckoutRegisterForm } from '@/components/compra/AccountForms';
import { CartSummary } from '@/components/compra/CartSummary';
import { CheckoutFrame } from '@/components/compra/CheckoutFrame';
import { CheckoutUnavailable } from '@/components/compra/CheckoutUnavailable';
import s from '@/components/compra/Checkout.module.css';
import { whmcsDomainCart, whmcsFallbackForCart } from '@/lib/orderLinks';
import { checkoutEnabled } from '@/server/compra/data';
import { loadCartView } from '@/server/compra/view';

export const metadata: Metadata = { title: { absolute: 'Tu cuenta | Cloudin' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

// /comprar/cuenta/ · paso 3: entrar con la cuenta de cliente o crearla. Con sesión, se sigue a la revisión.
export default async function Page() {
  const { cart, ctx, quote } = await loadCartView();
  const aside = <CartSummary quote={quote} />;
  // Escrituras de WHMCS apagadas: el carrito se ha podido llenar, pero el pedido se termina en WHMCS.
  if (!checkoutEnabled()) {
    const items = cart?.items ?? [];
    return <CheckoutFrame step={2} aside={items.length ? aside : undefined}><CheckoutUnavailable lastStep={items.length > 0} fallbackHref={items.length ? whmcsFallbackForCart(items) : whmcsDomainCart()} what="tus servicios" /></CheckoutFrame>;
  }
  if (!cart || cart.items.length === 0) {
    return (
      <CheckoutFrame step={2}>
        <section className={s.card} data-testid="empty-cart">
          <h1 className={s.title}>Tu carrito está vacío</h1>
          <p className={s.lead}>Elige primero qué quieres contratar.</p>
          <div className={s.actions} style={{ marginTop: 18 }}><Link className={s.btn} href="/comprar/">Ver productos</Link></div>
        </section>
      </CheckoutFrame>
    );
  }
  if (ctx) {
    return (
      <CheckoutFrame step={2} aside={aside}>
        <section className={s.card}>
          <h1 className={s.title}>Ya has entrado</h1>
          <p className={s.lead}>Compras con la cuenta de <strong>{ctx.email}</strong>. El pedido y su factura irán a esta cuenta.</p>
          <div className={s.actions} style={{ marginTop: 18 }}>
            <Link className={s.btn} href="/comprar/revision/">Continuar con esta cuenta</Link>
            <form action="/api/auth/salir/" method="post"><button className={s.btnGhost} type="submit">No soy yo: cerrar sesión</button></form>
          </div>
        </section>
      </CheckoutFrame>
    );
  }
  return (
    <CheckoutFrame step={2} aside={aside}>
      <header>
        <h1 className={s.title}>Tu cuenta</h1>
        <p className={s.lead}>Entra con tu cuenta de cliente de Cloudin o crea una nueva. Con ella gestionas tus servicios, facturas y tickets.</p>
      </header>
      <section className={s.card} aria-labelledby="ya-cliente">
        <h2 id="ya-cliente" className={s.h2}>Ya soy cliente</h2>
        <CheckoutLoginForm />
      </section>
      <section className={s.card} aria-labelledby="nuevo-cliente">
        <h2 id="nuevo-cliente" className={s.h2}>Soy nuevo</h2>
        <p className={s.muted} style={{ marginBottom: 16 }}>Usamos estos datos para tus facturas. Los pedimos una sola vez.</p>
        <CheckoutRegisterForm />
      </section>
    </CheckoutFrame>
  );
}
