import { z } from 'zod';
import { isValidSpanishPostcode, isValidSpanishTaxId, toWhmcsPhone } from '../validation/es';

/** Esquemas zod de los formularios de acceso, alta y recuperación (mensajes en español). */

const email = z.string().trim().toLowerCase().min(3, 'Escribe tu correo electrónico').max(254).email('Ese correo no parece válido');

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Escribe tu contraseña').max(200),
  remember: z.boolean().default(false),
  next: z.string().max(300).optional(),
});

export const totpSchema = z.object({ code: z.string().trim().min(6, 'Escribe el código').max(20) });

export const recoverSchema = z.object({ email });

export const registerSchema = z
  .object({
    firstName: z.string().trim().min(1, 'Escribe tu nombre').max(80),
    lastName: z.string().trim().min(1, 'Escribe tus apellidos').max(120),
    companyName: z.string().trim().max(160).optional().transform(v => (v ? v : null)),
    taxId: z.string().trim().toUpperCase().max(20),
    email,
    phone: z.string().trim().max(30),
    address1: z.string().trim().min(3, 'Escribe la dirección').max(200),
    city: z.string().trim().min(2, 'Escribe la población').max(100),
    state: z.string().trim().min(2, 'Escribe la provincia').max(100),
    postcode: z.string().trim().min(3, 'Escribe el código postal').max(12),
    country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Elige un país'),
    password: z
      .string()
      .min(10, 'La contraseña debe tener al menos 10 caracteres')
      .max(128)
      .regex(/[a-zA-Z]/, 'La contraseña debe tener alguna letra')
      .regex(/\d/, 'La contraseña debe tener algún número'),
    acceptTerms: z.literal(true, { errorMap: () => ({ message: 'Tienes que aceptar las condiciones y la política de privacidad' }) }),
    marketingOptIn: z.boolean().default(false),
    next: z.string().max(300).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.country === 'ES' && !isValidSpanishTaxId(v.taxId)) ctx.addIssue({ code: 'custom', path: ['taxId'], message: 'El NIF, NIE o CIF no es válido' });
    if (v.country !== 'ES' && v.taxId.length < 4) ctx.addIssue({ code: 'custom', path: ['taxId'], message: 'Escribe tu identificador fiscal' });
    if (v.country === 'ES' && !isValidSpanishPostcode(v.postcode)) ctx.addIssue({ code: 'custom', path: ['postcode'], message: 'El código postal no es válido' });
    if (!toWhmcsPhone(v.phone)) ctx.addIssue({ code: 'custom', path: ['phone'], message: 'El teléfono no es válido' });
    if (v.password.toLowerCase().includes(v.email.split('@')[0] ?? '\u0000')) ctx.addIssue({ code: 'custom', path: ['password'], message: 'La contraseña no puede contener tu correo' });
  });

export type RegisterInput = z.infer<typeof registerSchema>;

/** Errores de zod → { campo: primer mensaje }. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
