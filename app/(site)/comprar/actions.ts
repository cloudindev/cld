'use server';
import { redirect as nextRedirect } from 'next/navigation';
import { bouncePath } from '@/lib/checkoutBounce';
import { z } from 'zod';
import type { CheckoutFormState } from '@/components/compra/form-state';
import { loginFlow, registerFlow, WHMCS_CLIENT_AREA, type FlowResult } from '@/server/auth/flows';
import type { CartItem } from '@/server/db/schema';
import { ensureOpenCart, loadCart } from '@/server/compra/cart';
import {
  addDomain,
  addHostingForDomain,
  addProduct,
  buildQuote,
  CartError,
  isPaymentMethod,
  MAX_LINES,
  removeLine,
  setExtra,
  setProductCycle,
  setProductDomain,
} from '@/server/compra/cart-core';
import { isSellableCycle, pickCycle, productKind, tldOffer } from '@/server/compra/catalog';
import { checkDomains, checkoutBrowseEnabled, checkoutEnabled, loadCatalog, loadTldPricing } from '@/server/compra/data';
import { parseDomain, type ParsedDomain } from '@/server/compra/domain';
import { buyerOf, orderDeps, paymentDeps } from '@/server/compra/order';
import { confirmCardPayment, placeOrder, startCardPayment } from '@/server/compra/order-core';
import { saveDomainQuery } from '@/server/compra/search';
import { saveItems } from '@/server/compra/store';
import { isEuCountry, looksLikeEuVat, normalizeVat } from '@/server/compra/tax';
import { log } from '@/server/log';
import { panelContext } from '@/server/panel/context';
import { payments } from '@/server/providers';
import { isProviderError } from '@/server/providers/errors';
import { enforceRateLimit } from '@/server/security/limits';
import { RateLimitedError } from '@/server/security/rate-limit';
import { requestMeta } from '@/server/security/request';
import { whmcsProductCart } from '@/lib/orderLinks';

// Todas las redirecciones de las acciones pasan por /comprar/ir/: así Next no manda la página de destino en la
// respuesta y carga la página entera sin el error de un instante en Firefox (lib/checkoutBounce.ts, punto 60).
function redirect(to: string): never {
  nextRedirect(bouncePath(to));
}

// Server Actions de la compra (/comprar/). Next comprueba que el Origin coincide con el Host (CSRF). Reglas:
// zod en toda entrada, límites de uso, el cliente de WHMCS SIEMPRE de la sesión, precios SIEMPRE de WHMCS y
// nada se escribe si la compra no está activa (WHMCS_WRITE_ENABLED). Lógica en server/compra/.

function text(v: FormDataEntryValue | null): string {
  return typeof v === 'string' ? v : '';
}
function bool(v: FormDataEntryValue | null): boolean {
  return v === 'on' || v === 'true' || v === '1';
}

const lineRef = z.object({ index: z.coerce.number().int().min(0).max(MAX_LINES - 1), key: z.string().min(3).max(300) });

const DISABLED_MESSAGE = 'La compra desde la web todavía se está activando. Mientras tanto puedes contratar desde el panel de clientes.';

async function ip(): Promise<string> {
  return (await requestMeta()).ip ?? 'sin-ip';
}

/** Cambios del carrito desde formularios sencillos: si algo falla, se vuelve a la página con un aviso. */
async function mutate(back: string, fn: (items: CartItem[]) => CartItem[] | Promise<CartItem[]>, step: string): Promise<never> {
  if (!checkoutBrowseEnabled()) redirect('/comprar/');
  try {
    await enforceRateLimit('checkoutCart', await ip());
  } catch (error) {
    if (error instanceof RateLimitedError) redirect(`${back}?aviso=limite`);
    throw error;
  }
  const { cart } = await ensureOpenCart();
  let next: CartItem[];
  try {
    next = await fn(cart.items);
  } catch (error) {
    if (error instanceof CartError) redirect(`${back}?aviso=cambiado`);
    throw error;
  }
  if (!(await saveItems(cart.id, next, step))) redirect(`${back}?aviso=cambiado`);
  redirect(back);
}

