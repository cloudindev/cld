import type { Metadata } from 'next';
import { Card, DataTable, EmptyState, ErrorState, uiStyles as ui, WritesDisabledNotice } from '@/components/panel/ui';
import f from '@/components/panel/forms.module.css';
import { DomainActionForm, FieldError } from '@/components/panel/dominios/DomainActionForm';
import { Unavailable, UnknownRegistrarNotice } from '@/components/panel/dominios/parts';
import s from '@/components/panel/dominios/dominios.module.css';
import { attempt, loadDomainDetail, routeName } from '@/server/dominios/load';
import { requirePanelContext } from '@/server/panel/context';

export const metadata: Metadata = { title: 'DNSSEC' };

const ALGORITHMS: [number, string][] = [[8, '8 · RSA/SHA-256'], [13, '13 · ECDSA P-256/SHA-256'], [14, '14 · ECDSA P-384/SHA-384'], [15, '15 · Ed25519'], [10, '10 · RSA/SHA-512'], [16, '16 · Ed448'], [7, '7 · RSASHA1-NSEC3'], [5, '5 · RSA/SHA-1']];

// /panel/dominios/<dominio>/dnssec/ · registros DS del dominio en su registrador.
export default async function DnssecPage({ params }: { params: Promise<{ dominio: string }> }) {
  const { dominio } = await params;
  const ctx = await requirePanelContext(`/panel/dominios/${encodeURIComponent(routeName(dominio))}/dnssec/`);
  const { domain, registrar } = await loadDomainDetail(ctx, routeName(dominio));
  const p = registrar.provider;
  if (!p) return <UnknownRegistrarNotice domainId={domain.domainId} domain={domain.domain} what="DNSSEC" message={registrar.resolution.kind === 'unknown' ? registrar.resolution.message : undefined} />;
  if (!p.capabilities.includes('dnssec')) {
    return (
      <Unavailable title="DNSSEC no está disponible para este dominio desde el panel" domainId={domain.domainId} subject={`DNSSEC · ${domain.domain}`}>
        El registrador de este dominio no permite gestionar DNSSEC por API. Si lo necesitas, lo activamos nosotros.
      </Unavailable>
    );
  }
  const ds = await attempt('ds', () => p.listDsRecords(domain.domain));

  return (
    <div className={ui.stack}>
      <p className={ui.muted}>DNSSEC firma la zona para que nadie pueda falsear sus respuestas. Solo actívalo si tu proveedor de DNS firma la zona: un DS que no coincide deja el dominio sin funcionar.</p>
      <Card title="Registros DS" flush>
        {!ds.ok ? (
          <ErrorState message={ds.message} />
        ) : ds.data.length === 0 ? (
          <EmptyState title="DNSSEC desactivado" text="No hay registros DS en el registrador." />
        ) : (
          <DataTable
            caption="Registros DS"
            rows={ds.data}
            rowKey={r => `${r.keyTag}-${r.digest}`}
            columns={[
              { key: 'k', label: 'Key tag', primary: true, render: r => r.keyTag },
              { key: 'a', label: 'Algoritmo', render: r => r.algorithm },
              { key: 'd', label: 'Digest', render: r => <span className={s.recordValue}>{r.digestType} · {r.digest}</span> },
              {
                key: 'x', label: 'Acciones', align: 'right',
                render: r => (p.writeEnabled ? <DomainActionForm op="ds.remove" domain={domain.domain} inline hidden={{ keyTag: String(r.keyTag), algorithm: String(r.algorithm), digestType: String(r.digestType), digest: r.digest }} submitLabel="Quitar" variant="danger" small confirmText="Si la zona sigue firmada con esta clave, quitar el DS puede dejar de validar el dominio. ¿Seguir?" /> : null),
              },
            ]}
          />
        )}
      </Card>
      <Card title="Añadir registro DS">
        {p.writeEnabled ? (
          <DomainActionForm op="ds.add" domain={domain.domain} submitLabel="Añadir DS" testId="ds-add">
            <div className={s.grid3}>
              <label className={f.field}><span className={f.label}>Key tag</span><input className={f.input} name="keyTag" type="number" min={0} max={65535} required /><FieldError name="keyTag" /></label>
              <label className={f.field}>
                <span className={f.label}>Algoritmo</span>
                <select className={f.select} name="algorithm" defaultValue="13">{ALGORITHMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </label>
              <label className={f.field}>
                <span className={f.label}>Tipo de digest</span>
                <select className={f.select} name="digestType" defaultValue="2"><option value="2">2 · SHA-256</option><option value="4">4 · SHA-384</option><option value="1">1 · SHA-1</option></select>
              </label>
            </div>
            <label className={f.field}><span className={f.label}>Digest</span><input className={`${f.input} ${s.mono}`} name="digest" required spellCheck={false} autoComplete="off" /><FieldError name="digest" /></label>
            <p className={f.help}>Te pediremos la contraseña antes de guardarlo.</p>
          </DomainActionForm>
        ) : (
          <WritesDisabledNotice what="Cambiar DNSSEC" />
        )}
      </Card>
    </div>
  );
}
