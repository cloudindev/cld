import s from '@/components/compra/Checkout.module.css';

// Carga de las pantallas de la compra (lee el carrito y los precios de WHMCS).
export default function Loading() {
  return (
    <div className={s.page} aria-busy="true" aria-live="polite">
      <p className={s.srOnly}>Cargando…</p>
      <div className={s.layout}>
        <div className={s.main}>
          <div className={s.skeleton} style={{ height: 40, width: '60%' }} />
          <div className={s.card}><div className={s.skeleton} /><div className={s.skeleton} style={{ marginTop: 12, width: '80%' }} /><div className={s.skeleton} style={{ marginTop: 12, width: '50%' }} /></div>
          <div className={s.card}><div className={s.skeleton} /><div className={s.skeleton} style={{ marginTop: 12, width: '70%' }} /></div>
        </div>
        <div className={s.summary}><div className={s.skeleton} /><div className={s.skeleton} style={{ marginTop: 12 }} /></div>
      </div>
    </div>
  );
}