// ─── paso 1: producto ───────────────────────────────────────────────────────

export async function addProductAction(form: FormData): Promise<void> {
  const parsed = z.object({ pid: z.coerce.number().int().positive(), billingcycle: z.string().max(20) }).safeParse({ pid: text(form.get('pid')), billingcycle: text(form.get('billingcycle')) });
  if (!parsed.success || !productKind(parsed.data.pid)) redirect('/comprar/');
  const product = (await loadCatalog()).find(p => p.pid === parsed.data.pid);
  const cycle = product ? pickCycle(product, parsed.data.billingcycle) : null;
  if (!product || !cycle) redirect('/comprar/');
  await mutate('/comprar/configurar/', items => addProduct(items, product.pid, cycle).items, 'configurar');
}

/** Paso «¿Añades alojamiento?»: un plan de hosting para un dominio que ya está en el carrito. */
export async function addHostingForDomainAction(form: FormData): Promise<void> {
  const parsed = z
    .object({ pid: z.coerce.number().int().positive(), billingcycle: z.string().max(20), domain: z.string().min(3).max(253) })
    .safeParse({ pid: text(form.get('pid')), billingcycle: text(form.get('billingcycle')), domain: text(form.get('domain')) });
  if (!parsed.success || productKind(parsed.data.pid) !== 'hosting') redirect('/comprar/alojamiento/?aviso=cambiado');
  const product = (await loadCatalog()).find(p => p.pid === parsed.data.pid);
  const cycle = product ? pickCycle(product, parsed.data.billingcycle) : null;
  if (!product || !cycle) redirect('/comprar/alojamiento/?aviso=cambiado');
  await mutate('/comprar/configurar/', items => addHostingForDomain(items, product.pid, cycle, parsed.data.domain), 'configurar');
}

// ─── paso 2: configuración ─────────────────────────────────────────────────

export async function changeCycleAction(form: FormData): Promise<void> {
  const ref = lineRef.safeParse({ index: text(form.get('index')), key: text(form.get('key')) });
  const cycle = text(form.get('billingcycle'));
  if (!ref.success || !isSellableCycle(cycle)) redirect('/comprar/configurar/?aviso=cambiado');
  await mutate('/comprar/configurar/', async items => {
    const line = items[ref.data.index];
    if (!line || line.kind !== 'product') throw new CartError('Esa línea no es un producto');
    const product = (await loadCatalog()).find(p => p.pid === line.pid);
    if (!product || pickCycle(product, cycle) !== cycle) throw new CartError('Ciclo no disponible');
    const next = setProductCycle(items, ref.data.index, ref.data.key, cycle);
    // Los complementos del alojamiento siguen su ciclo.
    const domain = productKind(line.pid) === 'hosting' ? line.domain : undefined;
    return domain ? next.map(it => (it.kind === 'product' && productKind(it.pid) === 'extra' && it.domain === domain ? { ...it, billingCycle: cycle } : it)) : next;
  }, 'configurar');
}

export async function removeLineAction(form: FormData): Promise<void> {
  const ref = lineRef.safeParse({ index: text(form.get('index')), key: text(form.get('key')) });
  const back = text(form.get('back')) === '/comprar/dominio/' ? '/comprar/dominio/' : '/comprar/configurar/';
  if (!ref.success) redirect(`${back}?aviso=cambiado`);
  await mutate(back, items => removeLine(items, ref.data.index, ref.data.key), 'configurar');
}

