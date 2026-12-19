'use client';
// Error inesperado en la compra: sin detalles internos y con salidas (reintentar, contacto).
import s from '@/components/compra/Checkout.module.css';

export default function CheckoutError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className={s.page}>
      <section className={s.card} role="alert">
        <h1 className={s.title}>Algo ha fallado</h1>
        <p className={s.lead}>No hemos podido cargar este paso de la compra. Tu carrito sigue guardado.</p>
        <div className={s.actions} style={{ marginTop: 18 }}>
          <button className={s.btn} type="button" onClick={reset}>Reintentar</button>
          <a className={s.btnGhost} href="/contacto/">Escríbenos</a>
        </div>
      </section>
    </div>
  );
}
