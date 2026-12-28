import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CartSummary } from '@/components/compra/CartSummary';
import { CheckoutEvent } from '@/components/compra/CheckoutEvent';
import { CheckoutFrame } from '@/components/compra/CheckoutFrame';
import { CheckoutUnavailable } from '@/components/compra/CheckoutUnavailable';
import { SubmitButton } from '@/components/compra/SubmitButton';
import s from '@/components/compra/Checkout.module.css';
import { formatMoney } from '@/lib/panel/format';
import { MAIL_PIDS, PLAN_IDS, isAnnualOnly } from '@/lib/whmcs';
import { CHECKOUT_DOMAIN_SEARCH, whmcsDomainCart, whmcsProductCart } from '@/lib/orderLinks';
import { availableCycles, CYCLE_LABEL, descriptionLines, monthlyEquivalentCents, pickCycle, productKind } from '@/server/compra/catalog';
import { checkoutBrowseEnabled } from '@/server/compra/data';
import { loadCartView } from '@/server/compra/view';
import type { CatalogProduct } from '@/server/providers/billing/types';
import { addProductAction } from './actions';
import { CheckoutForm } from '@/components/compra/hard-redirect';

export const metadata: Metadata = { title: { absolute: 'Contratar | Cloudin' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// /comprar/ · paso 1 de la compra: el producto. Llega desde «Contratar» (?pid=&billingcycle=) o sin nada
// (catálogo de la web: hosting, servidores y dominios). Área «compra», NOTAS.md, punto «Compra en la web».
export default async function Page({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  // Desde el panel (Dominios › Registrar / Transferir): /comprar/?dominio=X&tipo=registro|transferencia.
  // Integración 2026-12-19: se entrega a la búsqueda de dominios con el nombre ya puesto.
  const handoff = (one(sp.dominio) ?? '').trim().toLowerCase().slice(0, 120);
  if (handoff) {
    const tipo = one(sp.tipo);
    const q = new URLSearchParams({ q: handoff });
    if (tipo === 'transferencia' || tipo === 'transferir') q.set('tipo', 'transferir');
    redirect(`/comprar/dominio/?${q.toString()}`);
  }
  const pid = Number(one(sp.pid));
  const wantedCycle = one(sp.billingcycle);
  if (!checkoutBrowseEnabled()) {
    const fallback = Number.isInteger(pid) && pid > 0 ? whmcsProductCart(pid, wantedCycle) : whmcsDomainCart();
    return <CheckoutFrame step={0}><CheckoutUnavailable fallbackHref={fallback} /></CheckoutFrame>;
  }
  let view;
  try {
    view = await loadCartView();
  } catch {
    return (
      <CheckoutFrame step={0}>
        <section className={s.card}>
          <h1 className={s.title}>No podemos mostrar los productos</h1>
          <p className={s.lead}>Ahora mismo no podemos leer el catálogo. Inténtalo de nuevo en unos minutos o <a href={whmcsDomainCart()}>contrata desde el panel de clientes</a>.</p>
        </section>
      </CheckoutFrame>
    );
  }
  const { catalog, quote } = view;
  const product = productKind(pid) ? catalog.find(p => p.pid === pid) : undefined;
  const aside = quote && quote.lines.length > 0 ? (
    <CartSummary quote={quote}>
      <Link className={`${s.btn} ${s.btnBlock}`} href="/comprar/configurar/">Seguir con el pedido</Link>
    </CartSummary>
  ) : undefined;

  if (product && productKind(product.pid) !== 'extra') return <CheckoutFrame step={0} aside={aside}><ProductChooser product={product} wantedCycle={wantedCycle} /></CheckoutFrame>;

  const web = PLAN_IDS.web.flatMap(id => catalog.filter(p => p.pid === id));
  const vps = PLAN_IDS.vps.flatMap(id => catalog.filter(p => p.pid === id));
  return (
    <CheckoutFrame step={0} aside={aside}>
      <header>
        <h1 className={s.title}>¿Qué quieres contratar?</h1>
        <p className={s.lead}>Elige un plan o busca tu dominio. Los precios son sin IVA.</p>
      </header>
      {Number.isInteger(pid) && pid > 0 && !product && <p className={s.warn} role="status">Ese producto no se puede contratar desde la web. Elige otro o <a href="/contacto/">escríbenos</a>.</p>}
      <section className={s.card} aria-labelledby="buscar-dominio">
        <h2 id="buscar-dominio" className={s.h2}>Dominios</h2>
        <form className={s.inline} action={CHECKOUT_DOMAIN_SEARCH} method="post">
          <label className={s.srOnly} htmlFor="q-dominio">Dominio</label>
          <input id="q-dominio" className={s.input} name="query" type="text" placeholder="Escribe el dominio que deseas" autoCapitalize="none" spellCheck={false} />
          <button className={s.btnSmall} type="submit">Buscar dominio</button>
        </form>
      </section>
      <PlanGroup title="Hosting" products={web} tone={s.planWeb} />
      <PlanGroup title="Servidores y cloud" products={vps} tone={s.planVps} />
      {web.length + vps.length === 0 && <p className={s.notice}>Ahora mismo no hay planes disponibles. <a href="/contacto/">Escríbenos</a> y te preparamos una propuesta.</p>}
    </CheckoutFrame>
  );
}

function fromPrice(p: CatalogProduct): { cents: number; per: string } | null {
  const cycles = availableCycles(p);
  const monthly = cycles.find(c => c.cycle === 'monthly');
  if (monthly) return { cents: monthly.priceCents, per: '/ mes' };
  // Sin mensual (el hosting web solo se contrata al año): lo que sale al mes del ciclo más barato
  const cheapest = [...cycles].sort((a, b) => monthlyEquivalentCents(a) - monthlyEquivalentCents(b))[0];
  return cheapest ? { cents: monthlyEquivalentCents(cheapest), per: '/ mes' } : null;
}

function PlanGroup({ title, products, tone }: { title: string; products: CatalogProduct[]; tone?: string }) {
  if (products.length === 0) return null;
  const id = `grupo-${title.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className={s.h2}>{title}</h2>
      <ul className={s.catalog} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {products.map(p => {
          const from = fromPrice(p);
          return (
            <li key={p.pid} className={`${s.plan} ${tone ?? ''}`}>
              <h3 className={s.planName}>{p.name}</h3>
              {from && <p className={s.planFrom}>desde <strong>{formatMoney(from.cents)} {from.per}</strong>{isAnnualOnly(p.pid) && <small>Contratación anual</small>}</p>}
              <Link className={s.btnSmall} href={`/comprar/?pid=${p.pid}`} aria-label={`Elegir ${p.name}`}>Elegir</Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ProductChooser({ product, wantedCycle }: { product: CatalogProduct; wantedCycle: string | undefined }) {
  const cycles = availableCycles(product);
  const selected = pickCycle(product, wantedCycle);
  const lines = descriptionLines(product.description);
  const monthly = cycles.find(c => c.cycle === 'monthly');
  const kind = productKind(product.pid);
  return (
    <>
      <CheckoutEvent name="view_item" value={(cycles.find(c => c.cycle === selected)?.priceCents ?? 0) / 100} items={[{ item_id: String(product.pid), item_name: product.name, item_category: kind ?? 'otro', price: (cycles.find(c => c.cycle === selected)?.priceCents ?? 0) / 100 }]} />
      <header>
        <h1 className={s.title}>{product.name}</h1>
        <p className={s.lead}>{MAIL_PIDS.includes(product.pid) ? 'Correo profesional con tu dominio.' : kind === 'hosting' ? 'Alojamiento web con Plesk, SSL y correo.' : 'Servidor en nuestro centro de datos en España.'}{isAnnualOnly(product.pid) ? ' Contratación anual.' : ' Elige cómo quieres pagarlo.'}</p>
      </header>
      <section className={s.card}>
        {lines.length > 0 && <ul className={s.features} style={{ marginBottom: 20 }}>{lines.map(l => <li key={l}>{l}</li>)}</ul>}
        {cycles.length === 0 || !selected ? (
          <p className={s.warn}>Este plan no tiene ningún periodo de pago disponible ahora mismo. <a href="/contacto/">Escríbenos</a>.</p>
        ) : (
          <CheckoutForm className={s.form} action={addProductAction}>
            <input type="hidden" name="pid" value={product.pid} />
            <fieldset className={s.fieldset}>
              <legend className={s.legend}>Periodo de pago</legend>
              <div className={s.options}>
                {cycles.map(c => {
                  const saving = monthly && c.cycle !== 'monthly' ? 1 - monthlyEquivalentCents(c) / monthly.priceCents : 0;
                  return (
                    <label key={c.cycle} className={s.option}>
                      <input type="radio" name="billingcycle" value={c.cycle} defaultChecked={c.cycle === selected} />
                      <span className={s.optionTitle}>{CYCLE_LABEL[c.cycle]}{saving >= 0.01 && <span className={s.save}>-{Math.round(saving * 100)} %</span>}</span>
                      <span className={s.optionPrice}>{formatMoney(c.priceCents)}</span>
                      <span className={s.optionHint}>
                        {c.cycle === 'monthly' ? 'al mes' : `${formatMoney(monthlyEquivalentCents(c))} / mes`}
                        {c.setupCents > 0 ? ` · alta ${formatMoney(c.setupCents)}` : ''}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <div className={s.actions}>
              <SubmitButton pendingText="Añadiendo…">Añadir y continuar</SubmitButton>
              <Link className={s.muted} href="/comprar/">Ver otros planes</Link>
            </div>
            <p className={s.muted}>Precios sin IVA.{kind === 'hosting' ? ' En el paso siguiente eliges el dominio.' : ''}</p>
          </CheckoutForm>
        )}
      </section>
    </>
  );
}
