import type { Metadata } from 'next';
import { Card, DefinitionList, ErrorState, uiStyles as ui, WritesDisabledNotice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { ContactFields } from '@/components/panel/dominios/ContactFields';
import { DomainActionForm } from '@/components/panel/dominios/DomainActionForm';
import { Unavailable, UnknownRegistrarNotice } from '@/components/panel/dominios/parts';
import s from '@/components/panel/dominios/dominios.module.css';
import { attempt, loadDomainDetail, routeName } from '@/server/dominios/load';
import { CONTACT_ROLE_LABEL } from '@/server/dominios/view';
import { requirePanelContext } from '@/server/panel/context';
import type { ContactRole, RegistrarContact } from '@/server/providers/registrar/types';

export const metadata: Metadata = { title: 'Contactos del dominio' };

const ROLES: ContactRole[] = ['owner', 'admin', 'tech', 'billing'];

function summary(c: RegistrarContact) {
  return [
    { label: 'Nombre', value: `${c.firstName} ${c.lastName}`.trim() || '—' },
    ...(c.organization ? [{ label: 'Empresa', value: c.organization }] : []),
    { label: 'NIF', value: c.identNumber ?? '—' },
    { label: 'Correo', value: c.email || '—' },
    { label: 'Teléfono', value: c.phone || '—' },
    { label: 'Dirección', value: [c.address, c.postcode, c.city, c.state, c.country].filter(Boolean).join(', ') || '—' },
  ];
}

// /panel/dominios/<dominio>/contactos/ · titular y contactos del whois (cambiarlos es una acción sensible).
export default async function ContactsPage({ params }: { params: Promise<{ dominio: string }> }) {
  const { dominio } = await params;
  const ctx = await requirePanelContext(`/panel/dominios/${encodeURIComponent(routeName(dominio))}/contactos/`);
  const { domain, registrar } = await loadDomainDetail(ctx, routeName(dominio));
  const p = registrar.provider;
  if (!p) return <UnknownRegistrarNotice domainId={domain.domainId} domain={domain.domain} what="Contactos del dominio" message={registrar.resolution.kind === 'unknown' ? registrar.resolution.message : undefined} />;
  if (!p.capabilities.includes('contacts')) {
    return <Unavailable title="Los contactos no se pueden cambiar desde el panel" domainId={domain.domainId} subject={`Contactos · ${domain.domain}`}>Este registrador no lo permite por API.</Unavailable>;
  }
  const contacts = await attempt('contacts', () => p.getContacts(domain.domain));
  if (!contacts.ok) return <Card><ErrorState message={contacts.message} /></Card>;

  return (
    <div className={ui.stack}>
      <p className={ui.muted}>Son los datos del whois del dominio. El titular es quien tiene el dominio legalmente: cambiarlo puede requerir confirmar por email. Te pediremos la contraseña antes de guardar.</p>
      {!p.writeEnabled && <WritesDisabledNotice what="Cambiar los contactos del dominio" />}
      <div className={`${ui.grid} ${ui.grid2}`}>
        {ROLES.map(role => {
          const c = contacts.data[role] ?? null;
          return (
            <Card key={role} title={CONTACT_ROLE_LABEL[role]}>
              {c ? <DefinitionList items={summary(c)} /> : <p className={ui.muted}>Sin datos (se usan los del titular).</p>}
              {p.writeEnabled && role !== 'billing' && (
                <details className={s.editRow} style={{ marginTop: 14 }}>
                  <summary>Cambiar {CONTACT_ROLE_LABEL[role].toLowerCase()}</summary>
                  <div className={s.editPanel}>
                    <DomainActionForm op="contacts" domain={domain.domain} hidden={{ role }} submitLabel="Guardar contacto" testId={`contact-${role}`}>
                      <ContactFields contact={c} />
                      <p className={f.help}>Los datos se envían al registrador y aparecen en el whois si la privacidad está desactivada.</p>
                    </DomainActionForm>
                  </div>
                </details>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
