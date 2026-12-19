'use client';
// Botón de la derecha de la cabecera. Sin sesión: «Iniciar sesión» (igual que siempre; el HTML estático
// no cambia). Con sesión: «Mi panel» y un menú (Panel, dominios, alojamientos, servidores, Facturas,
// Soporte, Mi cuenta, Cerrar sesión).
// Los enlaces al panel son <a> (carga completa) para no llevar al panel los scripts de la web.
// Las páginas son estáticas: solo si existe la pista `cld_hint` se pregunta a /api/sesion/ (NOTAS.md, punto 44).
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { uneteButton } from '@/content/global';
import { ArrowRight } from './icons';
import s from './Header.module.css';

interface SessionInfo { authenticated: boolean; name?: string }

export function useSiteSession(): SessionInfo | null {
  const [info, setInfo] = useState<SessionInfo | null>(null);
  useEffect(() => {
    if (!document.cookie.split(';').some(c => c.trim().startsWith('cld_hint='))) return;
    let alive = true;
    fetch('/api/sesion/', { credentials: 'same-origin', cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<SessionInfo>) : null))
      .then(d => { if (alive && d?.authenticated) setInfo(d); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  return info;
}

export function AccountButton({ mobile = false, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
  const session = useSiteSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  if (!session) {
    return mobile ? (
      <Link href={uneteButton.href} onClick={onNavigate}>{uneteButton.label}</Link>
    ) : (
      <Link href={uneteButton.href} className={s.unete}>
        <span>{uneteButton.label}</span>
        <span className={s.uneteIcon}><ArrowRight /></span>
      </Link>
    );
  }

  if (mobile) {
    return (
      <>
        <a href="/panel/" onClick={onNavigate}>Mi panel</a>
        <form action="/api/auth/salir/" method="post" className={s.mobileLogout}>
          <button type="submit">Cerrar sesión</button>
        </form>
      </>
    );
  }

  return (
    <div className={s.accountWrap} ref={ref}>
      <button type="button" className={s.unete} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(o => !o)} data-testid="site-account">
        <span>Mi panel</span>
        <span className={s.uneteIcon}><ArrowRight /></span>
      </button>
      {open && (
        <div className={s.accountMenu} role="menu">
          {session.name && <p className={s.accountHello}>Hola, {session.name}</p>}
          <a role="menuitem" href="/panel/">Ir al panel</a>
          <a role="menuitem" href="/panel/dominios/">Mis dominios</a>
          <a role="menuitem" href="/panel/web-cloud/alojamientos/">Mis alojamientos</a>
          <a role="menuitem" href="/panel/bare-metal/vps/">Mis servidores</a>
          <a role="menuitem" href="/panel/facturas/">Facturas</a>
          <a role="menuitem" href="/panel/soporte/">Soporte</a>
          <a role="menuitem" href="/panel/cuenta/">Mi cuenta</a>
          <form action="/api/auth/salir/" method="post">
            <button role="menuitem" type="submit">Cerrar sesión</button>
          </form>
        </div>
      )}
    </div>
  );
}
