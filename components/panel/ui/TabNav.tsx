'use client';
// Pestañas de las fichas de detalle (alojamiento, dominio, VPS…): enlaces, la activa según la ruta.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import s from './ui.module.css';

export interface TabItem { href: string; label: string; exact?: boolean }

export function TabNav({ tabs, label = 'Secciones' }: { tabs: TabItem[]; label?: string }) {
  const pathname = usePathname() ?? '';
  const p = pathname.endsWith('/') ? pathname : `${pathname}/`;
  // La pestaña activa es la de href más largo que encaje (así «Resumen» no se queda activa en las demás).
  const active = [...tabs].filter(t => (t.exact ? p === t.href : p.startsWith(t.href))).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <nav className={s.tabs} aria-label={label}>
      {tabs.map(t => (
        <Link key={t.href} href={t.href} className={s.tab} aria-current={t === active ? 'page' : undefined}>{t.label}</Link>
      ))}
    </nav>
  );
}
