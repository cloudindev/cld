'use client';
// Planes de una página de hosting: fila de cabecera (titular + ciclo de pago, mensual por defecto) y fila con los
// planes de WHMCS en celdas (4, o 3 sin el de correo). Los textos comunes (ciclos, IVA, «Contratar», error) son los del selector de la home.
// El hosting web solo se contrata al año (lib/whmcs.ts, ANNUAL_ONLY_PIDS): sin selector, precio al mes y
// «contratación anual» debajo; «Contratar» pide el ciclo anual.
import { useState } from 'react';
import { planPicker as c } from '@/content/home';
import { annualMonthly, isAnnualOnly, type PlansResult } from '@/lib/whmcs';
import { Heading, Row } from './Frame';
import { Arrow } from './Icons';
import { fmt, priceLabel } from './price';
import s from './Hosting.module.css';

type Cycle = 'monthly' | 'annually';

export function PlanRows({ plans: res, cols = 4, title, subtitle, marks }: { plans: PlansResult; cols?: 3 | 4; title: string; subtitle: string; marks: [number[], number[]] }) {
  const [cycle, setCycle] = useState<Cycle>('monthly');
  const ok = res.ok && res.plans.length > 0 ? res.plans : null;
  const yearly = (p: { pid: number; annually: number | null }) => isAnnualOnly(p.pid) && p.annually != null;
  const hasAnnual = !!ok?.some(p => p.annually != null) && !ok?.every(yearly);
  const saving = ok ? Math.max(0, ...ok.map(p => (p.monthly && p.annually ? 1 - p.annually / (p.monthly * 12) : 0))) : 0;

  return (
    <>
      <Row marks={marks[0]} className={s.head}>
        <Heading title={title} subtitle={subtitle} />
        <div className={s.headSide}>
          {hasAnnual && (
            <div className={s.toggle} role="radiogroup" aria-label="Ciclo de pago">
              {(['monthly', 'annually'] as const).map(cy => (
                <button key={cy} type="button" role="radio" aria-checked={cycle === cy} onClick={() => setCycle(cy)}>
                  {c.cycles[cy]}
                  {cy === 'annually' && saving >= 0.01 && <span className={s.save}>-{Math.round(saving * 100)} %</span>}
                </button>
              ))}
            </div>
          )}
          {ok && <span className={s.vat}>{c.vat}</span>}
        </div>
      </Row>
      <Row marks={marks[1]} id="planes" className={`${s.grid} ${cols === 3 ? s.g3 : s.g4} ${s.section}`} as="section" label={title.replace(/,$/, '')}>
        {ok ? ok.map((p, i) => {
          const fixed = yearly(p);
          const cy: Cycle = fixed ? 'annually' : cycle;
          const price = fixed ? annualMonthly(p) : cycle === 'monthly' ? p.monthly : p.annually;
          const lines = [...p.specs.map(x => `${x.label}: ${x.value}`), ...p.features].slice(0, c.maxFeatures);
          // Línea de apoyo: en mensual, lo que cuesta al año; en anual, lo que sale al mes
          const alt = fixed ? c.annualOnly : cycle === 'monthly'
            ? p.annually != null ? `o ${priceLabel(p, p.annually)} al año` : ''
            : p.annually != null ? `equivale a ${priceLabel(p, p.annually / 12)} / mes` : '';
          return (
            <article key={p.pid} className={s.plan}>
              <div className={s.planTop}><h3 className={s.planName}>{p.name}</h3><span className={s.planIdx}>{String(i + 1).padStart(2, '0')}</span></div>
              {price != null ? (
                <>
                  <p className={s.price}>
                    <span className={s.amount}>{p.currency.prefix}{fmt(price)}{p.currency.suffix.trim() ? ` ${p.currency.suffix.trim()}` : ''}</span>
                    <span className={s.per}>{fixed || cycle === 'monthly' ? c.perMonth : c.perYear}</span>
                  </p>
                  <p className={s.alt}>{alt}</p>
                </>
              ) : (
                <p className={s.na}>{c.unavailable}</p>
              )}
              {lines.length > 0 ? <ul className={s.specs}>{lines.map(f => <li key={f}>{f}</li>)}</ul> : <div className={s.specs} />}
              <a className={s.order} href={`${p.orderUrl}&billingcycle=${cy}`} rel="nofollow">{c.order} <Arrow /></a>
            </article>
          );
        }) : (
          <p className={s.planError}>{c.error} <a href={c.errorLink.href} target="_blank" rel="noopener">{c.errorLink.label}</a></p>
        )}
      </Row>
    </>
  );
}
