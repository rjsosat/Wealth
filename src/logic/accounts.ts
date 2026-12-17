import type { Account, AccountKind, AccountSubtype, Cents, ISODate } from '../model';
import { daysInMonth, shiftMonth } from '../lib/dates';

/** Tipos que el usuario elige. Cada uno combina la clase contable con su variante. */
export const ACCOUNT_TYPES: { id: string; kind: AccountKind; subtype?: AccountSubtype; label: string; emoji: string }[] = [
  { id: 'checking', kind: 'checking', label: 'Cuenta corriente o sueldo', emoji: '🏦' },
  { id: 'savings', kind: 'savings', label: 'Ahorro simple', emoji: '🐖' },
  { id: 'high_yield', kind: 'savings', subtype: 'high_yield', label: 'Ahorro con rendimiento', emoji: '🌱' },
  { id: 'cash', kind: 'cash', label: 'Efectivo', emoji: '💵' },
  { id: 'investment', kind: 'investment', label: 'Inversión', emoji: '📈' },
  { id: 'property', kind: 'property', label: 'Propiedad u otro bien', emoji: '🏡' },
  { id: 'credit', kind: 'credit', label: 'Tarjeta de crédito', emoji: '💳' },
  { id: 'mortgage', kind: 'loan', subtype: 'mortgage', label: 'Préstamo hipotecario', emoji: '🏠' },
  { id: 'vehicle', kind: 'loan', subtype: 'vehicle', label: 'Préstamo vehicular', emoji: '🚗' },
  { id: 'personal', kind: 'loan', subtype: 'personal', label: 'Préstamo personal', emoji: '📄' },
  { id: 'other', kind: 'other', label: 'Otro', emoji: '📦' },
];

export const typeOf = (a: Pick<Account, 'kind' | 'subtype'>) =>
  ACCOUNT_TYPES.find((t) => t.kind === a.kind && t.subtype === a.subtype)
  ?? (a.kind === 'loan' ? ACCOUNT_TYPES.find((t) => t.id === 'personal')! : ACCOUNT_TYPES.find((t) => t.kind === a.kind)!);

/** Intereses estimados con una tasa efectiva anual (TEA, en %), si el saldo no cambia. */
export function estimatedYield(balance: Cents, tea: number): { month: Cents; year: Cents } {
  const b = Math.max(0, balance);
  return { month: Math.round(b * ((1 + tea / 100) ** (1 / 12) - 1)), year: Math.round(b * (tea / 100)) };
}

/** Cuánto falta para terminar un préstamo con cuota fija. `months` null = la cuota no cubre los intereses. */
export function loanPlan(debt: Cents, tea: number, payment: Cents): { months: number | null; interestMonth: Cents; interestLeft: Cents | null } {
  const r = (1 + tea / 100) ** (1 / 12) - 1;
  const interestMonth = Math.round(debt * r);
  if (debt <= 0) return { months: 0, interestMonth: 0, interestLeft: 0 };
  if (payment <= interestMonth) return { months: null, interestMonth, interestLeft: null };
  const exact = r === 0 ? debt / payment : -Math.log(1 - (debt * r) / payment) / Math.log(1 + r);
  return { months: Math.ceil(exact - 1e-9), interestMonth, interestLeft: Math.max(0, Math.round(exact * payment - debt)) };
}

/** Próxima fecha que cae en ese día del mes (hoy incluido), ajustada a meses cortos. */
export function nextMonthDay(day: number, today: ISODate): ISODate {
  const at = (month: string) => `${month}-${String(Math.min(day, daysInMonth(month))).padStart(2, '0')}`;
  const thisMonth = at(today.slice(0, 7));
  return thisMonth >= today ? thisMonth : at(shiftMonth(today.slice(0, 7), 1));
}
