// Marco de las pantallas de la compra: pasos arriba, contenido y resumen del pedido al lado (debajo en móvil).
// Área «compra», NOTAS.md, punto «Compra en la web».
import Link from 'next/link';
import s from './Checkout.module.css';

export const CHECKOUT_STEPS = [
  { href: '/comprar/', label: 'Producto' },
  { href: '/comprar/configurar/', label: 'Configuración' },
  { href: '/comprar/cuenta/', label: 'Tu cuenta' },
  { href: '/comprar/revision/', label: 'Revisión y pago' },
  { href: '/comprar/confirmacion/', label: 'Confirmación' },
] as const;

export function CheckoutFrame({ step, aside, children, lockSteps = false }: { step: number; aside?: React.ReactNode; children: React.ReactNode; lockSteps?: boolean }) {
  return (
    <div className={s.page} data-area="compra">
      <nav aria-label="Pasos de la compra">
        <ol className={s.steps}>
          {CHECKOUT_STEPS.map((st, i) => {
            const state = i < step ? 'done' : i === step ? 'current' : 'todo';
            const label = (
              <>
                <span className={s.bubble} aria-hidden="true">{state === 'done' ? '✓' : i + 1}</span>
                <span className={s.stepLabel}>{st.label}</span>
                {state === 'done' && <span className={s.srOnly}> (hecho)</span>}
              </>
            );
            return (
              <li key={st.href} className={`${s.step} ${state === 'current' ? s.stepCurrent : state === 'done' ? s.stepDone : ''}`} aria-current={state === 'current' ? 'step' : undefined}>
                {state === 'done' && !lockSteps && i < 3 ? <Link href={st.href} style={{ display: 'contents' }}>{label}</Link> : label}
              </li>
            );
          })}
        </ol>
      </nav>
      <div className={aside ? s.layout : undefined}>
        <div className={s.main}>{children}</div>
        {aside && <aside className={s.aside} aria-label="Tu pedido">{aside}</aside>}
      </div>
    </div>
  );
}

/** Aviso de la URL (`?aviso=`) tras una acción que no se pudo hacer. */
export function CheckoutAviso({ aviso }: { aviso: string | string[] | undefined }) {
  const key = Array.isArray(aviso) ? aviso[0] : aviso;
  const text =
    key === 'cambiado' ? 'El carrito había cambiado (quizá en otra pestaña). Revisa los datos y vuelve a intentarlo.'
    : key === 'limite' ? 'Has hecho demasiados cambios seguidos. Espera un momento y vuelve a intentarlo.'
    : key === 'incompleto' ? 'Falta algún dato para seguir: revisa los avisos de cada producto.'
    : null;
  return text ? <p className={s.warn} role="status">{text}</p> : null;
}
