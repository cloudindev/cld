'use client';
// Eventos de comercio electrónico de GA4 (view_item, begin_checkout, add_payment_info, purchase). Solo ids,
// nombres de producto e importes: nunca dominios, emails ni datos de la persona. Si GA no ha cargado se dejan
// en `dataLayer` y se envían cuando cargue. `once` evita repetir el evento al recargar (p. ej. la compra).
import { useEffect } from 'react';

export interface AnalyticsItem {
  item_id: string;
  item_name: string;
  price: number;
  item_category?: string;
}

type Gtag = (command: 'event', name: string, params: Record<string, unknown>) => void;

export function CheckoutEvent({ name, value, currency = 'EUR', items, transactionId, once }: { name: string; value?: number; currency?: string; items: AnalyticsItem[]; transactionId?: string; once?: string }) {
  // Una sola vez por contenido (los arrays cambian de identidad en cada render).
  const payload = JSON.stringify({ currency, items, value, transactionId });
  useEffect(() => {
    try {
      if (once) {
        const key = `cld_ev_${once}`;
        if (window.sessionStorage.getItem(key)) return;
        window.sessionStorage.setItem(key, '1');
      }
    } catch {
      // Sin sessionStorage (modo privado estricto): se envía igual.
    }
    const data = JSON.parse(payload) as { currency: string; items: AnalyticsItem[]; value?: number; transactionId?: string };
    const params: Record<string, unknown> = { currency: data.currency, items: data.items, ...(data.value !== undefined ? { value: data.value } : {}), ...(data.transactionId ? { transaction_id: data.transactionId } : {}) };
    const w = window as unknown as { gtag?: Gtag; dataLayer?: unknown[] };
    if (typeof w.gtag === 'function') w.gtag('event', name, params);
    else (w.dataLayer ??= []).push({ event: name, ecommerce: params });
  }, [name, payload, once]);
  return null;
}
