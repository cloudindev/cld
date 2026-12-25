'use client';
/* eslint-disable @next/next/no-img-element -- piezas de gominola decorativas, ya en webp y de tamaño fijo */
// Barra bajo el menú con los tres tipos de hosting. En /hosting/ son anclas a cada sección y se marca la que se está
// viendo (IntersectionObserver); en las páginas de cada tipo enlazan a esas páginas y se marca la actual.
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import s from './Hosting.module.css';

export type SubnavItem = { label: string; href: string; jelly: 'web' | 'cloud' | 'chip'; tone: string };

export function Subnav({ items, extra, current, currentExtra, spy = false }: { items: SubnavItem[]; extra?: { label: string; href: string }[]; current?: string; currentExtra?: string; spy?: boolean }) {
  const [active, setActive] = useState<string | undefined>(current);
  const nav = useRef<HTMLElement>(null);

  // Marca cuándo va fijada bajo el menú: solo entonces se pone por encima del contenido (si no, taparía la mitad de
  // arriba de los puntos negros de la primera fila)
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const stuck = el.getBoundingClientRect().top <= parseFloat(getComputedStyle(el).top) + 0.5 && window.scrollY > 0;
      el.toggleAttribute('data-stuck', stuck);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(check); };
    check();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame); };
  }, []);

  useEffect(() => {
    if (!spy) return;
    const ids = items.map(i => i.href.replace(/^#/, ''));
    const els = ids.map(id => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const seen = new Map<string, boolean>();
    const io = new IntersectionObserver(entries => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting);
      const first = ids.find(id => seen.get(id));
      setActive(first ? `#${first}` : undefined);
    }, { rootMargin: '-45% 0px -50% 0px' });
    els.forEach(el => io.observe(el));
    return () => io.disconnect();
  }, [items, spy]);

  return (
    <nav ref={nav} className={s.subnav} aria-label="Tipos de hosting">
      <div className={s.subnavIn}>
        <ul className={s.subnavList}>
          {items.map((it, i) => {
            const on = active === it.href;
            const body = (
              <>
                <img src={`/jelly/${it.jelly}.webp`} alt="" width={34} height={34} />
                <span>{it.label}</span>
                <span className={s.subnavNum} aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
              </>
            );
            return (
              <li key={it.href} className={s[`t_${it.tone}`]}>
                {it.href.startsWith('#')
                  ? <a href={it.href} className={s.subnavItem} aria-current={on ? 'location' : undefined}>{body}</a>
                  : <Link href={it.href} className={s.subnavItem} aria-current={on ? (currentExtra && currentExtra !== it.href ? 'true' : 'page') : undefined}>{body}</Link>}
              </li>
            );
          })}
        </ul>
        {extra && (
          <div className={s.subnavExtra}>
            <span>Casos de uso</span>
            {extra.map(e => <Link key={e.href} href={e.href} aria-current={currentExtra === e.href ? 'page' : undefined}>{e.label}</Link>)}
          </div>
        )}
      </div>
    </nav>
  );
}
