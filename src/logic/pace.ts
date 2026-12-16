import type { AppData, Cents, ISODate, MonthKey } from '../model';
import { addDays, daysInMonth, monthRange, shiftMonth } from '../lib/dates';
import { averageIncome, budgetFor, plannedTotal } from './budget';
import { occurrencesBetween } from './recurring';
import { spendTxns, totalSpend, type IgnoreScope } from './spending';

export type PaceStatus = 'excellent' | 'good' | 'fair' | 'over';

export const PACE_LABEL: Record<PaceStatus, string> = {
  excellent: 'Excelente', good: 'Bien', fair: 'Justo', over: 'Excedido',
};

/** Spec §5.2: pct = round((límite − proyectado)/límite·100); límite 0 ⇒ −6. */
export function paceStatus(limit: Cents, projected: Cents): { pct: number; status: PaceStatus } {
  const pct = limit === 0 ? -6 : Math.round(((limit - projected) / limit) * 100);
  const status: PaceStatus = pct >= 5 ? 'excellent' : pct >= 0 ? 'good' : pct >= -5 ? 'fair' : 'over';
  return { pct, status };
}

export function spendLimit(data: AppData, month: MonthKey): { limit: Cents; label: string } {
  const s = data.settings;
  const b = budgetFor(data, month);
  if (s.spendLimitMode === 'custom' && s.customLimit) return { limit: s.customLimit, label: 'Límite' };
  if (s.spendLimitMode === 'income') return { limit: b?.income || averageIncome(data, month), label: 'Ingreso' };
  if (b) return { limit: plannedTotal(b), label: 'Presupuesto' };
  return { limit: averageIncome(data, month), label: 'Ingreso' };
}

const scopeFor = (data: AppData): IgnoreScope => (data.settings.spendLimitMode === 'budget' ? 'budget' : 'everything');

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export interface Pace {
  month: MonthKey;
  limit: Cents;
  limitLabel: string;
  actual: Cents;
  projected: Cents;
  pct: number;
  status: PaceStatus;
  /** Gasto acumulado por día del mes (índice 0 = día 1), solo hasta hoy. */
  cumulative: Cents[];
  /** Proyección acumulada desde hoy hasta fin de mes. */
  projectedLine: { day: number; value: Cents }[];
  daysInMonth: number;
  today: number;
  upcomingRecurring: Cents;
}

/**
 * Proyección propia (spec §5.2):
 * actual + ritmoDiario·díasRestantes + recurrentes de gasto pendientes hasta fin de mes.
 */
export function computePace(data: AppData, month: MonthKey, today: ISODate): Pace {
  const range = monthRange(month);
  const dim = daysInMonth(month);
  const isCurrent = today >= range.gte && today < range.lt;
  const isPast = today >= range.lt;
  const dayOfMonth = isCurrent ? Number(today.slice(8, 10)) : isPast ? dim : 0;
  const scope = scopeFor(data);
  const upTo = { gte: range.gte, lt: isCurrent ? addDays(today, 1) : range.lt };
  const txns = isPast || isCurrent ? spendTxns(data, upTo, scope) : [];
  const actual = totalSpend(txns);

  const cumulative: Cents[] = [];
  const perDay = new Array<number>(dim).fill(0);
  for (const t of txns) perDay[Number(t.date.slice(8, 10)) - 1] += -t.amount;
  let run = 0;
  for (let d = 0; d < dayOfMonth; d++) { run += perDay[d]; cumulative.push(run); }

  let projected = actual;
  let upcomingRecurring = 0;
  const projectedLine: { day: number; value: Cents }[] = [];
  if (!isPast) {
    const nonRecurring = txns.filter((t) => !t.recurringId);
    let dailyPace: number;
    if (dayOfMonth >= 5) dailyPace = totalSpend(nonRecurring) / dayOfMonth;
    else {
      const rates: number[] = [];
      for (let k = 1; k <= 3; k++) {
        const pm = shiftMonth(month, -k);
        const spent = totalSpend(spendTxns(data, monthRange(pm), scope).filter((t) => !t.recurringId));
        rates.push(spent / daysInMonth(pm));
      }
      dailyPace = median(rates);
    }
    const lastDay = addDays(range.lt, -1);
    const after = isCurrent ? today : addDays(range.gte, -1);
    const recurringByDay = new Array<number>(dim + 1).fill(0);
    for (const r of data.recurring) {
      if (!r.active || r.amount >= 0 || r.bucket === 'transfer') continue;
      for (const d of occurrencesBetween(r, after, lastDay)) {
        recurringByDay[Number(d.slice(8, 10))] += -r.amount;
        upcomingRecurring += -r.amount;
      }
    }
    let value = actual;
    projectedLine.push({ day: dayOfMonth, value });
    for (let d = dayOfMonth + 1; d <= dim; d++) {
      value += dailyPace + recurringByDay[d];
      projectedLine.push({ day: d, value: Math.round(value) });
    }
    projected = Math.round(value);
  }

  const { limit, label } = spendLimit(data, month);
  const { pct, status } = paceStatus(limit, projected);
  return {
    month, limit, limitLabel: label, actual, projected, pct, status, cumulative, projectedLine,
    daysInMonth: dim, today: dayOfMonth, upcomingRecurring,
  };
}

export interface LeftToSpend {
  remaining: Cents;
  perDay: Cents | null;
  kind: 'left' | 'over' | 'leftover' | 'overspent';
}

/** Spec §5.5. */
export function leftToSpend(pace: Pace, isPastMonth: boolean): LeftToSpend {
  const remaining = pace.limit - pace.actual;
  if (isPastMonth) return { remaining, perDay: null, kind: remaining >= 0 ? 'leftover' : 'overspent' };
  const daysLeft = pace.daysInMonth - pace.today;
  return {
    remaining,
    perDay: remaining > 0 && daysLeft > 0 ? Math.floor(remaining / daysLeft) : null,
    kind: remaining >= 0 ? 'left' : 'over',
  };
}
