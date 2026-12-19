'use client';
import { useActionState, useEffect, useState } from 'react';
import { Badge, buttonClass, Notice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { confirmTotpAction, disableTotpAction, regenerateRecoveryCodesAction, startTotpAction, type TotpSetup } from '@/server/cuenta/actions/security';
import { IDLE, type ActionState } from '@/server/cuenta/state';
import { ActionNotice } from './ActionNotice';
import { reloadWithFlash } from './flash';
import s from './cuenta.module.css';

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div className={s.section} data-testid="recovery-codes">
      <Notice tone="warning" title="Guarda estos códigos ahora">
        Cada uno sirve una sola vez y no volveremos a mostrarlos. Son la única forma de entrar si pierdes el móvil.
      </Notice>
      <ul className={s.codes}>{codes.map(c => <li key={c}>{c}</li>)}</ul>
      <div className={f.actions}>
        <button type="button" className={buttonClass('secondary', true)} onClick={() => void navigator.clipboard?.writeText(codes.join('\n'))}>Copiar</button>
        <button type="button" className={buttonClass('primary', true)} onClick={onDone}>Ya los he guardado</button>
      </div>
    </div>
  );
}

function CodeInput({ name = 'code', label, error }: { name?: string; label: string; error?: string }) {
  return (
    <label className={f.field} style={{ maxWidth: 280 }}>
      <span className={f.label}>{label}</span>
      <input className={f.input} name={name} autoComplete="one-time-code" inputMode="text" spellCheck={false} maxLength={20} required aria-invalid={error ? true : undefined} />
      {error && <span className={f.error}>{error}</span>}
    </label>
  );
}

/** Verificación en dos pasos (TOTP) del panel: activar con QR, códigos de recuperación, desactivar. */
export function TotpManager({ enabled, remainingCodes }: { enabled: boolean; remainingCodes: number }) {
  const [setup, start, starting] = useActionState<ActionState<TotpSetup>, FormData>(startTotpAction, IDLE);
  const [confirmed, confirm, confirming] = useActionState<ActionState<{ codes: string[] }>, FormData>(confirmTotpAction, IDLE);
  const [regen, regenerate, regenerating] = useActionState<ActionState<{ codes: string[] }>, FormData>(regenerateRecoveryCodesAction, IDLE);
  const [disabled, disable, disabling] = useActionState<ActionState, FormData>(disableTotpAction, IDLE);
  const [codes, setCodes] = useState<string[] | null>(null);
  // De dónde salen los códigos que se enseñan (el alta cambia una cookie y Next refresca la página: `enabled`
  // ya puede valer true aquí, así que no sirve para saberlo).
  const [codesFrom, setCodesFrom] = useState<'enable' | 'regenerate'>('enable');
  // La acción revalida la página (enabled cambia), pero los estados de useActionState siguen: la fase del
  // alta se lleva aparte para no volver a enseñar un QR antiguo tras desactivar.
  const [enrolling, setEnrolling] = useState(false);
  useEffect(() => {
    if (setup.status === 'ok') setEnrolling(true);
  }, [setup]);

  useEffect(() => {
    if (confirmed.status === 'ok' && confirmed.data) {
      setCodes(confirmed.data.codes);
      setCodesFrom('enable');
      setEnrolling(false);
    }
  }, [confirmed]);
  useEffect(() => {
    if (regen.status === 'ok' && regen.data) {
      setCodes(regen.data.codes);
      setCodesFrom('regenerate');
    }
  }, [regen]);

  const done = () => reloadWithFlash(codesFrom === 'regenerate' ? 'Códigos de recuperación nuevos generados.' : 'Verificación en dos pasos activada.');
  useEffect(() => {
    if (disabled.status === 'ok') reloadWithFlash(disabled.message);
  }, [disabled]);

  if (codes) return <RecoveryCodes codes={codes} onDone={done} />;

  if (!enabled) {
    const data = enrolling && setup.status === 'ok' ? setup.data : undefined;
    return (
      <div className={s.section}>
        <p style={{ margin: 0 }}>Estado: <Badge tone="neutral">Desactivada</Badge></p>
        <p className={f.help} style={{ margin: 0 }}>Al entrar te pediremos, además de la contraseña, un código de una aplicación como Google Authenticator, 1Password o Microsoft Authenticator.</p>
        {!data ? (
          <form action={start} className={s.section}>
            <ActionNotice state={setup.status === 'ok' ? IDLE : setup} />
            <div><button type="submit" className={buttonClass('primary')} disabled={starting}>{starting ? 'Preparando…' : 'Activar verificación en dos pasos'}</button></div>
          </form>
        ) : (
          <form action={confirm} className={s.section}>
            <div className={s.qr}>
              {/* SVG generado en el servidor por la librería qrcode a partir de la URL otpauth (sin datos del navegador). */}
              <span role="img" aria-label="Código QR para la aplicación de verificación" dangerouslySetInnerHTML={{ __html: data.qrSvg }} />
              <div>
                <p style={{ margin: '0 0 6px' }}>1. Escanea el código con la aplicación.</p>
                <p style={{ margin: '0 0 6px' }}>¿No puedes escanearlo? Escribe esta clave:</p>
                <p className={s.secret} data-testid="totp-secret">{data.formattedSecret}</p>
                <p style={{ margin: '6px 0 0' }}>2. Escribe el código de 6 cifras que te muestre.</p>
              </div>
            </div>
            <CodeInput label="Código de la aplicación" error={confirmed.status === 'error' ? confirmed.fieldErrors?.code : undefined} />
            <ActionNotice state={confirmed} />
            <div><button type="submit" className={buttonClass('primary')} disabled={confirming}>{confirming ? 'Comprobando…' : 'Confirmar y activar'}</button></div>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className={s.section}>
      <p style={{ margin: 0 }}>Estado: <Badge tone="success">Activada</Badge> · Códigos de recuperación sin usar: <strong>{remainingCodes}</strong></p>
      {remainingCodes <= 2 && <Notice tone="warning">Te quedan pocos códigos de recuperación. Genera unos nuevos.</Notice>}
      <form action={regenerate} className={s.section}>
        <p className={f.help} style={{ margin: 0 }}>Genera códigos de recuperación nuevos. Los anteriores dejarán de valer.</p>
        <CodeInput label="Código de la aplicación" error={regen.status === 'error' ? regen.fieldErrors?.code : undefined} />
        <ActionNotice state={regen} />
        <div><button type="submit" className={buttonClass('secondary')} disabled={regenerating}>{regenerating ? 'Generando…' : 'Generar códigos nuevos'}</button></div>
      </form>
      <hr className={s.divider} />
      <form action={disable} className={s.section}>
        <p className={f.help} style={{ margin: 0 }}>Para desactivarla, confirma con un código de la aplicación o con uno de recuperación.</p>
        <CodeInput label="Código de confirmación" error={disabled.status === 'error' ? disabled.fieldErrors?.code : undefined} />
        <ActionNotice state={disabled.status === 'ok' ? IDLE : disabled} />
        <div><button type="submit" className={buttonClass('danger')} disabled={disabling}>{disabling ? 'Desactivando…' : 'Desactivar'}</button></div>
      </form>
    </div>
  );
}
