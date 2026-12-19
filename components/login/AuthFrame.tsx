// Marco común de las pantallas de acceso (iniciar sesión, verificar, crear cuenta, recuperar): la nube de
// gominola a la izquierda y la tarjeta del formulario a la derecha, como /iniciar-sesion/ (NOTAS.md, punto 32).
import { JellyCloud } from '@/components/home/JellyCloud';
import s from './Login.module.css';

export function AuthFrame({ title, text, asideText, children, foot }: { title: string; text: string; asideText: string; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <div className={s.page}>
      <div className={s.wrap}>
        <aside className={s.aside} aria-hidden="true">
          <JellyCloud alt="" className={s.cloud} />
          <p className={s.asideTitle}>CLOUDIN</p>
          <p className={s.asideText}>{asideText}</p>
        </aside>
        <section className={s.card}>
          <h1 className={s.title}>{title}</h1>
          <p className={s.text}>{text}</p>
          {children}
          {foot && <p className={s.foot}>{foot}</p>}
        </section>
      </div>
    </div>
  );
}
