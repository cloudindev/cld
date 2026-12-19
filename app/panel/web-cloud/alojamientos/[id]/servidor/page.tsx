import type { Metadata } from 'next';
import { Card, Notice, uiStyles as s } from '@/components/panel/ui';
import { setForceHttpsAction, updatePhpSettingsAction } from '@/app/panel/web-cloud/actions';
import { ActionForm, CheckField, Field, SelectField } from '@/components/panel/webcloud/ActionForm';
import { ProviderProblem, TicketTool, webcloudStyles as w } from '@/components/panel/webcloud/parts';
import { orNotFound } from '@/server/guards/ownership';
import { hosting } from '@/server/providers';
import { load, requireHosting } from '@/server/webcloud/hosting';
import { MEMORY_LIMITS, UPLOAD_SIZES } from '@/server/webcloud/schemas';

export const metadata: Metadata = { title: 'Servidor y PHP' };

// /panel/web-cloud/alojamientos/[id]/servidor/ · versión y ajustes de PHP, forzar HTTPS (Plesk XML
// webspace/php-handler). Las tareas programadas no tienen API: ticket. Área webcloud.
export default async function HostingServerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const page = await orNotFound(requireHosting(id, 'hosting'));
  const { service, ref } = page;
  if (!ref) return null;
  const [php, overview] = await Promise.all([load(() => hosting().getPhpSettings(ref)), load(() => hosting().overview(ref))]);
  const sid = service.serviceId;
  const opts = (values: readonly string[], current: string | null) => [...new Set([...(current && !values.includes(current) ? [current] : []), ...values])].map(v => ({ value: v, label: v.replace(/M$/, ' MB') }));
  return (
    <div className={s.stack}>
      <Card title="PHP">
        {!php.ok ? (
          <ProviderProblem result={php} serviceId={sid} what="Los ajustes de PHP" />
        ) : page.writable ? (
          <ActionForm key={JSON.stringify(php.data)} action={updatePhpSettingsAction} serviceId={sid} submitLabel="Guardar ajustes de PHP" label="Ajustes de PHP" testId="php-settings">
            <Notice tone="info">Antes de cambiar de versión, comprueba que tu web (y sus plugins) la admite. Si algo falla, vuelve a la versión anterior desde aquí.</Notice>
            <div className={`${s.grid} ${s.grid2}`}>
              <SelectField name="version" label="Versión de PHP" options={php.data.available.slice().reverse().map(v => ({ value: v, label: `PHP ${v}` }))} defaultValue={php.data.version} />
              <SelectField name="memoryLimit" label="Memoria (memory_limit)" options={opts(MEMORY_LIMITS, php.data.memoryLimit)} defaultValue={php.data.memoryLimit ?? '256M'} />
              <Field name="maxExecutionTime" label="Tiempo máximo de ejecución (segundos)" type="number" min={30} max={600} defaultValue={php.data.maxExecutionTime ?? 60} />
              <SelectField name="uploadMaxFilesize" label="Tamaño máximo de fichero" options={opts(UPLOAD_SIZES, php.data.uploadMaxFilesize)} defaultValue={php.data.uploadMaxFilesize ?? '64M'} />
              <SelectField name="postMaxSize" label="Tamaño máximo del envío" options={opts(UPLOAD_SIZES, php.data.postMaxSize)} defaultValue={php.data.postMaxSize ?? '64M'} />
            </div>
          </ActionForm>
        ) : (
          <p className={s.muted}>PHP {php.data.version}. No se puede cambiar mientras el alojamiento no esté activo.</p>
        )}
      </Card>

      <div className={`${s.grid} ${s.grid2}`}>
        <Card title="Forzar HTTPS">
          {!overview.ok ? (
            <ProviderProblem result={overview} serviceId={sid} what="HTTPS" />
          ) : page.writable ? (
            <ActionForm key={String(overview.data.forceHttps)} action={setForceHttpsAction} serviceId={sid} submitLabel="Guardar" label="Forzar HTTPS">
              <p className={w.sectionIntro}>Redirige todas las visitas de http:// a https:// (redirección 301). Necesitas un certificado instalado.</p>
              <CheckField name="enabled" label="Forzar HTTPS en toda la web" defaultChecked={overview.data.forceHttps} />
              {!overview.data.sslEnabled && <Notice tone="warning">Este alojamiento aún no tiene certificado: emítelo primero en Seguridad.</Notice>}
            </ActionForm>
          ) : (
            <p className={s.muted}>{overview.data.forceHttps ? 'HTTPS forzado.' : 'HTTPS sin forzar.'}</p>
          )}
        </Card>
        <Card title="Por ticket">
          <ul className={w.toolList}>
            <TicketTool title="Tareas programadas (cron)" text="Dinos qué script y cada cuánto, y la dejamos programada." serviceId={sid} subject={`Tarea programada (cron) · ${service.domain ?? ''}`} />
            <TicketTool title="Otros ajustes de PHP" text="Extensiones, opcache u otras directivas que no están aquí." serviceId={sid} subject={`Ajustes de PHP · ${service.domain ?? ''}`} />
          </ul>
        </Card>
      </div>
    </div>
  );
}
