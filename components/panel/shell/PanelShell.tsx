'use client';
// Cáscara del panel (estilo consola de OVH con la marca de Cloudin): barra superior con los cinco
// universos, menú lateral del universo actual y contenido. En móvil (<992 px) el menú es un cajón.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronDown, LifeBuoy, LogOut, Menu, User, X } from 'lucide-react';
import { NAV_ICONS } from './icons';
import { isItemActive, UNIVERSES, universeOf } from './nav-model';
import s from './Shell.module.css';

export interface ShellUser {
  name: string;
  company: string | null;
  clientId: number;
  demo: boolean;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || 'C';
}

function AccountMenu({ user }: { user: ShellUser }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div className={s.account} ref={ref}>
      <button type="button" className={s.accountBtn} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(o => !o)} data-testid="account-menu">
        <span className={s.avatar} aria-hidden="true">{initials(user.name)}</span>
        <span className={s.accountName}>{user.name}</span>
        <ChevronDown size={16} aria-hidden="true" />
        <span className="sr-only">Menú de la cuenta</span>
      </button>
      {open && (
        <div className={s.menu} role="menu">
          <div className={s.menuHead}>
            <div className={s.menuName}>{user.name}</div>
            <div className={s.menuMeta}>{user.company ? `${user.company} · ` : ''}Cliente n.º {user.clientId}{user.demo ? ' · DEMO' : ''}</div>
          </div>
          <Link role="menuitem" className={s.menuItem} href="/panel/cuenta/" onClick={() => setOpen(false)}><User size={16} aria-hidden="true" /> Mi cuenta</Link>
          <Link role="menuitem" className={s.menuItem} href="/panel/soporte/" onClick={() => setOpen(false)}><LifeBuoy size={16} aria-hidden="true" /> Soporte</Link>
          <form action="/api/auth/salir/" method="post">
            <button role="menuitem" type="submit" className={s.menuItem}><LogOut size={16} aria-hidden="true" /> Cerrar sesión</button>
          </form>
        </div>
      )}
    </div>
  );
}

/**
 * `itemBadges`: contador opcional junto a un ítem del menú, por su href (p. ej. tickets con respuesta nueva
 * en «Soporte»). Lo pinta el layout del panel con un componente de servidor dentro de <Suspense>.
 */
export function PanelShell({ user, children, itemBadges }: { user: ShellUser; children: React.ReactNode; itemBadges?: Partial<Record<string, React.ReactNode>> }) {
  const pathname = usePathname() ?? '/panel/';
  const current = universeOf(pathname);
  const universe = UNIVERSES.find(u => u.key === current) ?? UNIVERSES[0]!;
  const [drawer, setDrawer] = useState(false);

  useEffect(() => { setDrawer(false); }, [pathname]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDrawer(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawer]);

  return (
    <div className={s.root}>
      <a className="skip-link" href="#panel-main">Saltar al contenido</a>
      <header className={s.topbar}>
        <button type="button" className={s.burger} aria-expanded={drawer} aria-controls="panel-side" onClick={() => setDrawer(d => !d)}>
          {drawer ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          <span className="sr-only">{drawer ? 'Cerrar el menú' : 'Abrir el menú'}</span>
        </button>
        <Link href="/panel/" className={s.brand} aria-label="Cloudin · inicio del panel">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/wp-content/uploads/2024/04/cloudin.svg" alt="Cloudin" width={100} height={24} />
          <span className={s.brandTag}>Panel</span>
        </Link>
        <nav className={s.universes} aria-label="Secciones del panel">
          {UNIVERSES.map(u => (
            <Link key={u.key} href={u.href} className={s.universe} aria-current={u.key === current ? 'page' : undefined}>{u.label}</Link>
          ))}
        </nav>
        <div className={s.actions}>
          <a href="/academy/" target="_blank" rel="noopener" className={s.iconLink} aria-label="Ayuda: Cloudin Academy (se abre en otra pestaña)"><BookOpen size={16} aria-hidden="true" /><span className={s.iconLabel}>Ayuda</span></a>
          <AccountMenu user={user} />
        </div>
      </header>

      <div className={s.body}>
        {drawer && <button type="button" className={s.drawerBackdrop} aria-label="Cerrar el menú" onClick={() => setDrawer(false)} />}
        <aside id="panel-side" className={`${s.side} ${drawer ? s.sideOpen : ''}`} aria-label="Menú del panel">
          <nav className={s.mobileUniverses} aria-label="Secciones del panel (móvil)">
            {UNIVERSES.map(u => (
              <Link key={u.key} href={u.href} className={s.sideLink} aria-current={u.key === current ? 'page' : undefined}>{u.label}</Link>
            ))}
          </nav>
          <p className={s.sideTitle}>{universe.label}</p>
          <nav aria-label={`Menú de ${universe.label}`}>
            <ul className={s.sideList}>
              {universe.items.map(item => {
                const Icon = NAV_ICONS[item.icon];
                const active = isItemActive(item, pathname, universe.items);
                return (
                  <li key={item.href}>
                    <Link href={item.href} className={s.sideLink} aria-current={active ? 'page' : undefined}>
                      <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                      <span>{item.label}</span>
                      {itemBadges?.[item.href]}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className={s.sideFoot}>
            <strong>¿Necesitas ayuda?</strong>
            Nuestro equipo te responde de lunes a viernes, de 9 a 18 h. <Link href="/panel/soporte/nuevo/">Abrir un ticket</Link>
          </div>
        </aside>
        <main id="panel-main" className={s.main} tabIndex={-1}>
          <div className={s.mainInner}>{children}</div>
        </main>
      </div>
    </div>
  );
}
