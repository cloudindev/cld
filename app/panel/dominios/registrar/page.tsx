import type { Metadata } from 'next';
import { Search } from 'lucide-react';
import { buttonClass, Card, EmptyState, ErrorState, Notice, PageHeader, uiStyles as ui } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import s from '@/components/panel/dominios/dominios.module.css';
import { formatMoney } from '@/lib/panel/format';
import { checkoutHref, searchDomains, type DomainOffer } from '@/server/dominios/availability';
import { attempt } from '@/server/dominios/load';
import { requirePanelContext } from '@/server/panel/context';
import { enforceRateLimit } from '@/server/security/limits';
import { RateLimitedError } from '@/server/security/rate-limit';

export const metadata: Metadata = { title: 'Registrar un dominio' };

// /panel/dominios/registrar/?q=… · buscador de dominios libres con el precio de venta (WHMCS). El registro
// lo hace la compra (/comprar/): aquí solo se elige el dominio. Los dominios nuevos se registran con DonDominio.
export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ q?: string | string[]; dominio?: string | string[] }> }) {
  const ctx = await requirePanelContext('/panel/dominios/registrar/');
  const sp = await searchParams;
  const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 120) ?? '';
  const q = pick(sp.q) || pick(sp.dominio);

  let result: Awaited<ReturnType<typeof attempt<Awaited<ReturnType<typeof searchDomains>>>>> | null = null;
  let limited: string | null = null;
  if (q) {
    try {
      await enforceRateLimit('domainCheck', ctx.accountId);
      result = await attempt('search', () => searchDomains(q));
    } catch (error) {
      if (error instanceof RateLimitedError) limited = error.customerMessage;
      else throw error;
    }
  }

  return (
    <div className={ui.stack}>
      <PageHeader title="Registrar un dominio" description="Busca el nombre que quieres. Te enseñamos las extensiones libres y su precio; el pago se hace en la compra." crumbs={[{ href: '/panel/dominios/', label: 'Dominios' }, { label: 'Registrar' }]} />
      <Card>
        <form method="get" className={s.searchForm} role="search">
          <label className="sr-only" htmlFor="q">Dominio que buscas</label>
          <input className={f.input} id="q" name="q" defaultValue={q} placeholder="tunegocio.es" autoComplete="off" spellCheck={false} required maxLength={120} />
          <button type="submit" className={buttonClass('primary')}><Search size={16} aria-hidden="true" /> Buscar</button>
        </form>
      </Card>

      {limited && <Notice tone="warning">{limited}</Notice>}
      {result && !result.ok && <Card><ErrorState message={result.message} /></Card>}
      {result?.ok && (
        <Card title={`Resultados para «${q}»`} flush>
          {result.data.offers.length === 0 ? (
            <EmptyState title="Ese nombre no es válido" text="Usa letras, números y guiones (sin espacios), por ejemplo panaderia-la-espiga." />
          ) : (
            <div className={s.offers} data-testid="offers">
              {result.data.offers.map(o => <OfferRow key={o.domain} offer={o} />)}
            </div>
          )}
        </Card>
      )}
      {result?.ok && result.data.source === 'whmcs' && <p className={ui.muted}>Disponibilidad consultada en el whois. Lo confirmamos al registrarlo.</p>}
    </div>
  );
}

function OfferRow({ offer: o }: { offer: DomainOffer }) {
  return (
    <div className={s.offer} data-testid={`offer-${o.domain}`}>
      <div>
        <span className={s.offerName}>{o.domain}</span>
        <span className={s.sub}>{o.available ? 'Disponible' : (o.note ?? 'No disponible')}</span>
      </div>
      <div>
        {o.available && o.registerCents !== null && (
          <span className={s.price}>
            {formatMoney(o.registerCents, o.currency)}
            <span className={s.priceHint}>el primer año{o.renewCents !== null && o.renewCents !== o.registerCents ? ` · renovación ${formatMoney(o.renewCents, o.currency)}` : ''}</span>
          </span>
        )}
      </div>
      <div>
        {o.available ? (
          // La compra es de la web: enlace completo (<a>), no navegación del panel.
          <a className={buttonClass('primary', true)} href={checkoutHref({ domain: o.domain, kind: 'register' })}>Registrar</a>
        ) : o.registerCents !== null && !o.premium ? (
          <a className={buttonClass('ghost', true)} href={`/panel/dominios/transferir/?dominio=${encodeURIComponent(o.domain)}`}>¿Es tuyo? Transferir</a>
        ) : null}
      </div>
    </div>
  );
}
