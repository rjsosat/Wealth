import type { ISODate } from '../model';
import { addDays, addMonthsClamped } from '../lib/dates';

/** Valor de una cuenta de inversión al cierre de un día, en la moneda de la cuenta (no en centavos: hay saldos de fracciones). */
export interface InvestmentDay { date: ISODate; value: number; flow: number; cash?: number }
export interface Holding { symbol: string; name: string; quantity: number; price: number | null; value: number; cost: number | null }
export interface Investment { days: InvestmentDay[]; holdings: Holding[]; holdingsDate?: ISODate }

export type InvestRange = '1W' | '1M' | '3M' | '1Y' | 'ALL';

export const rangeStart = (range: InvestRange, today: ISODate): ISODate => ({
  '1W': () => addDays(today, -7),
  '1M': () => addMonthsClamped(today, -1),
  '3M': () => addMonthsClamped(today, -3),
  '1Y': () => addMonthsClamped(today, -12),
  ALL: () => '0000-00-00',
}[range]());

export interface Performance {
  points: InvestmentDay[];
  /** Ganancia del periodo sin contar lo aportado o retirado. */
  gain: number;
  /** Rendimiento encadenado día a día (ponderado por tiempo), en fracción. */
  pct: number;
  flow: number;
}

/** El punto de partida es el último valor conocido al inicio del periodo. `days` va en orden ascendente. */
export function performance(days: InvestmentDay[], since: ISODate): Performance {
  const before = days.filter((d) => d.date <= since).length;
  const points = days.slice(Math.max(0, before - 1));
  if (points.length < 2) return { points, gain: 0, pct: 0, flow: 0 };
  let growth = 1;
  let flow = 0;
  for (let i = 1; i < points.length; i++) {
    flow += points[i].flow;
    if (points[i - 1].value > 0) growth *= (points[i].value - points[i].flow) / points[i - 1].value;
  }
  return { points, gain: points[points.length - 1].value - points[0].value - flow, pct: growth - 1, flow };
}

/** Cambio del último día registrado frente al anterior. */
export function dayChange(days: InvestmentDay[]): { date: ISODate; gain: number; pct: number } | null {
  if (days.length < 2) return null;
  const { gain, pct } = performance(days.slice(-2), '0000-00-00');
  return { date: days[days.length - 1].date, gain, pct };
}

/** Ganancia de lo que se tiene hoy frente a lo que costó; ignora posiciones sin costo conocido. */
export function openGain(holdings: Holding[]): { gain: number; pct: number } | null {
  const known = holdings.filter((h) => h.cost != null);
  const cost = known.reduce((a, h) => a + h.cost!, 0);
  if (!cost) return null;
  const gain = known.reduce((a, h) => a + h.value, 0) - cost;
  return { gain, pct: gain / cost };
}
