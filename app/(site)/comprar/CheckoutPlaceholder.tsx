// Marcador del proceso de compra (área «compra», docs/panel/areas.md). Pasos: producto → configuración →
// cuenta → revisión y pago → confirmación. Lo sustituye el agente de Compra.
import Link from 'next/link';
import s from '@/components/login/Login.module.css';

export const STEPS = [
  { href: '/comprar/', label: 'Producto' },
  { href: '/comprar/configurar/', label: 'Configuración' },
  { href: '/comprar/cuenta/', label: 'Tu cuenta' },
  { href: '/comprar/revision/', label: 'Revisión y pago' },
  { href: '/comprar/confirmacion/', label: 'Confirmación' },
] as const;

export function CheckoutPlaceholder({ step, title, text }: { step: number; title: string; text: string }) {
  return (
    <div className={s.page}>
      <section className={s.card} data-testid="under-construction" data-area="compra">
        <ol aria-label="Pasos de la compra" style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px', marginBottom: 24, font: '500 13px/1.4 var(--font-poppins)' }}>
          {STEPS.map((st, i) => (
            <li key={st.href} aria-current={i === step ? 'step' : undefined} style={{ color: i === step ? '#01213a' : '#8a96a3', fontWeight: i === step ? 700 : 500 }}>
              {i + 1}. {st.label}
            </li>
          ))}
        </ol>
        <h1 className={s.title}>{title}</h1>
        <p className={s.text}>{text}</p>
        <p className={s.info}>
          En construcción. Mientras tanto puedes contratar desde los planes de <Link href="/hosting/">hosting</Link> o escribirnos en <Link href="/contacto/">contacto</Link>.
        </p>
      </section>
    </div>
  );
}
