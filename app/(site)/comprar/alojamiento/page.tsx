import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CartSummary } from '@/components/compra/CartSummary';
import { CheckoutAviso, CheckoutFrame } from '@/components/compra/CheckoutFrame';
import { CheckoutUnavailable } from '@/components/compra/CheckoutUnavailable';
import { SubmitButton } from '@/components/compra/SubmitButton';
import s from '@/components/compra/Checkout.module.css';
import { formatMoney } from '@/lib/panel/format';
import { whmcsDomainCart } from '@/lib/orderLinks';
import { PLAN_IDS, isAnnualOnly } from '@/lib/whmcs';
import { domainsWithoutHosting } from '@/server/compra/cart-core';
import { availableCycles, CYCLE_LABEL, descriptionLines, monthlyEquivalentCents, pickCycle } from '@/server/compra/catalog';
import { checkoutBrowseEnabled } from '@/server/compra/data';
import { loadCartView } from '@/server/compra/view';
import type { CatalogProduct } from '@/server/providers/billing/types';
import { addHostingForDomainAction } from '../actions';
import { CheckoutForm } from '@/components/compra/hard-redirect';

export const metadata: Metadata = { title: { absolute: '¿Añades alojamiento? | Cloudin' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// /comprar/alojamiento/ · entre la búsqueda de dominios y la configuración: ofrece un plan de hosting para
// los dominios del carrito que no tienen. Se puede añadir uno (para el dominio elegido) o seguir sin él.
// Precios de WHMCS (GetProducts), sin IVA; el periodo de pago se cambia después en «Configuración».
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  if (!checkoutBrowseEnabled()) return <CheckoutFrame step={1}><CheckoutUnavailable fallbackHref={whmcsDomainCart()} what="tu dominio" /></CheckoutFrame>;
  const { cart, quote, catalog } = await loadCartView();
  if (!cart || cart.items.length === 0) redirect('/comprar/dominio/');
  const pending = domainsWithoutHosting(cart.items);
  if (pending.length === 0) redirect('/comprar/configurar/');
  const wanted = one(sp.para);
  const domain = wanted && pending.includes(wanted) ? wanted : pending[0]!;
  const plans = PLAN_IDS.web.flatMap(id => catalog.filter(p => p.pid === id)).filter(p => availableCycles(p).length > 0);

  const aside = (
    <CartSummary quote={quote}>
      <Link className={`${s.btn} ${s.btnBlock}`} href="/comprar/configurar/">Continuar</Link>
    </CartSummary>
  );

  return (
    <CheckoutFrame step={1} aside={aside}>
      <header>
        <h1 className={s.title}>¿Quieres alojamiento para tu web?</h1>
        <p className={s.lead}>Con un hosting tu dominio tiene web y correo profesional desde el primer día. Puedes añadirlo ahora o seguir solo con el dominio.</p>
      </header>
      <CheckoutAviso aviso={sp.aviso} />

      {pending.length > 1 && (
        <nav className={s.tabs} aria-label="Dominio del alojamiento">
          {pending.map(d => (
            <Link key={d} href={`/comprar/alojamiento/?para=${encodeURIComponent(d)}`} aria-current={d === domain ? 'page' : undefined}>{d}</Link>
          ))}
        </nav>
      )}
      <p className={s.muted}>Alojamiento para <strong>{domain}</strong>.</p>

      {plans.length === 0 ? (
        <p className={s.notice}>Ahora mismo no podemos mostrar los planes. Puedes seguir solo con el dominio y añadir el hosting más tarde.</p>
      ) : (
        <ul className={s.catalog} style={{ listStyle: 'none', margin: 0, padding: 0 }} data-testid="hosting-offer">
          {plans.map(p => <PlanCard key={p.pid} product={p} domain={domain} />)}
        </ul>
      )}

      <div className={s.actions}>
        <Link className={s.btnGhost} href="/comprar/configurar/" data-testid="skip-hosting">No, solo {pending.length > 1 ? 'los dominios' : 'el dominio'}</Link>
        <Link className={s.muted} href="/comprar/dominio/">Buscar otro dominio</Link>
      </div>
    </CheckoutFrame>
  );
}

function PlanCard({ product, domain }: { product: CatalogProduct; domain: string }) {
  const cycle = pickCycle(product, 'annually');
  const price = availableCycles(product).find(c => c.cycle === cycle);
  const features = descriptionLines(product.description, 4);
  return (
    <li className={`${s.plan} ${s.planWeb}`}>
      <h2 className={s.planName}>{product.name}</h2>
      {price && (
        <p className={s.planFrom}>
          <strong>{formatMoney(monthlyEquivalentCents(price))} / mes</strong>
          {price.cycle === 'annually' && isAnnualOnly(product.pid)
            ? <small>Contratación anual · {formatMoney(price.priceCents)} al año</small>
            : price.cycle !== 'monthly' && <>Pago {CYCLE_LABEL[price.cycle].toLowerCase()}: {formatMoney(price.priceCents)}</>}
        </p>
      )}
      {features.length > 0 && <ul className={s.features}>{features.map(f => <li key={f}>{f}</li>)}</ul>}
      {cycle && (
        <CheckoutForm action={addHostingForDomainAction}>
          <input type="hidden" name="pid" value={product.pid} />
          <input type="hidden" name="billingcycle" value={cycle} />
          <input type="hidden" name="domain" value={domain} />
          <SubmitButton variant="small" pendingText="Añadiendo…" ariaLabel={`Añadir ${product.name} para ${domain}`}>Añadir</SubmitButton>
        </CheckoutForm>
      )}
    </li>
  );
}
