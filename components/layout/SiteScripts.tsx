import Script from 'next/script';

// Scripts de la web pública: Google Analytics 4 (mismo ID y configuración que el original) y el asistente
// de Olabrain (NOTAS.md, punto 41). No se cargan en el panel de cliente.
const GA_ID = 'G-LC74SXTVHY';
const OLABRAIN_AGENT = '3c1d7f49-2af6-4648-b673-9a4aa6cfd09f';

export function SiteScripts() {
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
      <Script id="gtag-init" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA_ID}');`}
      </Script>
      {/* se carga cuando el navegador está libre: no retrasa la carga de la página */}
      <Script src="https://app.olabrain.com/widget.js" data-agent={OLABRAIN_AGENT} strategy="lazyOnload" />
    </>
  );
}