export async function setExtraAction(form: FormData): Promise<void> {
  const ref = lineRef.safeParse({ index: text(form.get('index')), key: text(form.get('key')) });
  const pid = Number(text(form.get('pid')));
  if (!ref.success || productKind(pid) !== 'extra') redirect('/comprar/configurar/?aviso=cambiado');
  const on = text(form.get('on')) === '1';
  await mutate('/comprar/configurar/', async items => {
    if (on && !(await loadCatalog()).some(p => p.pid === pid)) throw new CartError('Complemento no disponible');
    return setExtra(items, ref.data.index, ref.data.key, pid, on);
  }, 'configurar');
}

type DomainCheckOutcome = { ok: true; domain: ParsedDomain } | { ok: false; message: string };

/** Valida un dominio NUEVO (registro o transferencia): sintaxis, extensión que se vende y disponibilidad. */
async function checkNewDomain(action: 'register' | 'transfer', raw: string): Promise<DomainCheckOutcome> {
  const parsed = parseDomain(raw);
  if (!parsed) return { ok: false, message: 'Escribe un dominio válido, por ejemplo mi-empresa.es' };
  const offer = tldOffer(await loadTldPricing(), parsed.tld);
  const price = action === 'register' ? offer?.registerCents : offer?.transferCents;
  if (price === null || price === undefined) return { ok: false, message: `Todavía no vendemos dominios ${parsed.tld}. Escríbenos y lo vemos.` };
  try {
    await enforceRateLimit('domainCheck', await ip());
  } catch (error) {
    if (error instanceof RateLimitedError) return { ok: false, message: error.customerMessage };
    throw error;
  }
  const { results } = await checkDomains([parsed]);
  const availability = results[0]?.availability ?? 'unknown';
  if (availability === 'unknown') return { ok: false, message: 'No hemos podido comprobar ese dominio ahora mismo. Inténtalo de nuevo en unos minutos.' };
  if (availability === 'premium') return { ok: false, message: 'Es un dominio premium: escríbenos y te decimos su precio.' };
  if (action === 'register' && availability === 'unavailable') return { ok: false, message: 'Ese dominio ya está registrado. Si es tuyo, elige «Transferir» o «Ya tengo el dominio».' };
  if (action === 'transfer' && availability === 'available') return { ok: false, message: 'Ese dominio está libre: puedes registrarlo.' };
  return { ok: true, domain: parsed };
}

async function guardState(): Promise<CheckoutFormState | null> {
  if (!checkoutBrowseEnabled()) return { status: 'error', message: DISABLED_MESSAGE, fallbackLink: { label: 'Ir al panel de clientes', href: `${WHMCS_CLIENT_AREA}/cart.php` } };
  try {
    await enforceRateLimit('checkoutCart', await ip());
  } catch (error) {
    if (error instanceof RateLimitedError) return { status: 'error', message: error.customerMessage };
    throw error;
  }
  return null;
}

export async function setDomainAction(_prev: CheckoutFormState, form: FormData): Promise<CheckoutFormState> {
  const blocked = await guardState();
  if (blocked) return blocked;
  const ref = lineRef.safeParse({ index: text(form.get('index')), key: text(form.get('key')) });
  const mode = z.enum(['register', 'transfer', 'own']).safeParse(text(form.get('mode')));
  const raw = text(form.get('domain')).slice(0, 300);
  const values = { domain: raw, mode: mode.success ? mode.data : 'register' };
  if (!ref.success || !mode.success) return { status: 'error', message: 'El carrito ha cambiado. Recarga la página.', values };
  let domain: string;
  if (mode.data === 'own') {
    const parsed = parseDomain(raw);
    if (!parsed) return { status: 'error', fieldErrors: { domain: 'Escribe un dominio válido, por ejemplo mi-empresa.es' }, values };
    domain = parsed.domain;
  } else {
    const checked = await checkNewDomain(mode.data, raw);
    if (!checked.ok) return { status: 'error', fieldErrors: { domain: checked.message }, values };
    domain = checked.domain.domain;
  }
  const { cart } = await ensureOpenCart();
  try {
    const next = setProductDomain(cart.items, ref.data.index, ref.data.key, mode.data, domain);
    if (!(await saveItems(cart.id, next, 'configurar'))) return { status: 'error', message: 'El carrito ha cambiado. Recarga la página.', values };
  } catch (error) {
    if (error instanceof CartError) return { status: 'error', message: error.message, values };
    throw error;
  }
  redirect('/comprar/configurar/');
}

