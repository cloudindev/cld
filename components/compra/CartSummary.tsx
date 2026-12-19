// Resumen del pedido (lateral de la compra): líneas con su precio de WHMCS, subtotal y, si se conoce el
// cliente, el IVA estimado y el total. Los importes los calcula el servidor (server/compra/cart-core.ts).
import { formatMoney } from '@/lib/panel/format';
import type { Quote, QuoteWithTax } from '@/server/compra/cart-core';
import s from './Checkout.module.css';

function hasTax(q: Quote | QuoteWithTax): q is QuoteWithTax {
  return 'tax' in q;
}

export function CartSummary({ quote, children, title = 'Tu pedido' }: { quote: Quote | QuoteWithTax | null; children?: React.ReactNode; title?: string }) {
  if (!quote || quote.lines.length === 0) {
    return (
      <section className={s.summary} aria-labelledby="cart-summary-title">
        <h2 id="cart-summary-title" className={s.summaryTitle}>{title}</h2>
        <p className={s.muted}>Todavía no has añadido nada.</p>
        {children}
      </section>
    );
  }
  return (
    <section className={s.summary} aria-labelledby="cart-summary-title" data-testid="cart-summary">
      <h2 id="cart-summary-title" className={s.summaryTitle}>{title}</h2>
      <ul className={s.summaryList}>
        {quote.lines.map(l => (
          <li key={`${l.index}-${l.key}`} className={s.summaryItem}>
            <span>
              {l.title}
              <small>{l.detail}</small>
            </span>
            <span className={s.summaryAmount}>{formatMoney(l.amountCents, quote.currency)}</span>
          </li>
        ))}
      </ul>
      <div className={s.totals}>
        <div className={s.totalRow}><span>Subtotal (sin IVA)</span><span>{formatMoney(quote.subtotalCents, quote.currency)}</span></div>
        {hasTax(quote) ? (
          <>
            <div className={s.totalRow}><span>IVA ({quote.tax.rate} %)</span><span>{formatMoney(quote.tax.taxCents, quote.currency)}</span></div>
            <div className={`${s.totalRow} ${s.grand}`}><span>Total</span><strong data-testid="cart-total">{formatMoney(quote.totalCents, quote.currency)}</strong></div>
          </>
        ) : null}
      </div>
      <p className={s.summaryNote}>
        {hasTax(quote) ? `${quote.tax.note} El importe exacto es el de la factura.` : 'Precios sin IVA. El IVA se calcula con tus datos de facturación.'}
      </p>
      {children}
    </section>
  );
}
