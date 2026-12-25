'use client';
// Raya de colores con el personaje de Cloudin asomado detrás: sigue el ratón con la cabeza y la mirada.
// El motor (public/mascota/mascota.js) se carga en el navegador sin pasar por el bundler; hasta entonces
// (o sin JS) se ve la imagen quieta. La sección es decorativa.
//
// `waist`: asomado hasta la cintura, con las manos por delante del borde (sección «Nos gusta ayudarte» de la home).
// Usa otro recorte (mascota-cintura.webp) y, con `greet`, saluda una vez al llegar: un vídeo sin fondo con el mismo
// encuadre que empieza y acaba en la misma postura, que se funde con el personaje. Ver tools/mascota/saludo.py.
import { useEffect, useRef, useState } from 'react';
import s from './Mascot.module.css';

type Mascot = { destroy(): void };
type Rig = { size: number[]; face: { c: number[]; r: number[] }; head: { c: number[]; r: number[] }; eyes: number[][]; eyeR: number; pivot: number[] };
const ENGINE = '/mascota/mascota.js';
const ART = {
  shoulders: { src: '/mascota/mascota.webp', w: 542, h: 402, opts: {} },
  // RIG impreso por tools/mascota/saludo.py. El cuerpo no se inclina (al girar, el borde de pelo del cuerpo asomaría
  // junto a las manos) y apenas sube, para que las manos sigan apoyadas; la cabeza y la mirada siguen el ratón igual
  waist: {
    src: '/mascota/mascota-cintura.webp', w: 650, h: 528,
    opts: {
      rig: { size: [650, 528], face: { c: [328.5, 182], r: [129, 86] }, head: { c: [330, 161], r: [205, 165] }, eyes: [[259.3, 182.7], [396.7, 182.7]], eyeR: 15.5, pivot: [330, 456] } satisfies Rig,
      config: { lean: 0, lift: { up: 5, down: 2 } },
    },
  },
} as const;
// Vídeo del saludo: VP9 con alfa (Chrome, Firefox, Edge) o HEVC con alfa (Safari y cualquier navegador de iPhone/iPad).
// Si el navegador no puede con ninguno de los dos con transparencia, no saluda (mejor que un recuadro blanco).
const GREET = { webm: '/mascota/cloudy-hola.webm', mov: '/mascota/cloudy-hola.mov' };
function greetSource(v: HTMLVideoElement) {
  const ua = navigator.userAgent;
  const webkit = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    || (/AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox|Android/.test(ua));
  if (webkit) return v.canPlayType('video/mp4; codecs="hvc1"') ? GREET.mov : null;
  return v.canPlayType('video/webm; codecs="vp9"') ? GREET.webm : null;
}

type Props = {
  align?: 'center' | 'right';   // 'right': asomado a la derecha (cabecera de Academy)
  className?: string;           // tamaño, posición y colores de la raya los pone quien lo usa (variables CSS)
  down?: boolean;               // se zambulle detrás de la raya (misiones de la home); al volver a false, sube otra vez
  waist?: boolean;              // asomado hasta la cintura, con las manos sobre el borde
  greet?: boolean;              // (con waist) saluda una vez al llegar
};

export function Mascot({ align = 'center', className = '', down = false, waist = false, greet = false }: Props) {
  const section = useRef<HTMLElement>(null);
  const char = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [up, setUp] = useState(false);
  const [greeting, setGreeting] = useState(false);
  const art = ART[waist ? 'waist' : 'shoulders'];

  // Se asoma (sube desde detrás de la raya) la primera vez que la sección entra en pantalla
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) { setUp(true); io.disconnect(); }
    }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    let m: Mascot | undefined, cancelled = false;
    import(/* webpackIgnore: true */ ENGINE).then((mod: { createMascot(el: HTMLElement, opts?: object): Mascot }) => {
      if (!cancelled && char.current) m = mod.createMascot(char.current, art.opts);
    }).catch(() => { /* sin motor: queda la imagen quieta */ });
    return () => { cancelled = true; m?.destroy(); };
  }, [art]);

  // Saludo: cuando ha terminado de subir (≈1 s) y el vídeo puede reproducirse entero, se funde con el personaje,
  // suena una vez y al acabar vuelve el que sigue al ratón (misma postura: no se nota el cambio)
  useEffect(() => {
    const v = video.current;
    if (!up || !greet || !v || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const src = greetSource(v);
    if (!src) return;
    let timer = 0, ready = false, waited = false;
    const play = () => { if (ready && waited) v.play().then(() => setGreeting(true)).catch(() => {}); };
    const onReady = () => { ready = true; play(); };
    const onEnd = () => setGreeting(false);
    v.addEventListener('canplaythrough', onReady, { once: true });
    v.addEventListener('ended', onEnd);
    v.muted = true; v.src = src; v.load();
    timer = window.setTimeout(() => { waited = true; play(); }, 1000);
    return () => { clearTimeout(timer); v.removeEventListener('canplaythrough', onReady); v.removeEventListener('ended', onEnd); };
  }, [up, greet]);

  return (
    <section
      ref={section} aria-hidden="true" data-state={!up ? 'hidden' : down ? 'down' : 'up'}
      className={`${s.section} ${align === 'right' ? s.right : ''} ${waist ? s.waist : ''} ${up ? s.up : ''} ${down ? s.down : ''} ${greeting ? s.greeting : ''} ${className}`}
    >
      <div className={s.stage}>
        <div ref={char} className={s.char}>
          {/* eslint-disable-next-line @next/next/no-img-element -- la <img> es la textura WebGL: debe ser el archivo original */}
          <img src={art.src} alt="" width={art.w} height={art.h} draggable={false} />
          {greet && <video ref={video} className={s.greet} muted playsInline preload="none" aria-hidden="true" />}
        </div>
      </div>
      <div className={s.line}>
        <span /><span /><span /><span /><span /><span />
      </div>
    </section>
  );
}
