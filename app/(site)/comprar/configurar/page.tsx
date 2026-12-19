import type { Metadata } from 'next';
import Link from 'next/link';
import { AutoSubmitSelect } from '@/components/compra/AutoSubmitSelect';
import { CartSummary } from '@/components/compra/CartSummary';
import { CheckoutEvent } from '@/components/compra/CheckoutEvent';
import { CheckoutAviso, CheckoutFrame } from '@/components/compra/CheckoutFrame';
import { CheckoutUnavailable } from '@/components/compra/CheckoutUnavailable';
import { DomainChoiceForm } from '@/components/compra/DomainChoiceForm';
import { SubmitButton } from '@/components/compra/SubmitButton';
import s from '@/components/compra/Checkout.module.css';
import { formatMoney } from '@/lib/panel/format';
import { whmcsDomainCart } from '@/lib/orderLinks';
import { domainModeOf, type QuoteLine } from '@/server/compra/cart-core';
import { availableCycles, CYCLE_LABEL, EXTRA_PIDS, productKind } from '@/server/compra/catalog';
import { checkoutBrowseEnabled } from '@/server/compra/data';
import { loadCartView } from '@/server/compra/view';
import type { CartItem } from '@/server/db/schema';
import type { CatalogProduct } from '@/server/providers/billing/types';
import { changeCycleAction, continueAction, removeLineAction, setExtraAction } from '../actions';
import { CheckoutForm } from '@/components/compra/hard-redirect';

