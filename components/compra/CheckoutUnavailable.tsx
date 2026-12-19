// Compra de la web apagada (WHMCS_WRITE_ENABLED=false con el WHMCS real): se manda al carrito de WHMCS de
// siempre con el mismo producto o dominio, en vez de dejar un proceso que no puede terminar.
import s from './Checkout.module.css';

export function CheckoutUnavailable({ fallbackHref, what = 'este producto' }: { fallbackHref: string; what?: string }) {
  return (
    <section className={s.card} data-testid="checkout-unavailable">
      <h1 className={s.title}>Contrata en el panel de clientes</h1>
      <p className={s.lead}>
        La compra desde la web todavía se está activando. Mientras tanto puedes contratar {what} en nuestro panel de clientes, con los mismos precios.
      </p>
      <div className={s.actions} style={{ marginTop: 20 }}>
        <a className={s.btn} href={fallbackHref} rel="nofollow">Continuar en el panel de clientes</a>
        <a className={s.btnGhost} href="/contacto/">Prefiero que me llaméis</a>
      </div>
    </section>
  );
}