/** Añadir un dominio suelto desde la búsqueda (registro o transferencia). */
export async function addDomainAction(_prev: CheckoutFormState, form: FormData): Promise<CheckoutFormState> {
  const blocked = await guardState();
  if (blocked) return blocked;
  const action = z.enum(['register', 'transfer']).safeParse(text(form.get('action')));
  if (!action.success) return { status: 'error', message: 'Elige registrar o transferir.' };
  const checked = await checkNewDomain(action.data, text(form.get('domain')).slice(0, 300));
  if (!checked.ok) return { status: 'error', message: checked.message };
  const { cart } = await ensureOpenCart();
  try {
    if (!(await saveItems(cart.id, addDomain(cart.items, action.data, checked.domain.domain), 'dominio'))) return { status: 'error', message: 'El carrito ha cambiado. Recarga la página.' };
  } catch (error) {
    if (error instanceof CartError) return { status: 'error', message: error.message };
    throw error;
  }
  redirect('/comprar/dominio/');
}

export async function searchDomainAction(form: FormData): Promise<void> {
  await saveDomainQuery(text(form.get('query')) || text(form.get('q')));
  const tipo = text(form.get('tipo')) === 'transferir' ? '?tipo=transferir' : '';
  redirect(`/comprar/dominio/${tipo}`);
}

/** «Continuar»: con todo configurado, a la cuenta (o directamente a la revisión si ya hay sesión). */
export async function continueAction(): Promise<void> {
  if (!checkoutBrowseEnabled()) redirect('/comprar/');
  const { cart } = await loadCart();
  if (!cart || cart.items.length === 0) redirect('/comprar/');
  const pids = [...new Set(cart.items.flatMap(it => (it.kind === 'product' ? [it.pid] : [])))];
  const [catalog, tlds] = await Promise.all([pids.length ? loadCatalog() : Promise.resolve([]), loadTldPricing()]);
  if (buildQuote(cart.items, catalog, tlds).issues.length > 0) redirect('/comprar/configurar/?aviso=incompleto');
  // Con las escrituras de WHMCS apagadas, «Tu cuenta» explica cómo terminar el pedido.
  if (!checkoutEnabled()) redirect('/comprar/cuenta/');
  redirect((await panelContext()) ? '/comprar/revision/' : '/comprar/cuenta/');
}

// ─── paso 3: cuenta ─────────────────────────────────────────────────────────

const AFTER_ACCOUNT = '/comprar/revision/';

function toState(result: FlowResult, values?: Record<string, string>): CheckoutFormState {
  // Redirección en el servidor: al poner la cookie de sesión Next vuelve a pintar «Tu cuenta» (ya con sesión)
  // y el formulario desaparece antes de poder navegar desde el navegador. Los destinos son de /comprar/
  // (safeNext) o el segundo factor de /iniciar-sesion/verificar/.
  if (result.kind === 'redirect') redirect(result.to);
  if (result.kind === 'done') return { status: 'done', message: result.message };
  return { status: 'error', message: result.message, fieldErrors: result.fieldErrors, fallbackLink: result.fallbackLink, values };
}

export async function checkoutLoginAction(_prev: CheckoutFormState, form: FormData): Promise<CheckoutFormState> {
  const result = await loginFlow({ email: text(form.get('email')), password: text(form.get('password')), remember: bool(form.get('remember')), next: AFTER_ACCOUNT });
  return toState(result, { email: text(form.get('email')) });
}

const REGISTER_FIELDS = ['firstName', 'lastName', 'companyName', 'taxId', 'email', 'phone', 'address1', 'city', 'state', 'postcode', 'country'] as const;

