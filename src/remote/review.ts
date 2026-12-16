/** Sugerencias que el usuario aprueba una a una: categorías, duplicados y transferencias. */
import { normalizeName } from '../logic/recurring';
import { isIncoming, isTransferType } from './ledger';
import type { RuleRow, TxRow } from './mapping';

export interface ReviewRow extends TxRow { accountId: string; cardPayment: boolean }

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// ---------- Categorías ----------
export const needsCategory = (r: ReviewRow, known: Set<string>) =>
  !isTransferType(r.type) && r.confirmation?.toLowerCase() !== 'hidden'
  && (r.confirmation?.toLowerCase() === 'pending' || !r.category_id || !known.has(r.category_id));

export interface CategorySuggestion { categoryId: string; title?: string; reason: 'rule' | 'history' }

/** Primero las reglas propias; luego la categoría que el usuario usa casi siempre para ese comercio. */
export function categorySuggester(rows: ReviewRow[], rules: RuleRow[], known: Set<string>) {
  const history = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (needsCategory(r, known) || isTransferType(r.type) || r.cardPayment || !r.category_id) continue;
    const key = `${normalizeName(r.title)}|${isIncoming(r.type)}`;
    const counts = history.get(key) ?? new Map<string, number>();
    counts.set(r.category_id, (counts.get(r.category_id) ?? 0) + 1);
    history.set(key, counts);
  }
  return (r: ReviewRow): CategorySuggestion | null => {
    const text = fold(`${r.title} ${r.description ?? ''}`);
    const rule = rules.find((x) => x.mapped_category_id && known.has(x.mapped_category_id) && x.match_pattern.trim() && text.includes(fold(x.match_pattern)));
    if (rule) return { categoryId: rule.mapped_category_id!, title: rule.mapped_title || undefined, reason: 'rule' };
    const name = normalizeName(r.title);
    if (!name) return null;
    const suffix = `|${isIncoming(r.type)}`;
    let counts = history.get(name + suffix);
    if (!counts && name.length >= 6) {
      const similar = [...history.keys()].filter((k) => {
        if (!k.endsWith(suffix)) return false;
        const other = k.slice(0, -suffix.length);
        return other.length >= 6 && (other.startsWith(name) || name.startsWith(other));
      });
      if (similar.length === 1) counts = history.get(similar[0]);
    }
    if (!counts) return null;
    const total = [...counts.values()].reduce((a, b) => a + b, 0);
    const [best, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    // Comercios ambiguos (p. ej. una pasarela de pago) no se adivinan.
    return n / total >= 0.7 ? { categoryId: best, reason: 'history' } : null;
  };
}

// ---------- Duplicados ----------
type Source = 'manual' | 'statement' | 'alert';
export const sourceOf = (ref: string | null | undefined): Source =>
  !ref || ref.startsWith('wealth') ? 'manual' : /^\d/.test(ref) ? 'alert' : 'statement';

export const pairKey = (a: string, b: string) => [a, b].sort().join('|');

function similarNames(a: string, b: string): boolean {
  const x = normalizeName(a).replace(/ /g, '');
  const y = normalizeName(b).replace(/ /g, '');
  if (!x || !y) return false;
  return x === y || (x.length >= 4 && y.length >= 4 && x.slice(0, 4) === y.slice(0, 4));
}

export interface DuplicatePair<T> { key: string; keep: T; extra: T; strong: boolean }

const HOURS = 3_600_000;

/**
 * Un mismo estado de cuenta no se repite a sí mismo: dos Yapes iguales el mismo día son reales.
 * Solo se sospecha de filas llegadas por vías distintas, o de dos avisos del mismo comercio.
 */
export function findDuplicates<T extends ReviewRow>(rows: T[], dismissed: Set<string>): DuplicatePair<T>[] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    if (isTransferType(r.type) || !r.accountId) continue;
    const k = [r.accountId, r.currency, Math.round(Number(r.amount) * 100), isIncoming(r.type), r.cardPayment].join('|');
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const out: DuplicatePair<T>[] = [];
  const taken = new Set<string>();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i], list[j]];
        const gap = Date.parse(b.date) - Date.parse(a.date);
        if (gap > 36 * HOURS) break;
        const [sa, sb] = [sourceOf(a.bank_ref), sourceOf(b.bank_ref)];
        if (sa === 'statement' && sb === 'statement') continue;
        const alike = similarNames(a.title, b.title) || similarNames(a.description ?? '', b.title) || similarNames(a.title, b.description ?? '');
        if (sa === sb && (!alike || gap > 6 * HOURS)) continue;
        if (!alike && Number(a.amount) < 5) continue;
        const key = pairKey(a.id, b.id);
        if (dismissed.has(key) || taken.has(a.id) || taken.has(b.id)) continue;
        const keep = quality(b) > quality(a) ? b : a;
        const extra = keep === a ? b : a;
        taken.add(extra.id);
        out.push({ key, keep, extra, strong: alike });
      }
    }
  }
  return out.sort((x, y) => Number(y.strong) - Number(x.strong) || Date.parse(y.keep.date) - Date.parse(x.keep.date));
}

const quality = (r: ReviewRow) =>
  (r.confirmation === 'Confirmed' ? 2 : 0) + (r.category_id && r.category_id !== 'uncategorized' ? 2 : 0) + (sourceOf(r.bank_ref) === 'manual' ? 0 : 1);

// ---------- Transferencias propias ----------
export interface TransferPair<T> { key: string; out: T; in: T }

/** Sale de una cuenta y entra lo mismo en otra en 48 h: probablemente no es gasto ni ingreso. */
export function findTransfers<T extends ReviewRow>(rows: T[], dismissed: Set<string>): TransferPair<T>[] {
  const open = rows.filter((r) => !isTransferType(r.type) && !r.cardPayment && r.accountId && Number(r.amount) >= 10);
  const incomes = open.filter((r) => isIncoming(r.type));
  const used = new Set<string>();
  const pairs: TransferPair<T>[] = [];
  for (const inc of incomes) {
    const match = open
      .filter((o) => !isIncoming(o.type) && !used.has(o.id) && o.accountId !== inc.accountId && o.currency === inc.currency
        && Number(o.amount) === Number(inc.amount) && Math.abs(Date.parse(o.date) - Date.parse(inc.date)) <= 48 * HOURS
        && !dismissed.has(pairKey(o.id, inc.id)))
      .sort((x, y) => Math.abs(Date.parse(x.date) - Date.parse(inc.date)) - Math.abs(Date.parse(y.date) - Date.parse(inc.date)))[0];
    if (match) { used.add(match.id); pairs.push({ key: pairKey(match.id, inc.id), out: match, in: inc }); }
  }
  return pairs;
}
