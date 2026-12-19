// Envoltorio común de la web pública: enlaces de salto, cabecera, indicador de scroll, pie y revelado.
// Lo usan app/(site)/layout.tsx y la página 404 (app/not-found.tsx, que vive fuera del grupo).
import { Header } from './Header';
import { Footer } from './Footer';
import { ScrollIndicator } from './ScrollIndicator';
import { RevealObserver } from './RevealObserver';

export function SiteChrome({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a className="skip-link" href="#primary-nav">Skip to primary navigation</a>
      <a className="skip-link" href="#lqd-site-content">Skip to content</a>
      <div id="wrap">
        <Header />
        <ScrollIndicator />
        <main id="lqd-site-content">{children}</main>
        <Footer />
      </div>
      <RevealObserver />
    </>
  );
}
