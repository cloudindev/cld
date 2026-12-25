'use client';

import { useEffect, useRef, useState } from 'react';
import { domainSearch } from '@/content/home';
import s from './VideoHero.module.css';

function Globe() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" />
      <ellipse cx="12" cy="12" rx="4" ry="9.5" />
      <path d="M3 12h18" />
    </svg>
  );
}

// Vídeo del hero. Al escribir un dominio (`typing` cambia con cada tecla) entra el segundo vídeo desde el principio,
// sin bucle: uno de SECOND_VIDEOS al azar cada vez (hero-dominio-2 o hero-dominio-3, alternados aleatoriamente); al terminar vuelve el primero, en bucle. Para no repetirlo a cada rato, vuelve a
// entrar solo si se escribe otra vez cuando han pasado 60 s desde que terminó. El segundo solo se descarga al poner el foco en
// el buscador (`warm`), para no gastar datos si nadie escribe.
const REPLAY_AFTER_MS = 60_000;
// `frame`: encuadre propio (hero-dominio-3 lleva la tarjeta «Compra online» pegada a la derecha y se encuadra más a la derecha).
// `panAt`: hasta ese segundo el vídeo va con un encuadre aún más a la derecha (`.early`: la chica con el panel de gafas, que
// deja margen); en ese momento solo se ve el cielo y se desliza suavemente al encuadre de la tienda, que no corta la tarjeta.
const SECOND_VIDEOS = [
  { src: '/video/hero-dominio-2.mp4?v=2', frame: '', panAt: 0 },
  { src: '/video/hero-dominio-3.mp4?v=1', frame: 'shop', panAt: 6.2 },
] as const;
type SecondVideo = (typeof SECOND_VIDEOS)[number];
const pickSecond = (): SecondVideo => SECOND_VIDEOS[Math.floor(Math.random() * SECOND_VIDEOS.length)]!;

function PhoneAnimation({ domain, typing, warm }: { domain: string; typing: number; warm: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const second = useRef<HTMLVideoElement>(null);
  const [playingSecond, setPlayingSecond] = useState(false);
  const playingRef = useRef(false);
  const visibleRef = useRef(false);
  const endedAt = useRef(-Infinity);
  // Vídeo que toca la próxima vez. Se elige en el navegador (no en el servidor, para no desajustar la hidratación) y,
  // al terminar, se sortea el siguiente, que se precarga si el buscador sigue con el foco.
  const [secondVid, setSecondVid] = useState<SecondVideo | undefined>(undefined);
  useEffect(() => { setSecondVid(pickSecond()); }, []);
  const [early, setEarly] = useState(true);

  // Siempre en marcha, sin botón de pausa y también con «movimiento reducido» (a petición del cliente).
  // Solo se para fuera de pantalla o con la pestaña oculta, para no gastar datos ni batería.
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    const sync = () => {
      const on = visibleRef.current && !document.hidden;
      const active = playingRef.current ? second.current : el;
      const idle = playingRef.current ? el : second.current;
      idle?.pause();
      if (!on) active?.pause();
      else active?.play().catch(() => {});
    };
    const observer = new IntersectionObserver(([entry]) => {
      visibleRef.current = !!entry?.isIntersecting;
      sync();
    });
    observer.observe(el);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  // Precarga del segundo vídeo al poner el foco en el buscador
  useEffect(() => {
    const el = second.current;
    if (warm && el && secondVid && el.preload === 'none') { el.preload = 'auto'; el.load(); }
  }, [warm, secondVid]);

  // Escribe: entra el segundo vídeo desde el principio (la primera vez, o si hace 60 s o más que terminó)
  useEffect(() => {
    if (!typing || playingRef.current || Date.now() - endedAt.current < REPLAY_AFTER_MS) return;
    const el = second.current;
    if (!el) return;
    playingRef.current = true;
    setEarly(true);
    setPlayingSecond(true);
    video.current?.pause();
    el.currentTime = 0;
    el.play().catch(() => { playingRef.current = false; setPlayingSecond(false); video.current?.play().catch(() => {}); });
  }, [typing]);

  // Al terminar el segundo, vuelve el primero
  const backToFirst = () => {
    playingRef.current = false;
    endedAt.current = Date.now();
    setPlayingSecond(false);
    // Sortea el siguiente (puede repetir). Se cambia cuando el segundo ya se ha desvanecido (0,4 s), para que su último
    // fotograma no desaparezca de golpe; si el buscador sigue con el foco, se precarga ya.
    const next = pickSecond();
    window.setTimeout(() => {
      if (playingRef.current) return;
      setEarly(true);
      if (next === secondVid) return;
      if (second.current) second.current.preload = warm ? 'auto' : 'none';
      setSecondVid(next);
    }, 450);
    if (visibleRef.current && !document.hidden) video.current?.play().catch(() => {});
  };

  return (
    <div className={s.scene}>
      <video ref={video} className={`${s.video} ${s.first} ${playingSecond ? s.off : ''}`} poster="/video/hero-dominio.webp"
        src="/video/hero-dominio.mp4?v=2" muted loop playsInline preload="none" aria-hidden="true" />
      <video ref={second} className={`${s.video} ${s.second} ${secondVid?.frame ? s[secondVid.frame] : ''} ${secondVid?.panAt && early ? s.early : ''} ${playingSecond ? s.on : ''}`}
        src={secondVid?.src} muted playsInline preload="none" aria-hidden="true" onEnded={backToFirst}
        onTimeUpdate={e => { if (early && secondVid?.panAt && e.currentTarget.currentTime >= secondVid.panAt) setEarly(false); }} />
      {domain && (
        <div className={s.badge} aria-hidden="true">
          <Globe />
          <span dir="ltr">{domain}</span>
          <svg className={s.pointer} viewBox="0 0 26 26"><path d="M3 2 23 12 14 14 10 23Z" /></svg>
        </div>
      )}
    </div>
  );
}

// Extensiones que van rotando detrás de «Escribe tu dominio» mientras el campo está vacío.
const EXTS = ['.es', '.com', '.ai', '.net', '.org', '.io', '.shop', '.app', '.eu'];

function RotatingExt({ active }: { active: boolean }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (!active || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => setI(n => (n + 1) % EXTS.length), 1700);
    return () => window.clearInterval(id);
  }, [active]);
  // `key` cambia con cada extensión para que la animación de entrada vuelva a empezar.
  return <span key={i} className={s.ext}>{EXTS[i]}</span>;
}

