// Buscador de dominios: formulario POST con el campo `query`. Con la compra de la web activa va a
// /comprar/buscar/ en la misma pestaña; si no, a panel.cloudin.pro en otra pestaña, igual que el original
// (lib/orderLinks.ts, NOTAS.md, punto «Compra en la web»).
// En el original hay dos variantes (escritorio/tablet y móvil); aquí es un único formulario con CSS responsive.
import { domainSearch } from '@/content/home';
import { domainSearchForm } from '@/lib/orderLinks';
import s from './DomainSearch.module.css';

export function DomainSearch() {
  const form = domainSearchForm({ action: domainSearch.action, method: 'post', target: '_blank' as string | undefined });
  return (
    <section className={s.section} aria-label="Buscar dominio">
      <div className={s.box}>
        <form className={s.form} action={form.action} method={form.method} target={form.target}>
          <input className={s.input} type="text" name="query" size={20} placeholder={domainSearch.placeholder} aria-label="Dominio" />{' '}
          <input className={s.submit} type="submit" value={domainSearch.submit} />
        </form>
      </div>
    </section>
  );
}
