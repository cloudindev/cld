import type { Metadata } from 'next';
import Link from 'next/link';
import { AddDomainForm } from '@/components/compra/AddDomainForm';
import { CartSummary } from '@/components/compra/CartSummary';
import { CheckoutAviso, CheckoutFrame } from '@/components/compra/CheckoutFrame';
import { CheckoutUnavailable } from '@/components/compra/CheckoutUnavailable';
import { SubmitButton } from '@/components/compra/SubmitButton';
import s from '@/components/compra/Checkout.module.css';
import { formatMoney } from '@/lib/panel/format';
import { whmcsDomainCart } from '@/lib/orderLinks';
import { lineKey } from '@/server/compra/cart-core';
import { SUGGESTED_TLDS, tldOffer } from '@/server/compra/catalog';
import { checkDomains, checkoutBrowseEnabled, loadTldPricing, type DomainCheck } from '@/server/compra/data';
import { searchCandidates } from '@/server/compra/domain';
import { readDomainQuery } from '@/server/compra/search';
import { loadCartView } from '@/server/compra/view';
import { enforceRateLimit } from '@/server/security/limits';
import { RateLimitedError } from '@/server/security/rate-limit';
import { requestMeta } from '@/server/security/request';
import type { TldPrice } from '@/server/providers/billing/types';
import { removeLineAction, searchDomainAction } from '../actions';
import { CheckoutForm } from '@/components/compra/hard-redirect';

