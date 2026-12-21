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

function PhoneAnimation({ domain }: { domain: string }) {
  const video = useRef<HTMLVideoElement>(null);

  // Siempre en marcha, sin botón de pausa y también con «movimiento reducido» (a petición del cliente).
  // Solo se para fuera de pantalla o con la pestaña oculta, para no gastar datos ni batería.
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    let visible = false;
    const sync = () => {
      if (!visible || document.hidden) el.pause();
      else el.play().catch(() => {});
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      sync();
    });
    observer.observe(el);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  return (
    <div className={s.scene}>
      <video ref={video} className={s.video} poster="/video/hero-dominio.webp"
        src="/video/hero-dominio.mp4?v=2" muted loop playsInline preload="none" aria-hidden="true" />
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
  // La extensión sugerida solo aparece en la vista previa. El panel recibe la consulta original.
  const name = query.trim().toLowerCase().replace(/^https?:\/\//, '').split(/[/?#]/)[0]?.replace(/\s+/g, '-') ?? '';
  const domain = name && !name.includes('.') ? name + '.com' : name;

  return (
    <section className={s.section} aria-labelledby="hero-title">
      <div className={s.card}>
        <div className={s.copy}>
          <p className={s.offer}>Tu dominio desde <strong>1&nbsp;€</strong></p>
          <h1 id="hero-title" className={s.title}>Ponle nombre a tu idea.</h1>
          <p className={s.lead}>Tu dirección en internet, como tupanaderia.com. Pero sin césped que cortar.</p>
          <form className={s.form} action={searchAction} method="post" target={searchTarget} rel={searchTarget ? 'noopener' : undefined} aria-label="Buscar dominio">
            <Globe />
            <span className={s.field}>
              <input name="query" type="text" aria-label="Escribe tu dominio"
                autoCapitalize="none" autoComplete="off" spellCheck={false} required maxLength={253}
                value={query} onChange={event => setQuery(event.target.value)} />
              {/* «placeholder» propio: el atributo nativo no deja animar la extensión */}
              {!query && <span className={s.hint} aria-hidden="true">Escribe tu dominio<RotatingExt active={!query} /></span>}
            </span>
            <button type="submit" aria-label={domainSearch.submit}>
              Buscar<span> dominio</span>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7" /></svg>
            </button>
          </form>
          <a className={s.more} href="#pp-panel">Ver planes de hosting
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16m-7-7 7 7 7-7" /></svg>
          </a>
        </div>
        <PhoneAnimation domain={domain} />
      </div>
    </section>
  );
}
