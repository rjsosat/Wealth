import type { Cents, Frequency, ISODate, Recurring, RecurringBucket, Transaction, Category } from '../model';
import { addDays, addMonthsClamped, diffDays } from '../lib/dates';

const FREQ_LABEL: Record<number, string> = {
  1: 'Anual', 2: 'Semestral', 4: 'Trimestral', 6: 'Bimestral', 12: 'Mensual', 24: 'Dos veces al mes', 26: 'Quincenal', 52: 'Semanal',
};

/** `frequency` = veces por año (spec §5.6). */
export const formatFrequency = (f: number | null | undefined): string =>
  f == null ? 'Irregular' : FREQ_LABEL[f] ?? `${f} veces/año`;

export const periodSuffix = (f: Frequency): string => (f === 12 ? '/mes' : f === 1 ? '/año' : f === 52 ? '/sem' : '');

export const monthlyEquivalent = (amount: Cents, f: Frequency): Cents => (f == null ? 0 : Math.round((amount * f) / 12));

/** Siguiente ocurrencia después de `from`. */
export function nextOccurrence(from: ISODate, f: Frequency): ISODate {
  switch (f) {
    case 52: return addDays(from, 7);
    case 26: return addDays(from, 14);
    case 24: {
      const day = Number(from.slice(8, 10));
      return day < 15 ? `${from.slice(0, 8)}15` : `${addMonthsClamped(from.slice(0, 8) + '01', 1)}`;
    }
    case 1: case 2: case 4: case 6: case 12: return addMonthsClamped(from, 12 / f);
    default: return addMonthsClamped(from, 1);
  }
}

/** Mueve nextDate hasta que sea >= today. */
export function rollForward(r: Recurring, today: ISODate): Recurring {
  let d = r.nextDate;
  let guard = 0;
  while (d < today && guard++ < 1000) d = nextOccurrence(d, r.frequency);
  return d === r.nextDate ? r : { ...r, nextDate: d };
}

/** Fechas de ocurrencia en el intervalo (after, until]. */
export function occurrencesBetween(r: Recurring, after: ISODate, until: ISODate): ISODate[] {
  const out: ISODate[] = [];
  let d = r.nextDate;
  let guard = 0;
  while (d <= after && guard++ < 1000) d = nextOccurrence(d, r.frequency);
  while (d <= until && guard++ < 1000) { out.push(d); d = nextOccurrence(d, r.frequency); }
  return out;
}

/** Nombre normalizado para agrupar: minúsculas, sin acentos, dígitos ni signos. */
export const normalizeName = (s: string): string =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();

const CANDIDATES: { days: number; f: Exclude<Frequency, null> }[] = [
  { days: 7, f: 52 }, { days: 14, f: 26 }, { days: 15.2, f: 24 }, { days: 30.4, f: 12 },
  { days: 61, f: 6 }, { days: 91, f: 4 }, { days: 182, f: 2 }, { days: 365, f: 1 },
];

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export interface RecurringCandidate {
  matchKey: string;
  name: string;
  amount: Cents;
  frequency: Exclude<Frequency, null>;
  nextDate: ISODate;
  estimate: boolean;
  bucket: RecurringBucket;
  categoryId: string;
  transactionIds: string[];
}

/**
 * Detección propia (spec §5.6): agrupa por nombre normalizado y signo, exige ≥3 ocurrencias,
 * toma la frecuencia candidata más cercana a la mediana de intervalos y exige que ≥75 %
 * de los intervalos caiga a ±20 % de ella.
 */
export function detectRecurring(
  txns: Transaction[],
  categories: Category[],
  existingKeys: Set<string>,
  dismissed: Set<string>,
  today: ISODate,
): RecurringCandidate[] {
  const since = addDays(today, -396);
  const groups = new Map<string, Transaction[]>();
  for (const t of txns) {
    if (t.date < since || t.date > today || t.ignored === 'everything' || t.splitParentId || t.amount === 0) continue;
    const name = normalizeName(t.originalName || t.name);
    if (!name) continue;
    const key = `${name}|${t.amount < 0 ? '-' : '+'}`;
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  const cats = new Map(categories.map((c) => [c.id, c]));
  const out: RecurringCandidate[] = [];
  for (const [key, list] of groups) {
    if (list.length < 3 || existingKeys.has(key) || dismissed.has(key)) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    const intervals: number[] = [];
    for (let i = 1; i < list.length; i++) intervals.push(diffDays(list[i - 1].date, list[i].date));
    if (intervals.some((d) => d <= 0)) {
      // Varios cargos el mismo día: no es un patrón periódico simple.
      if (intervals.filter((d) => d <= 0).length > intervals.length / 4) continue;
    }
    const m = median(intervals);
    const cand = CANDIDATES.reduce((best, c) => (Math.abs(c.days - m) < Math.abs(best.days - m) ? c : best));
    const within = intervals.filter((d) => Math.abs(d - cand.days) <= cand.days * 0.2).length;
    if (within / intervals.length < 0.75) continue;
    const last = list[list.length - 1];
    // Si el último cargo es más viejo que 2 periodos, se considera inactivo y no se sugiere.
    if (diffDays(last.date, today) > cand.days * 2 + 3) continue;
    const amounts = list.map((t) => t.amount);
    const med = Math.round(median(amounts));
    const mean = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const sd = Math.sqrt(amounts.reduce((a, b) => a + (b - mean) ** 2, 0) / amounts.length);
    const cv = mean === 0 ? 0 : Math.abs(sd / mean);
    let next = nextOccurrence(last.date, cand.f);
    let guard = 0;
    while (next < today && guard++ < 100) next = nextOccurrence(next, cand.f);
    const category = cats.get(last.categoryId);
    const bucket: RecurringBucket = med > 0 ? 'income'
      : category?.group === 'bills' ? 'bill'
      : category?.group === 'transfer' ? 'transfer'
      : 'subscription';
    out.push({
      matchKey: key, name: last.name, amount: med, frequency: cand.f, nextDate: next,
      estimate: cv > 0.05, bucket, categoryId: last.categoryId, transactionIds: list.map((t) => t.id),
    });
  }
  return out.sort((a, b) => a.nextDate.localeCompare(b.nextDate));
}

export const BUCKET_LABEL: Record<RecurringBucket, [string, string]> = {
  bill: ['Factura', 'Facturas'],
  subscription: ['Suscripción', 'Suscripciones'],
  income: ['Ingreso', 'Ingresos'],
  transfer: ['Transferencia', 'Transferencias'],
  other: ['Otro', 'Otros'],
};

export const bucketLabel = (b: RecurringBucket, count: number) => BUCKET_LABEL[b][count === 1 ? 0 : 1];