export async function checkoutRegisterAction(_prev: CheckoutFormState, form: FormData): Promise<CheckoutFormState> {
  const values: Record<string, string> = {};
  for (const k of REGISTER_FIELDS) values[k] = text(form.get(k)).slice(0, 300);
  const country = (values.country || 'ES').toUpperCase();
  let taxId = values.taxId ?? '';
  // Empresas de otro país de la UE: NIF-IVA con su formato (la comprobación en VIES la hace la cuenta).
  if (country !== 'ES' && isEuCountry(country) && (values.companyName ?? '').trim()) {
    if (!looksLikeEuVat(country, taxId)) {
      return { status: 'error', message: 'Revisa los campos marcados.', fieldErrors: { taxId: 'Escribe el NIF-IVA de la empresa, por ejemplo FR12345678901' }, values };
    }
    taxId = normalizeVat(taxId);
  }
  const result = await registerFlow({
    ...values,
    taxId,
    country,
    password: text(form.get('password')),
    acceptTerms: bool(form.get('acceptTerms')),
    marketingOptIn: bool(form.get('marketingOptIn')),
    next: AFTER_ACCOUNT,
  });
  return toState(result, values);
}

// ─── paso 4: revisión y pago ────────────────────────────────────────────────

export async function placeOrderAction(_prev: CheckoutFormState, form: FormData): Promise<CheckoutFormState> {
  const ctx = await panelContext();
  if (!ctx) return { status: 'redirect', to: '/comprar/cuenta/' };
  if (!checkoutEnabled()) {
    return { status: 'error', message: DISABLED_MESSAGE, fallbackLink: { label: 'Contratar en el panel de clientes', href: `${WHMCS_CLIENT_AREA}/cart.php` } };
  }
  const paymentMethod = text(form.get('paymentMethod'));
  const fieldErrors: Record<string, string> = {};
  if (!isPaymentMethod(paymentMethod)) fieldErrors.paymentMethod = 'Elige cómo quieres pagar';
  if (!bool(form.get('acceptTerms'))) fieldErrors.acceptTerms = 'Tienes que aceptar las condiciones para hacer el pedido';
  if (!bool(form.get('startNow'))) fieldErrors.startNow = 'Marca esta casilla para que activemos el servicio ya';
  const eppCodes: Record<string, string> = {};
  for (const [name, value] of form.entries()) {
    if (name.startsWith('epp:') && typeof value === 'string') eppCodes[name.slice(4, 260)] = value.slice(0, 100);
  }
  if (Object.keys(fieldErrors).length > 0 || !isPaymentMethod(paymentMethod)) return { status: 'error', message: 'Revisa los campos marcados.', fieldErrors, values: { paymentMethod } };

  try {
    await enforceRateLimit('checkout', ctx.accountId);
  } catch (error) {
    if (error instanceof RateLimitedError) return { status: 'error', message: error.customerMessage };
    throw error;
  }
  const { cart } = await loadCart();
  if (!cart) return { status: 'error', message: 'Tu carrito ha caducado o ya se ha pedido. Revisa «Pedidos» en tu panel.' };
  const meta = await requestMeta();
  const result = await placeOrder(orderDeps(), buyerOf(ctx, meta.ip), cart, { paymentMethod, eppCodes });
  switch (result.kind) {
    case 'ok':
      return redirect(result.paymentMethod === 'stripe' && payments().configured ? '/comprar/pago/' : '/comprar/confirmacion/');
    case 'already_submitted':
      return redirect('/comprar/confirmacion/');
    case 'writes_disabled': {
      const first = cart.items.find(it => it.kind === 'product');
      return {
        status: 'error',
        message: DISABLED_MESSAGE,
        fallbackLink: { label: 'Contratar en el panel de clientes', href: first?.kind === 'product' ? whmcsProductCart(first.pid, first.billingCycle) : `${WHMCS_CLIENT_AREA}/cart.php` },
        values: { paymentMethod },
      };
    }
    case 'unknown':
      return { status: 'error', message: result.message, fallbackLink: { label: 'Ver mis pedidos', href: '/panel/pedidos/' } };
    case 'error':
      return { status: 'error', message: result.message, values: { paymentMethod } };
  }
}

