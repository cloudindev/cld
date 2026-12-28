'use client';
// Selector de hosting (home): pestañas tipo badge agrupadas (Web, VPS, IA; todas con el mismo tamaño de letra) y,
// debajo, la caja de la opción elegida: arriba el título, el texto y el ciclo de pago (mensual por defecto), con la
// pieza de gominola en la esquina de arriba a la derecha; debajo, los 4 primeros planes de WHMCS en fila, sin carrusel. «IA» no tiene planes en WHMCS: muestra sus
// ventajas y el botón de contacto (las mismas de la sección «Hosting para IA»).
// El hosting web solo se contrata al año (lib/whmcs.ts, ANNUAL_ONLY_PIDS): en su pestaña no hay selector de ciclo,
// cada plan enseña su precio al mes con «Contratación anual» debajo y «Contratar» pide el anual.
// Solo se monta la pieza de la pestaña activa: al cambiar, la nueva entra en su sitio y la anterior se destruye.
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { hostingIA, planPicker as c } from '@/content/home';
import { annualMonthly, isAnnualOnly, type Plan, type PlansResult } from '@/lib/whmcs';
import { ICONS } from './AiHosting';
import { JellyCloud } from './JellyCloud';
import s from './PlanPicker.module.css';

type Key = (typeof c.options)[number]['key'];
type PlanKey = Exclude<Key, 'ia'>;
type Cycle = 'monthly' | 'annually';

const MAX_PLANS = 4;     // planes por pestaña (los primeros de PLAN_IDS); la compra admite todos los de PLAN_IDS
const HOP_REST = 3000;   // ms fuera de la caja para que la pieza vuelva a saludar al llegar el ratón (NOTAS.md, punto 34)

const yearly = (p: Plan) => isAnnualOnly(p.pid) && p.annually != null;   // precio fijo al mes, contratación anual
const fmt = (n: number) => n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const JELLY: Record<Key, { image: 'web' | 'cloud' | 'chip'; alt: string }> = {
  web: { image: 'web', alt: c.web.alt },
  vps: { image: 'cloud', alt: c.cloud.alt },
  ia: { image: 'chip', alt: hostingIA.chip.alt },
};

