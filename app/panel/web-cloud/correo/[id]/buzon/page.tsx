import type { Metadata } from 'next';
import Link from 'next/link';
import { uiStyles as s } from '@/components/panel/ui';
import { MailboxEditor } from '@/components/panel/webcloud/Mail';
import { orNotFound } from '@/server/guards/ownership';
import { requireHosting } from '@/server/webcloud/hosting';
import { mailboxFromParam } from '@/server/webcloud/policy';

export const metadata: Metadata = { title: 'Buzón' };

// /panel/web-cloud/correo/[id]/buzon/?direccion=… · ficha de un buzón de un plan de correo. Área webcloud.
export default async function MailPlanMailboxPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ direccion?: string }> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const page = await orNotFound(requireHosting(id, 'email'));
  const raw = typeof sp.direccion === 'string' ? sp.direccion : '';
  return (
    <div className={s.stack}>
      <p style={{ margin: 0 }}><Link href={page.base}>← Todos los buzones</Link></p>
      <h2 className={s.cardTitle} style={{ fontSize: 20, overflowWrap: 'anywhere' }}>{mailboxFromParam(raw) ?? 'Buzón'}</h2>
      <MailboxEditor page={page} rawAddress={raw} />
    </div>
  );
}
