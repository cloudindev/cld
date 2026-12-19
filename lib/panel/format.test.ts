import { describe, expect, it } from 'vitest';
import { billingCycleLabel, daysUntil, formatDate, formatMoney, relativeDays } from './format';
import { invoiceDisplayStatus, statusInfo } from './status';

describe('formatos', () => {
  it('dinero en euros a la española', () => {
    expect(formatMoney(123456).replace(/\s/g, ' ')).toBe('1234,56 €');
    expect(formatMoney(5).replace(/\s/g, ' ')).toBe('0,05 €');
  });
  it('fechas de WHMCS', () => {
    expect(formatDate('2026-12-19')).toMatch(/19 dic 2026/);
    expect(formatDate(null)).toBe('—');
    expect(formatDate('basura')).toBe('—');
  });
  it('días hasta', () => {
    const now = new Date('2026-12-19T10:00:00Z');
    expect(daysUntil('2026-12-22', now)).toBe(3);
    expect(daysUntil('2026-12-18', now)).toBe(-1);
    expect(relativeDays(0)).toBe('hoy');
    expect(relativeDays(5)).toBe('en 5 días');
    expect(relativeDays(-2)).toBe('hace 2 días');
  });
  it('ciclos', () => {
    expect(billingCycleLabel('Annually')).toBe('Anual');
    expect(billingCycleLabel('Semi-Annually')).toBe('Semestral');
  });
  it('estados', () => {
    expect(statusInfo('Active')).toEqual({ label: 'Activo', tone: 'success' });
    expect(statusInfo('Customer-Reply').label).toBe('Esperando respuesta');
    expect(statusInfo('Raro').label).toBe('Raro');
    expect(invoiceDisplayStatus('Unpaid', '2026-01-01', '2026-12-19')).toBe('Overdue');
    expect(invoiceDisplayStatus('Unpaid', '2027-01-01', '2026-12-19')).toBe('Unpaid');
  });
});
