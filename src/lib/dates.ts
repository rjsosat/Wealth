import type { ISODate, MonthKey } from '../model';

const pad = (n: number) => String(n).padStart(2, '0');

export const toISO = (d: Date): ISODate => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const parseISO = (s: ISODate): Date => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const todayISO = (): ISODate => toISO(new Date());

export const monthOf = (s: ISODate): MonthKey => s.slice(0, 7);

export const daysInMonth = (key: MonthKey): number => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};

export const shiftMonth = (key: MonthKey, n: number): MonthKey => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

/** Rango [gte, lt) del mes (spec R4). */
export const monthRange = (key: MonthKey): { gte: ISODate; lt: ISODate } => ({
  gte: `${key}-01`,
  lt: `${shiftMonth(key, 1)}-01`,
});

export const inRange = (d: ISODate, r: { gte: ISODate; lt: ISODate }) => d >= r.gte && d < r.lt;

export const addDays = (s: ISODate, n: number): ISODate => {
  const d = parseISO(s);
  d.setDate(d.getDate() + n);
  return toISO(d);
};

/** Suma meses ajustando al último día cuando el mes destino es más corto. */
export const addMonthsClamped = (s: ISODate, n: number): ISODate => {
  const [y, m, d] = s.split('-').map(Number);
  const target = new Date(y, m - 1 + n, 1);
  const key = `${target.getFullYear()}-${pad(target.getMonth() + 1)}`;
  return `${key}-${pad(Math.min(d, daysInMonth(key)))}`;
};

export const diffDays = (a: ISODate, b: ISODate): number =>
  Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000);

export const monthsBetween = (from: ISODate, to: ISODate): number => {
  const a = parseISO(from);
  const b = parseISO(to);
  return (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
};

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

export const monthLabel = (key: MonthKey, withYear = true): string => {
  const [y, m] = key.split('-').map(Number);
  const name = MONTHS[m - 1];
  return withYear ? `${name[0].toUpperCase()}${name.slice(1)} ${y}` : name;
};

export const dayLabel = (s: ISODate, today: ISODate = todayISO()): string => {
  if (s === today) return 'Hoy';
  if (s === addDays(today, -1)) return 'Ayer';
  if (s === addDays(today, 1)) return 'Mañana';
  const d = parseISO(s);
  const sameYear = s.slice(0, 4) === today.slice(0, 4);
  return d.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
};

export const shortDate = (s: ISODate): string =>
  parseISO(s).toLocaleDateString('es', { day: 'numeric', month: 'short' });