// `searchAction`/`searchTarget` los calcula la página en el servidor con domainSearchForm (compra de la web o carrito de WHMCS).
export function VideoHero({ searchAction, searchTarget }: { searchAction: string; searchTarget: string | undefined }) {
  const [query, setQuery] = useState('');
  // Cada tecla con texto en el campo sube `typing`: lanza el segundo vídeo si toca (ver PhoneAnimation)
  const [typing, setTyping] = useState(0);
  const [warm, setWarm] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const filled = query.trim() !== '';
  // La extensión sugerida solo aparece en la vista previa. El panel recibe la consulta original.
  const name = query.trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0]?.replace(/\s+/g, '-') ?? '';
  const domain = name && !name.includes('.') ? name + '.com' : name;

  return (
    <section className={s.section} aria-labelledby="hero-title">
      <div className={s.card}>
        <div className={s.copy}>
          <p className={s.eyebrow}>Dominios y hosting</p>
          <h1 id="hero-title" className={s.title}>Ponle nombre a <span className={s.mark}>tu idea.</span></h1>
          <p className={s.lead}>Busca el dominio para lanzar tu negocio online</p>
          <form className={`${s.form} ${filled ? s.filled : ''}`} action={searchAction} method="post" target={searchTarget} rel={searchTarget ? 'noopener' : undefined} aria-label="Buscar dominio">
            <Globe />
            <span className={s.field}>
              <input ref={input} name="query" type="text" aria-label="Escribe tu dominio"
                autoCapitalize="none" autoComplete="off" spellCheck={false} required maxLength={253}
                value={query} onFocus={() => setWarm(true)}
                onChange={event => { const v = event.target.value; if (v.trim()) setTyping(n => n + 1); setQuery(v); }} />
              {/* «placeholder» propio: el atributo nativo no deja animar la extensión */}
              {!query && <span className={s.hint} aria-hidden="true">Escribe tu dominio<RotatingExt active={!query} /></span>}
              {/* Borrar de un toque lo escrito (vuelve el foco al campo) */}
              {query && (
                <button type="button" className={s.clear} aria-label="Borrar el dominio escrito" onClick={() => { setQuery(''); input.current?.focus(); }}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg>
                </button>
              )}
            </span>
            <button type="submit" className={s.submit} aria-label={domainSearch.submit}>
              Buscar<span> dominio</span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7" /></svg>
            </button>
          </form>
          <a className={s.more} href="#pp-panel">Ver planes de hosting
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16m-7-7 7 7 7-7" /></svg>
          </a>
        </div>
        <PhoneAnimation domain={domain} typing={typing} warm={warm} />
      </div>
    </section>
  );
}
