import type { Metadata } from 'next';
import { ArrowRightLeft } from 'lucide-react';
import { buttonClass, Card, ErrorState, Notice, OpenTicketButton, PageHeader, uiStyles as ui } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import s from '@/components/panel/dominios/dominios.module.css';
import { formatMoney } from '@/lib/panel/format';
import { checkoutHref, checkTransfer } from '@/server/dominios/availability';
import { attempt } from '@/server/dominios/load';
import { requirePanelContext } from '@/server/panel/context';
import { enforceRateLimit } from '@/server/security/limits';
import { RateLimitedError } from '@/server/security/rate-limit';

export const metadata: Metadata = { title: 'Transferir un dominio' };

// /panel/dominios/transferir/?dominio=… · comprueba si un dominio de otro proveedor se puede traer a Cloudin
// (DonDominio) y lleva a la compra. El código de transferencia lo pide la compra, nunca va en la URL.
export default async function TransferPage({ searchParams }: { searchParams: Promise<{ dominio?: string | string[] }> }) {
  const ctx = await requirePanelContext('/panel/dominios/transferir/');
  const sp = await searchParams;
  const raw = (Array.isArray(sp.dominio) ? sp.dominio[0] : sp.dominio)?.trim().slice(0, 120) ?? '';

  let check: Awaited<ReturnType<typeof attempt<Awaited<ReturnType<typeof checkTransfer>>>>> | null = null;
  let limited: string | null = null;
  if (raw) {
    try {
      await enforceRateLimit('domainCheck', ctx.accountId);
      check = await attempt('transfer', () => checkTransfer(raw));
    } catch (error) {
      if (error instanceof RateLimitedError) limited = error.customerMessage;
      else throw error;
    }
  }
  const offer = check?.ok ? check.data : null;

  return (
    <div className={ui.stack}>
      <PageHeader title="Transferir un dominio" description="Trae a Cloudin el dominio que tienes en otro proveedor. La transferencia incluye un año de renovación." crumbs={[{ href: '/panel/dominios/', label: 'Dominios' }, { label: 'Transferir' }]} />
      <div className={`${ui.grid} ${ui.grid2}`}>
        <Card title="¿Qué dominio quieres traer?">
          <form method="get" className={s.searchForm}>
            <label className="sr-only" htmlFor="dominio">Dominio</label>
            <input className={f.input} id="dominio" name="dominio" defaultValue={raw} placeholder="midominio.com" autoComplete="off" spellCheck={false} required maxLength={120} />
            <button type="submit" className={buttonClass('primary')}><ArrowRightLeft size={16} aria-hidden="true" /> Comprobar</button>
          </form>
        </Card>
        <Card title="Antes de empezar">
          <ol className={s.steps}>
            <li>Quita el bloqueo de transferencia en tu proveedor actual.</li>
            <li>Pídele el código de transferencia (authcode o EPP). Te lo pediremos al contratar.</li>
            <li>Revisa que el email del titular funciona: algunos registros piden aprobarla por email.</li>
            <li>Tarda de unas horas a 5-7 días según la extensión. La web y el correo siguen funcionando.</li>
          </ol>
        </Card>
      </div>

      {limited && <Notice tone="warning">{limited}</Notice>}
      {raw && check && !check.ok && <Card><ErrorState message={check.message} /></Card>}
      {raw && check?.ok && !offer && <Notice tone="danger">«{raw}» no es un dominio válido. Escríbelo completo, por ejemplo midominio.com.</Notice>}
      {offer && (
        <Card title={offer.domain}>
          <div className={ui.stack} style={{ gap: 14 }} data-testid="transfer-result" data-status={offer.status}>
            {offer.status === 'ok' || offer.status === 'unknown' ? (
              <>
                <Notice tone={offer.status === 'ok' ? 'success' : 'info'} title={offer.status === 'ok' ? 'Se puede transferir' : 'No lo hemos podido comprobar'}>{offer.note ?? 'Puedes pedir la transferencia.'}</Notice>
                <div className={f.actions}>
                  <a className={buttonClass('primary')} href={checkoutHref({ domain: offer.domain, kind: 'transfer' })}>
                    Transferir{offer.transferCents !== null ? ` por ${formatMoney(offer.transferCents, offer.currency)}` : ''}
                  </a>
                </div>
              </>
            ) : offer.status === 'not-registered' ? (
              <>
                <Notice tone="info" title="Este dominio está libre">{offer.note}</Notice>
                <div className={f.actions}><a className={buttonClass('primary')} href={`/panel/dominios/registrar/?q=${encodeURIComponent(offer.domain)}`}>Registrarlo</a></div>
              </>
            ) : (
              <>
                <Notice tone="warning" title={offer.status === 'blocked' ? 'Ahora mismo no se puede transferir' : 'No disponible desde el panel'}>{offer.note}</Notice>
                <div className={f.actions}><OpenTicketButton subject={`Transferir ${offer.domain}`} department="comercial" /></div>
              </>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
