import type { Metadata } from 'next';
import { Badge, Card, ErrorState, uiStyles as s } from '@/components/panel/ui';
import { ConfirmActionForm } from '@/components/panel/cuenta/ConfirmActionForm';
import { TotpManager } from '@/components/panel/cuenta/TotpManager';
import c from '@/components/panel/cuenta/cuenta.module.css';
import { formatDateTime } from '@/lib/panel/format';
import { describeAgent, maskIp } from '@/server/cuenta/agent';
import { revokeOtherSessionsAction, revokeSessionAction, sendPasswordChangeEmailAction } from '@/server/cuenta/actions/security';
import { listLiveSessions, remainingRecoveryCodes, type SessionView } from '@/server/cuenta/sessions';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';

export const metadata: Metadata = { title: 'Seguridad' };

// /panel/cuenta/seguridad/ · contraseña (la de WHMCS: se cambia por su email), verificación en dos pasos
// (TOTP propio del panel) y sesiones abiertas. Área «cuenta».
export default async function SecurityPage() {
  const ctx = await requirePanelContext('/panel/cuenta/seguridad/');
  let sessions: SessionView[] | null = null;
  let codes = 0;
  try {
    [sessions, codes] = await Promise.all([listLiveSessions(ctx.accountId, ctx.sessionId), ctx.totpEnabled ? remainingRecoveryCodes(ctx.accountId) : Promise.resolve(0)]);
  } catch {
    sessions = null;
  }
  const others = (sessions ?? []).filter(x => !x.current).length;
  return (
    <div className={s.stack}>
      <Card title="Contraseña">
        <div className={c.section}>
          <p style={{ margin: 0 }}>Tu contraseña es la misma de siempre de tu cuenta de Cloudin. Para cambiarla te enviamos un enlace a <strong>{ctx.email}</strong>; al abrirlo eliges la nueva.</p>
          {!billing().writeEnabled && <p className={s.muted} style={{ margin: 0 }}>Este envío todavía no está activo desde el panel: si lo pulsas te diremos cómo hacerlo.</p>}
          <ConfirmActionForm action={sendPasswordChangeEmailAction} fields={{}} label="Enviarme el enlace para cambiarla" confirmText="" variant="secondary" small={false} needsConfirm={false} />
        </div>
      </Card>

      <Card title="Verificación en dos pasos">
        <TotpManager enabled={ctx.totpEnabled} remainingCodes={codes} />
      </Card>

      <Card title="Sesiones abiertas" flush actions={others > 0 ? <ConfirmActionForm action={revokeOtherSessionsAction} fields={{}} label="Cerrar las demás" confirmText={`¿Cerrar la sesión en ${others} ${others === 1 ? 'dispositivo' : 'dispositivos'}?`} confirmLabel="Sí, cerrarlas" variant="secondary" /> : undefined}>
        {sessions === null ? (
          <ErrorState message="No hemos podido leer tus sesiones. Inténtalo de nuevo en unos minutos." />
        ) : (
          <ul className={c.sessions} aria-label="Sesiones abiertas">
            {sessions.map(x => (
              <li key={x.id} className={c.session} data-testid="session-row">
                <div>
                  <p className={c.sessionName}>
                    {describeAgent(x.userAgent)} {x.current && <Badge tone="success">Esta sesión</Badge>} {x.mfaVerified && <Badge tone="info">Dos pasos</Badge>}
                  </p>
                  <p className={c.sessionMeta}>{maskIp(x.ip)} · desde {formatDateTime(x.createdAt)} · caduca {formatDateTime(x.expiresAt)}</p>
                </div>
                {!x.current && <ConfirmActionForm action={revokeSessionAction} fields={{ sessionId: x.id }} label="Cerrar" confirmText="" variant="ghost" needsConfirm={false} />}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