// ─── pago con tarjeta ───────────────────────────────────────────────────────

export interface PaymentStartState {
  status: 'ready' | 'paid' | 'unavailable' | 'error';
  clientSecret?: string;
  paymentIntentId?: string;
  message?: string;
}

async function paymentContext() {
  const ctx = await panelContext();
  if (!ctx) return null;
  const { cart } = await loadCart(true);
  if (!cart || cart.paymentMethod !== 'stripe') return null;
  return { ctx, cart };
}

export async function startPaymentAction(): Promise<PaymentStartState> {
  const pc = await paymentContext();
  if (!pc) return { status: 'error', message: 'No encontramos el pedido. Revisa «Facturas» en tu panel.' };
  try {
    await enforceRateLimit('checkout', pc.ctx.accountId);
  } catch (error) {
    if (error instanceof RateLimitedError) return { status: 'error', message: error.customerMessage };
    throw error;
  }
  try {
    const r = await startCardPayment(paymentDeps(), buyerOf(pc.ctx, (await requestMeta()).ip), pc.cart);
    if (r.kind === 'ok') return { status: 'ready', clientSecret: r.clientSecret, paymentIntentId: r.paymentIntentId };
    if (r.kind === 'paid') return { status: 'paid' };
    if (r.kind === 'unavailable') return { status: 'unavailable', message: 'El pago con tarjeta no está disponible ahora mismo. Puedes pagar la factura desde tu panel.' };
    return { status: 'error', message: 'No encontramos el pedido. Revisa «Facturas» en tu panel.' };
  } catch (error) {
    log.warn('compra.pago_inicio', { kind: isProviderError(error) ? error.kind : 'unknown' });
    return { status: 'error', message: 'No hemos podido preparar el pago. Inténtalo de nuevo en unos minutos.' };
  }
}

export interface PaymentConfirmState {
  status: 'paid' | 'pending' | 'error';
  message?: string;
}

export async function confirmPaymentAction(paymentIntentId: string): Promise<PaymentConfirmState> {
  const pc = await paymentContext();
  if (!pc) return { status: 'error', message: 'No encontramos el pedido. Revisa «Facturas» en tu panel.' };
  try {
    const r = await confirmCardPayment(paymentDeps(), buyerOf(pc.ctx, (await requestMeta()).ip), pc.cart, paymentIntentId);
    if (r.kind === 'paid' || r.kind === 'paid_pending_record') return { status: 'paid' };
    if (r.kind === 'pending') return { status: 'pending', message: 'El banco aún está confirmando el pago. Te avisaremos por correo.' };
    if (r.kind === 'failed') return { status: 'error', message: r.message };
    return { status: 'error', message: 'No encontramos el pedido. Revisa «Facturas» en tu panel.' };
  } catch (error) {
    log.warn('compra.pago_confirmar', { kind: isProviderError(error) ? error.kind : 'unknown' });
    return { status: 'error', message: 'No hemos podido confirmar el pago. Si se ha cobrado, lo verás en tu factura en unos minutos.' };
  }
}

/** Solo con la pasarela SIMULADA: «paga» con la tarjeta de prueba (sin datos de tarjeta). */
export async function payWithTestCardAction(): Promise<PaymentConfirmState> {
  if (payments().name !== 'mock') return { status: 'error', message: 'No disponible.' };
  const started = await startPaymentAction();
  if (started.status === 'paid') return { status: 'paid' };
  if (started.status !== 'ready' || !started.paymentIntentId) return { status: 'error', message: started.message ?? 'No disponible.' };
  return confirmPaymentAction(started.paymentIntentId);
}
