// «¿Necesitas más?»: el monstruo de Cloudin (imagen) y, a su lado, las tarjetas de los servicios de la familia
// (contenido en `family` de content/home.ts; ver NOTAS.md, punto 57). `extra` va debajo del monstruo.
import Image from 'next/image';
import type { ReactNode } from 'react';
import { family } from '@/content/home';
import s from './Family.module.css';

type Icon = (typeof family.services)[number]['icon'];

// Iconos de línea, decorativos: uno por servicio.
const ICONS: Record<Icon, ReactNode> = {
  seo: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5M7.5 12.5l2-2.2 2 1.4 2.5-3.2" /></>,
  ia: <><path d="M12 3c.7 4.3 2.7 6.3 7 7-4.3.7-6.3 2.7-7 7-.7-4.3-2.7-6.3-7-7 4.3-.7 6.3-2.7 7-7Z" /><path d="M19 15.5c.3 1.7 1 2.4 2.5 2.7-1.5.3-2.2 1-2.5 2.6-.3-1.6-1-2.3-2.5-2.6 1.5-.3 2.2-1 2.5-2.7Z" /></>,
  tent: <><path d="M3 20 12 5l9 15H3Z" /><path d="M12 5v15M8.5 20 12 13.5l3.5 6.5M12 5l-1.5-2.5M12 5l1.5-2.5" /></>,
  buffet: <><path d="M3 16a9 9 0 0 1 18 0" /><path d="M2 16h20M12 7V5.5M10.5 5.5h3M5 19.5h14" /></>,
  camp: <><path d="M12 3 6.5 11h3L5 17.5h14L14.5 11h3L12 3Z" /><path d="M12 17.5V21" /></>,
  visit: <><rect x="4" y="3.5" width="16" height="17" rx="2.5" /><circle cx="12" cy="10" r="2.6" /><path d="M7.8 17c.7-2 2.3-3 4.2-3s3.5 1 4.2 3M9.5 3.5v2h5v-2" /></>,
};

export function Family({ extra }: { extra?: ReactNode }) {
  return (
    <section className={s.section} aria-label={family.intro.alt}>
      <div className={s.intro}>
        <Image src={family.intro.src} alt={family.intro.alt} width={652} height={414} sizes="(max-width: 767px) 260px, 300px" />
        {extra && <div className={s.extra}>{extra}</div>}
      </div>
      <ul className={s.grid}>
        {family.services.map(f => (
          <li key={f.name}>
            <a className={`${s.card} ${s[f.theme]}`} href={f.href} target="_blank" rel="noopener"
              aria-label={`${f.name}: ${f.title}, ${f.subtitle.toLowerCase()} ${family.newTab}`}>
              <svg className={s.icon} viewBox="0 0 24 24" aria-hidden="true">{ICONS[f.icon]}</svg>
              <span className={s.title}>{f.title}</span>
              <span className={s.subtitle}>{f.subtitle}</span>
              <span className={s.name}>{f.name}</span>
              <span className={s.more}>{family.more}
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7" /></svg>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