export const metadata: Metadata = { title: { absolute: 'Buscar dominio | Cloudin' }, robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

type Search = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// /comprar/dominio/ · búsqueda de dominios (paso 1 para dominios). La búsqueda llega por POST a
// /comprar/buscar/ (cookie corta) o, desde el panel, con ?q=. Disponibilidad: DonDominio (respaldo WHMCS).
export default async function Page({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const transfer = one(sp.tipo) === 'transferir' || one(sp.tipo) === 'transferencia';
  const query = (one(sp.q) ?? '').slice(0, 120) || (await readDomainQuery());
  if (!checkoutBrowseEnabled()) return <CheckoutFrame step={0}><CheckoutUnavailable fallbackHref={whmcsDomainCart(query || undefined)} what="tu dominio" /></CheckoutFrame>;

  const [view, tlds] = await Promise.all([loadCartView(), loadTldPricing().catch(() => [] as TldPrice[])]);
  const sold = tlds.filter(t => (transfer ? t.transferCents : t.registerCents) !== null).map(t => t.tld);
  const { primary, candidates } = query ? searchCandidates(query, sold, SUGGESTED_TLDS) : { primary: null, candidates: [] };

  let results: DomainCheck[] = [];
  let limited: string | null = null;
  if (candidates.length > 0) {
    try {
      await enforceRateLimit('domainCheck', (await requestMeta()).ip ?? 'sin-ip');
      results = (await checkDomains(candidates)).results;
    } catch (error) {
      if (error instanceof RateLimitedError) limited = error.customerMessage;
      else throw error;
    }
  }
  const inCart = new Map((view.cart?.items ?? []).flatMap((it, index) => (it.kind === 'domain' ? [[it.domain, { index, key: lineKey(it) }] as const] : [])));
  const aside = (
    <CartSummary quote={view.quote}>
      {view.quote && view.quote.lines.length > 0 && <Link className={`${s.btn} ${s.btnBlock}`} href="/comprar/alojamiento/">Continuar</Link>}
    </CartSummary>
  );

  return (
    <CheckoutFrame step={0} aside={aside}>
      <header>
        <h1 className={s.title}>{transfer ? 'Transfiere tu dominio' : 'Busca tu dominio'}</h1>
        <p className={s.lead}>{transfer ? 'Trae tu dominio a Cloudin. Necesitarás el código de transferencia de tu registrador actual.' : 'Escribe el nombre que quieres y te decimos si está libre.'} Precios sin IVA, por un año.</p>
      </header>
      <CheckoutAviso aviso={sp.aviso} />
      <nav className={s.tabs} aria-label="Tipo de búsqueda">
        <Link href="/comprar/dominio/" aria-current={!transfer ? 'page' : undefined}>Registrar</Link>
        <Link href="/comprar/dominio/?tipo=transferir" aria-current={transfer ? 'page' : undefined}>Transferir</Link>
      </nav>
      <section className={s.card}>
        <CheckoutForm className={s.inline} action={searchDomainAction} role="search">
          {transfer && <input type="hidden" name="tipo" value="transferir" />}
          <label className={s.srOnly} htmlFor="q">Dominio</label>
          <input id="q" className={s.input} name="query" type="text" defaultValue={query} placeholder={transfer ? 'mi-dominio.es' : 'mi-empresa.es'} autoCapitalize="none" spellCheck={false} required />
          <SubmitButton variant="small" pendingText="Buscando…">{transfer ? 'Comprobar' : 'Buscar dominio'}</SubmitButton>
        </CheckoutForm>
      </section>

      {query && candidates.length === 0 && <p className={s.warn} role="status">Escribe un nombre válido, sin espacios ni símbolos (por ejemplo, mi-empresa o mi-empresa.es).</p>}
      {query && !primary && candidates.length > 0 && /\./.test(query) && <p className={s.notice} role="status">Esa extensión no la vendemos desde la web. Te sugerimos otras.</p>}
      {limited && <p className={s.warn} role="status">{limited}</p>}

      {results.length > 0 && (
        <section aria-labelledby="resultados" data-testid="domain-results">
          <h2 id="resultados" className={s.h2}>Resultados</h2>
          <ul className={s.results}>
            {results.map(r => {
              const offer = tldOffer(tlds, r.tld);
              const price = transfer ? offer?.transferCents : offer?.registerCents;
              const cartLine = inCart.get(r.domain);
              const canAdd = transfer ? r.availability === 'unavailable' : r.availability === 'available';
              return (
                <li key={r.domain} className={`${s.result} ${primary?.domain === r.domain ? s.resultPrimary : ''}`}>
                  <span className={s.resultName}>
                    {r.domain}{' '}
                    <Availability check={r} transfer={transfer} />
                  </span>
                  <span className={s.resultPrice}>{price !== null && price !== undefined && canAdd ? formatMoney(price) : ''}</span>
                  <span>
                    {cartLine ? (
                      <CheckoutForm action={removeLineAction}>
                        <input type="hidden" name="index" value={cartLine.index} />
                        <input type="hidden" name="key" value={cartLine.key} />
                        <input type="hidden" name="back" value="/comprar/dominio/" />
                        <SubmitButton variant="ghost" ariaLabel={`Quitar ${r.domain} del carrito`}>En el carrito · Quitar</SubmitButton>
                      </CheckoutForm>
                    ) : canAdd ? (
                      <AddDomainForm domain={r.domain} action={transfer ? 'transfer' : 'register'} label={transfer ? 'Transferir' : 'Añadir'} />
                    ) : !transfer && r.availability === 'unavailable' ? (
                      <Link className={s.muted} href="/comprar/dominio/?tipo=transferir">¿Es tuyo? Transfiérelo</Link>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </CheckoutFrame>
  );
}

function Availability({ check, transfer }: { check: DomainCheck; transfer: boolean }) {
  if (check.availability === 'available') return <span className={`${s.tag} ${transfer ? s.tagNo : s.tagOk}`}>{transfer ? 'Sin registrar' : 'Libre'}</span>;
  if (check.availability === 'unavailable') return <span className={`${s.tag} ${transfer ? s.tagOk : s.tagNo}`}>{transfer ? 'Se puede transferir' : 'Ocupado'}</span>;
  if (check.availability === 'premium') return <span className={`${s.tag} ${s.tagWarn}`}>Premium: consúltanos</span>;
  return <span className={`${s.tag} ${s.tagWarn}`}>No se ha podido comprobar</span>;
}
