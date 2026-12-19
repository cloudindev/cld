'use client';
// Código de transferencia: se pide al servidor (acción sensible, con re-autenticación) y se enseña una vez.
import { useState } from 'react';
import { buttonClass } from '@/components/panel/ui';
import { DomainActionForm } from './DomainActionForm';
import s from './dominios.module.css';

export function AuthCodeReveal({ domain }: { domain: string }) {
  return (
    <DomainActionForm op="authcode" domain={domain} submitLabel="Ver el código de transferencia" pendingLabel="Consultando…" variant="secondary" showSuccess={false} reloadOnSuccess={false} testId="authcode-form">
      {state => (state?.ok && state.authCode ? <CodeBox code={state.authCode} note={state.message ?? ''} /> : null)}
    </DomainActionForm>
  );
}

function CodeBox({ code, note }: { code: string; note: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className={s.code}>
        <code className={s.codeValue} data-testid="authcode-value">{code}</code>
        <button
          type="button"
          className={buttonClass('ghost', true)}
          onClick={() => navigator.clipboard?.writeText(code).then(() => setCopied(true)).catch(() => setCopied(false))}
        >
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <p className={s.sub} style={{ marginTop: 8 }}>{note}</p>
    </div>
  );
}
