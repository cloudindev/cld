import type { Metadata } from 'next';
import { Card, Notice, uiStyles as ui } from '@/components/panel/ui';
import { AuthCodeReveal } from '@/components/panel/dominios/AuthCodeReveal';
import { ToggleRow, Unavailable, UnknownRegistrarNotice } from '@/components/panel/dominios/parts';
import s from '@/components/panel/dominios/dominios.module.css';
import { loadDomainDetail, routeName } from '@/server/dominios/load';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: 'Seguridad del dominio' };

// /panel/dominios/<dominio>/seguridad/ · bloqueo de transferencia, código de transferencia y privacidad del whois.
export default async function SecurityPage({ params }: { params: Promise<{ dominio: string }> }) {
  const { dominio } = await params;
  const ctx = await requirePanelContext(`/panel/dominios/${encodeURIComponent(routeName(dominio))}/seguridad/`);
  const { domain, registrar, info } = await loadDomainDetail(ctx, routeName(dominio));
  const p = registrar.provider;
  if (!p) return <UnknownRegistrarNotice domainId={domain.domainId} domain={domain.domain} what="Seguridad del dominio (bloqueo, código de transferencia)" message={registrar.resolution.kind === 'unknown' ? registrar.resolution.message : undefined} />;
  const i = info?.ok ? info.data : null;
  const caps = p.capabilities;

  return (
    <div className={ui.stack}>
      {info && !info.ok && <Notice tone="warning" title="No hemos podido leer el estado actual">{info.message}</Notice>}
      <Card title="Protección del dominio">
        {caps.includes('lock') ? (
          <ToggleRow
            title={`Bloqueo de transferencia: ${i?.locked === true ? 'activado' : i?.locked === false ? 'desactivado' : 'sin dato'}`}
            text="Con el bloqueo activado nadie puede llevarse el dominio a otro proveedor. Desactívalo solo para transferirlo."
            domain={domain.domain}
            op="lock"
            field="locked"
            current={i?.locked ?? null}
            onLabel="Bloquear"
            offLabel="Desbloquear"
            confirmOff="Sin bloqueo, el dominio se puede transferir a otro proveedor con su código. ¿Desbloquear?"
            testId="lock"
          />
        ) : (
          <div className={s.switchRow}><Unavailable title="Bloqueo de transferencia" domainId={domain.domainId} subject={`Bloqueo · ${domain.domain}`}>Este registrador no permite cambiarlo por API.</Unavailable></div>
        )}
        {caps.includes('privacy') ? (
          <ToggleRow
            title={`Privacidad del whois: ${i?.privacy === true ? 'activada' : i?.privacy === false ? 'desactivada' : 'sin dato'}`}
            text="Oculta tu nombre, email y teléfono en el whois público. Algunas extensiones (.es) no la admiten."
            domain={domain.domain}
            op="privacy"
            field="enabled"
            current={i?.privacy ?? null}
            onLabel="Activar privacidad"
            offLabel="Desactivar privacidad"
            confirmOff="Tus datos se verán en el whois público. ¿Desactivar la privacidad?"
            testId="privacy"
          />
        ) : null}
      </Card>

      <Card title="Código de transferencia (authcode)">
        {caps.includes('authcode') ? (
          <div className={ui.stack} style={{ gap: 12 }}>
            <p className={ui.muted}>Lo necesitas para llevar el dominio a otro proveedor. Por seguridad te pediremos la contraseña y el código solo se enseña una vez; queda registrado que lo has consultado.</p>
            <AuthCodeReveal domain={domain.domain} />
          </div>
        ) : (
          <Unavailable title="No se puede consultar desde el panel" domainId={domain.domainId} subject={`Código de transferencia · ${domain.domain}`}>Te lo enviamos nosotros al email del titular.</Unavailable>
        )}
      </Card>
    </div>
  );
}