export const metadata: Metadata = { title: { absolute: 'Configura tu pedido | Cloudin' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

// /comprar/configurar/ · paso 2: ciclo de pago, dominio de cada alojamiento y complementos.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { aviso } = await searchParams;
  if (!checkoutBrowseEnabled()) return <CheckoutFrame step={1}><CheckoutUnavailable fallbackHref={whmcsDomainCart()} what="tus servicios" /></CheckoutFrame>;
  const { cart, quote, catalog } = await loadCartView();
  if (!cart || !quote || cart.items.length === 0) {
    return (
      <CheckoutFrame step={1}>
        <section className={s.card} data-testid="empty-cart">
          <h1 className={s.title}>Tu carrito está vacío</h1>
          <p className={s.lead}>Elige un plan de hosting, un servidor o busca un dominio para empezar.</p>
          <div className={s.actions} style={{ marginTop: 18 }}>
            <Link className={s.btn} href="/comprar/">Ver productos</Link>
            <Link className={s.btnGhost} href="/comprar/dominio/">Buscar dominio</Link>
          </div>
        </section>
      </CheckoutFrame>
    );
  }
  const issuesByIndex = new Map<number, string[]>();
  for (const issue of quote.issues) if (issue.index !== null) issuesByIndex.set(issue.index, [...(issuesByIndex.get(issue.index) ?? []), issue.message]);
  const ready = quote.issues.length === 0;
  return (
    <CheckoutFrame
      step={1}
      aside={
        <CartSummary quote={quote}>
          <CheckoutForm action={continueAction}>
            <SubmitButton block disabled={!ready} pendingText="Un momento…">Continuar</SubmitButton>
          </CheckoutForm>
          {!ready && <p className={s.summaryNote}>Completa lo que falta para seguir.</p>}
        </CartSummary>
      }
    >
      <CheckoutEvent name="begin_checkout" value={quote.subtotalCents / 100} items={quote.lines.map(l => ({ item_id: l.pid ? String(l.pid) : `dominio-${l.kind}`, item_name: l.pid ? l.title : 'Dominio', price: l.amountCents / 100 }))} once={`begin-${cart.id}`} />
      <header>
        <h1 className={s.title}>Configura tu pedido</h1>
        <p className={s.lead}>Elige el periodo de pago, el dominio de tu alojamiento y los extras.</p>
      </header>
      <CheckoutAviso aviso={aviso} />
      {quote.lines.map(line => {
        const item = cart.items[line.index]!;
        return <LineCard key={`${line.index}-${line.key}`} line={line} item={item} items={cart.items} catalog={catalog} issues={issuesByIndex.get(line.index) ?? []} />;
      })}
      <div className={s.actions}>
        <Link className={s.btnGhost} href="/comprar/">Añadir otro producto</Link>
        <Link className={s.btnGhost} href="/comprar/dominio/">Añadir un dominio</Link>
      </div>
    </CheckoutFrame>
  );
}

function RemoveButton({ line, label }: { line: QuoteLine; label: string }) {
  return (
    <CheckoutForm action={removeLineAction}>
      <input type="hidden" name="index" value={line.index} />
      <input type="hidden" name="key" value={line.key} />
      <SubmitButton variant="link" ariaLabel={`Quitar ${label}`}>Quitar</SubmitButton>
    </CheckoutForm>
  );
}

function LineCard({ line, item, items, catalog, issues }: { line: QuoteLine; item: CartItem; items: CartItem[]; catalog: CatalogProduct[]; issues: string[] }) {
  const titleId = `linea-${line.index}`;
  const product = item.kind === 'product' ? catalog.find(p => p.pid === item.pid) : undefined;
  const kind = item.kind === 'product' ? productKind(item.pid) : null;
  return (
    <section className={`${s.card} ${s.line}`} aria-labelledby={titleId} data-testid="cart-line">
      <div className={s.lineHead}>
        <div>
          <h2 id={titleId} className={s.lineTitle}>{line.title}</h2>
          <span className={s.lineMeta}>{line.detail}</span>
        </div>
        <div className={s.actions}>
          <span className={s.price}>{formatMoney(line.amountCents)}</span>
          <RemoveButton line={line} label={line.title} />
        </div>
      </div>
      {issues.map(m => <p key={m} className={s.warn} role="status">{m}</p>)}
      {item.kind === 'product' && product && kind !== 'extra' && (
        <CheckoutForm action={changeCycleAction}>
          <input type="hidden" name="index" value={line.index} />
          <input type="hidden" name="key" value={line.key} />
          <AutoSubmitSelect
            name="billingcycle"
            label="Periodo de pago"
            defaultValue={item.billingCycle}
            options={availableCycles(product).map(c => ({ value: c.cycle, label: `${CYCLE_LABEL[c.cycle]} · ${formatMoney(c.priceCents + c.setupCents)}` }))}
          />
        </CheckoutForm>
      )}
      {item.kind === 'product' && kind === 'hosting' && (
        <>
          <hr className={s.divider} />
          <DomainChoiceForm index={line.index} lineKey={line.key} mode={domainModeOf(items, item)} domain={item.domain ?? null} idPrefix={`l${line.index}`} />
          {item.domain && <Extras hostingIndex={line.index} lineKey={line.key} domain={item.domain} items={items} catalog={catalog} />}
        </>
      )}
      {item.kind === 'domain' && item.action === 'transfer' && <p className={s.muted}>Te pediremos el código de transferencia (EPP) al confirmar el pedido.</p>}
    </section>
  );
}

function Extras({ hostingIndex, lineKey, domain, items, catalog }: { hostingIndex: number; lineKey: string; domain: string; items: CartItem[]; catalog: CatalogProduct[] }) {
  const extras = EXTRA_PIDS.flatMap(pid => catalog.filter(p => p.pid === pid));
  if (extras.length === 0) return null;
  return (
    <div className={s.form}>
      <hr className={s.divider} />
      <h3 className={s.h3}>Extras</h3>
      {extras.map(extra => {
        const on = items.some(it => it.kind === 'product' && it.pid === extra.pid && it.domain === domain);
        const monthly = availableCycles(extra).find(c => c.cycle === 'monthly');
        return (
          <CheckoutForm key={extra.pid} action={setExtraAction} className={s.lineHead}>
            <input type="hidden" name="index" value={hostingIndex} />
            <input type="hidden" name="key" value={lineKey} />
            <input type="hidden" name="pid" value={extra.pid} />
            <input type="hidden" name="on" value={on ? '0' : '1'} />
            <span>
              <span className={s.optionTitle}>{extra.name}</span>
              {monthly && <span className={s.optionHint}> · desde {formatMoney(monthly.priceCents)} / mes</span>}
            </span>
            <SubmitButton variant={on ? 'ghost' : 'small'} ariaLabel={`${on ? 'Quitar' : 'Añadir'} ${extra.name}`}>{on ? 'Quitar' : 'Añadir'}</SubmitButton>
          </CheckoutForm>
        );
      })}
    </div>
  );
}