export function PlanPicker({ plans }: { plans: Record<PlanKey, PlansResult> }) {
  const [sel, setSel] = useState<Key>('web');
  const [cycle, setCycle] = useState<Cycle>('monthly');
  const [hop, setHop] = useState(0);
  const away = useRef(-Infinity);   // cuándo salió el ratón de la caja
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const opt = c.options.find(o => o.key === sel)!;
  const all = sel === 'ia' ? null : plans[sel];
  const res = all?.ok ? { ...all, plans: all.plans.slice(0, MAX_PLANS) } : all;

  // Ahorro máximo del pago anual frente a 12 mensualidades (para la etiqueta «-X %»)
  const saving = res?.ok ? Math.max(0, ...res.plans.map(p => (p.monthly && p.annually ? 1 - p.annually / (p.monthly * 12) : 0))) : 0;
  const hasAnnual = !!res?.ok && res.plans.some(p => p.annually != null) && !res.plans.every(yearly);

  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const n = (i + (e.key === 'ArrowRight' ? 1 : c.options.length - 1)) % c.options.length;
    setSel(c.options[n]!.key); tabs.current[n]?.focus(); e.preventDefault();
  };
  const arrive = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || performance.now() - away.current < HOP_REST) return;
    setHop(h => h + 1);
  };

  return (
    <section className={s.section} aria-labelledby="pp-heading">
      <div className={s.head}>
        <div>
          <p className={s.eyebrow}>{c.eyebrow}</p>
          <h2 id="pp-heading" className={s.heading}>{c.heading.before} <span className={s.mark}>{c.heading.mark}</span></h2>
        </div>
        <div className={s.tabs} role="tablist" aria-label="Tipo de hosting">
          {c.options.map((o, i) => (
            <button
              key={o.key}
              ref={el => { tabs.current[i] = el; }}
              type="button"
              role="tab"
              id={`pp-tab-${o.key}`}
              aria-selected={sel === o.key}
              aria-controls="pp-panel"
              tabIndex={sel === o.key ? 0 : -1}
              className={`${s.tab} ${s[o.key]}`}
              onClick={() => setSel(o.key)}
              onKeyDown={e => onKey(e, i)}
            >
              <span className={s.dot} aria-hidden="true" />
              {o.label}
            </button>
          ))}
        </div>
      </div>

      <div
        id="pp-panel"
        role="tabpanel"
        aria-labelledby={`pp-tab-${sel}`}
        className={`${s.panel} ${s[sel]}`}
        onPointerEnter={arrive}
        onPointerLeave={e => { if (e.pointerType !== 'touch') away.current = performance.now(); }}
      >
        <div className={s.aside}>
          <h3 className={s.title}>{opt.title}</h3>
          <p className={s.text}>{opt.text}</p>
          <div className={s.controls}>
            {hasAnnual && (
              <div className={s.toggle} role="radiogroup" aria-label="Ciclo de pago">
                {(['monthly', 'annually'] as const).map(cy => (
                  <button key={cy} type="button" role="radio" aria-checked={cycle === cy} className={cycle === cy ? s.on : undefined} onClick={() => setCycle(cy)}>
                    {c.cycles[cy]}
                    {cy === 'annually' && saving >= 0.01 && <span className={s.save}>-{Math.round(saving * 100)} %</span>}
                  </button>
                ))}
              </div>
            )}
            {res && <p className={s.vat}>{c.vat}</p>}
          </div>
          <JellyCloud key={sel} image={JELLY[sel].image} alt={JELLY[sel].alt} className={`${s.jelly} ${s['j-' + sel] ?? ''}`} hop={hop} />
        </div>

        <div className={s.main}>
          <h4 className="sr-only">{opt.plansTitle}</h4>
          {sel === 'ia' ? (
            <IaPanel />
          ) : res?.ok && res.plans.length > 0 ? (
            <PlanSlider key={sel} plans={res.plans} cycle={cycle} />
          ) : (
            <p className={s.error}>
              {c.error} <a href={c.errorLink.href} target="_blank" rel="noopener">{c.errorLink.label}</a>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

// Hosting IA: sin planes en WHMCS todavía. Ventajas y contacto.
function IaPanel() {
  return (
    <div className={s.ia}>
      <ul className={s.iaGrid}>
        {hostingIA.features.map(f => (
          <li key={f.title} className={s.iaCard}>
            <span className={s.iaIcon}>
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[f.icon]}</svg>
            </span>
            <h5 className={s.iaTitle}>{f.title}</h5>
            <p className={s.iaText}>{f.text}</p>
          </li>
        ))}
      </ul>
      <div className={s.iaCta}>
        <Link className={s.order} href={hostingIA.cta.href}>{hostingIA.cta.label}</Link>
        <a className={s.more} href={c.ia.moreHref}>{c.ia.more}</a>
      </div>
    </div>
  );
}

// Planes: los 4 en fila en escritorio y 2 × 2 en tablet, sin desplazamiento. En móvil, carrusel con scroll-snap nativo
// (las flechas solo aparecen si de verdad se puede desplazar).
function PlanSlider({ plans, cycle }: { plans: Plan[]; cycle: Cycle }) {
  const track = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  const update = useCallback(() => {
    const t = track.current; if (!t) return;
    setEdge({ start: t.scrollLeft <= 2, end: t.scrollLeft + t.clientWidth >= t.scrollWidth - 2 });
  }, []);
  useEffect(() => {
    update();
    const ro = new ResizeObserver(update);
    if (track.current) ro.observe(track.current);
    return () => ro.disconnect();
  }, [update]);
  const go = (dir: 1 | -1) => {
    const t = track.current; if (!t) return;
    const item = t.querySelector('li');
    const step = item ? item.getBoundingClientRect().width + parseFloat(getComputedStyle(t).columnGap || '0') : t.clientWidth;
    t.scrollBy({ left: dir * step, behavior: 'smooth' });
  };
  const scrollable = !(edge.start && edge.end);
  return (
    <div className={s.slider}>
      <ul ref={track} className={s.track} onScroll={update}>
        {plans.map(p => <PlanCard key={p.pid} plan={p} cycle={cycle} />)}
      </ul>
      {scrollable && (
        <div className={s.nav}>
          <button type="button" className={s.arrow} aria-label={c.prev} disabled={edge.start} onClick={() => go(-1)}>←</button>
          <button type="button" className={s.arrow} aria-label={c.next} disabled={edge.end} onClick={() => go(1)}>→</button>
        </div>
      )}
    </div>
  );
}

function PlanCard({ plan: p, cycle }: { plan: Plan; cycle: Cycle }) {
  const fixed = yearly(p);
  const cy: Cycle = fixed ? 'annually' : cycle;
  const price = fixed ? annualMonthly(p) : cycle === 'monthly' ? p.monthly : p.annually;
  // Primeras líneas de la descripción de WHMCS («Etiqueta: valor» y resto, en su orden)
  const lines = [...p.specs.map(x => `${x.label}: ${x.value}`), ...p.features].slice(0, c.maxFeatures);
  return (
    <li className={s.plan}>
      <h5 className={s.planName}>{p.name}</h5>
      {price != null ? (
        <p className={`${s.price} ${fixed ? s.priceNoted : ''}`}>
          <span className={`${s.amount} ${price >= 1000 ? s.long : ''}`}>{p.currency.prefix}{fmt(price)}{p.currency.suffix.trim() ? ` ${p.currency.suffix.trim()}` : ''}</span>
          <span className={s.per}>{fixed || cycle === 'monthly' ? c.perMonth : c.perYear}</span>
          {fixed && <span className={s.note}>{c.annualOnly}</span>}
        </p>
      ) : (
        <p className={s.na}>{c.unavailable}</p>
      )}
      {lines.length > 0 && <ul className={s.features}>{lines.map(f => <li key={f}>{f}</li>)}</ul>}
      <a className={s.order} href={`${p.orderUrl}&billingcycle=${cy}`} rel="nofollow">{c.order}</a>
    </li>
  );
}
