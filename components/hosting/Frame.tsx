// Marco de las páginas de hosting: dos raíles verticales grises (los bordes del contenedor) y, entre fila y fila,
// una línea gris a todo el ancho de la ventana. Donde una línea se cruza con un raíl o con una división interior hay
// un punto negro. Cada fila recibe en `marks` las posiciones (en %) de las divisiones verticales que tocan su línea
// de arriba: las suyas y las de la fila anterior (ver `rows()`).
import type { ReactNode } from 'react';
import s from './Hosting.module.css';

export function Rails({ children }: { children: ReactNode }) {
  return (
    <div className={s.rails}>
      {children}
      <div className={s.end} aria-hidden="true"><span className={`${s.dot} ${s.l}`} /><span className={`${s.dot} ${s.r}`} /></div>
    </div>
  );
}

type RowProps = { children: ReactNode; marks?: number[]; className?: string; id?: string; as?: 'div' | 'section'; label?: string };

export function Row({ children, marks = [], className = '', id, as: Tag = 'div', label }: RowProps) {
  return (
    <Tag id={id} className={`${s.row} ${className}`} aria-label={label}>
      <span className={`${s.dot} ${s.l}`} aria-hidden="true" />
      <span className={`${s.dot} ${s.r}`} aria-hidden="true" />
      {marks.map(m => <span key={m} className={`${s.dot} ${s.mark}`} style={{ left: `${m}%` }} aria-hidden="true" />)}
      {children}
    </Tag>
  );
}

/** Divisiones verticales de una rejilla de `n` columnas iguales (en %). */
export const cols = (n: number) => Array.from({ length: n - 1 }, (_, i) => Math.round(((i + 1) * 10000) / n) / 100);

/** Encadena filas: a cada una le pasa los puntos de sus divisiones y de las de la fila anterior. */
export function rows(list: { key: string; dividers: number[]; render: (marks: number[]) => ReactNode }[]) {
  let prev: number[] = [];
  return list.map(r => {
    const marks = [...new Set([...prev, ...r.dividers])].sort((a, b) => a - b);
    prev = r.dividers;
    return <FragmentKey key={r.key}>{r.render(marks)}</FragmentKey>;
  });
}
function FragmentKey({ children }: { children: ReactNode }) { return <>{children}</>; }

/** Titular a dos tonos: la primera parte oscura y la continuación en gris (como en aside.com), en Oswald. */
export function Heading({ level = 2, title, subtitle, className = '' }: { level?: 1 | 2 | 3; title: string; subtitle?: string; className?: string }) {
  const Tag = `h${level}` as 'h1' | 'h2' | 'h3';
  return (
    <Tag className={`${s.heading} ${level === 1 ? s.h1 : s.h2} ${className}`}>
      <span>{title}</span>
      {subtitle && <span className={s.sub}> {subtitle}</span>}
    </Tag>
  );
}
