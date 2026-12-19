import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PanelShell } from '@/components/panel/shell/PanelShell';
import { SupportNavBadge } from '@/components/panel/soporte/SupportNavBadge';
import { requirePanelContext } from '@/server/panel/context';
import { billing } from '@/server/providers';
import '@/styles/panel.css';

// Panel de cliente (/panel/). Dinámico: cada petición resuelve sesión → cliente de WHMCS. No usa la
// cabecera ni el pie de la web, ni Google Analytics. Ver docs/panel/architecture.md.

export const metadata: Metadata = {
  title: { default: 'Panel de cliente | Cloudin', template: '%s | Panel de Cloudin' },
  robots: { index: false, follow: false },
};

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requirePanelContext();
  let name = ctx.displayName ?? ctx.email.split('@')[0] ?? 'Cliente';
  let company: string | null = null;
  try {
    const c = await billing().getClientDetails(ctx.clientId);
    name = `${c.firstName} ${c.lastName}`.trim() || name;
    company = c.companyName;
  } catch {
    // Sin datos de WHMCS el panel se muestra igual; cada página enseña su propio error.
  }
  return (
    <div data-panel="">
      <PanelShell
        user={{ name, company, clientId: ctx.clientId, demo: ctx.source === 'mock' }}
        itemBadges={{ '/panel/soporte/': <Suspense fallback={null}><SupportNavBadge ctx={ctx} /></Suspense> }}
      >
        {children}
      </PanelShell>
    </div>
  );
}
