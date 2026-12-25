'use client';
// «Casos de éxito» (RevSlider slider-7 tipo carrusel en el original): 3 diapositivas, sin autoplay,
// flechas laterales (ocultas por debajo de 778px), arrastre táctil y zoom «Ken Burns» al entrar.
import { useRef, useState, type CSSProperties } from 'react';
import { portfolio } from '@/content/home';
import { ChevronRight } from '@/components/layout/icons';
import s from './Portfolio.module.css';

const N = portfolio.slides.length;

export function Portfolio() {
  const [index, setIndex] = useState(0);
  const [kb, setKb] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number } | null>(null);

  // Índice anterior: la diapositiva que salta de un lado al otro (p. ej. de la izquierda a «esperando») cambia de sitio
  // sin animación, para que no cruce la pantalla
  const prev = useRef(0);
  const go = (d: number) => { setIndex(i => { prev.current = i; return (i + d + N) % N; }); setKb(k => k + 1); };
  const relOf = (i: number, at: number) => { const r = (i - at + N) % N; return r === N - 1 ? -1 : r; };
  const rel = (i: number) => relOf(i, index);

  return (
    <div className={s.module} ref={wrap}
      onPointerDown={e => { drag.current = { x: e.clientX }; }}
      onPointerUp={e => { if (drag.current) { const dx = e.clientX - drag.current.x; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); } drag.current = null; }}
      aria-roledescription="carrusel" aria-label="Casos de éxito"
    >
      {portfolio.slides.map((sl, i) => {
        const r = rel(i);
        return (
          <div key={sl.id} className={`${s.slide} ${s[`n${sl.images.length}`]}`} data-rel={r} aria-hidden={r !== 0} role="group" aria-roledescription="diapositiva"
            style={Math.abs(r - relOf(i, prev.current)) > 1 ? { transition: 'none' } : undefined}>
            {sl.images.map((img, j) => {
              if (typeof img === 'object' && 'placeholder' in img) return <div key={`ph-${j}`} className={`${s.layer} ${s.placeholder}`}><span>{portfolio.placeholder}</span></div>;
              // position / size: encuadre y tamaño de la imagen (por defecto, centrada y llenando el hueco); mobilePosition /
              // mobileSize: los mismos en móvil (≤767px), donde los huecos son estrechos; fill: color de fondo del hueco,
              // para cuando la imagen no lo llena entero
              const { src, position, size, mobilePosition, mobileSize, fill } = typeof img === 'string' ? { src: img } :
                (img as { src: string; position?: string; size?: string; mobilePosition?: string; mobileSize?: string; fill?: string });
              const style = { backgroundImage: `url(${src})`, backgroundColor: fill, '--pos': position, '--size': size, '--pos-m': mobilePosition, '--size-m': mobileSize } as CSSProperties;
              return (
                <div key={src} className={s.layer}>
                  <span key={r === 0 ? kb : 'static'} className={`${s.bg} ${r === 0 ? s.kenburns : ''}`} style={style} />
                </div>
              );
            })}
          </div>
        );
      })}
      <span className={s.frame} aria-hidden="true" />
      <button type="button" className={`${s.arrow} ${s.left}`} aria-label="Anterior" onClick={() => go(-1)}><ChevronRight /></button>
      <button type="button" className={`${s.arrow} ${s.right}`} aria-label="Siguiente" onClick={() => go(1)}><ChevronRight /></button>
    </div>
  );
}
