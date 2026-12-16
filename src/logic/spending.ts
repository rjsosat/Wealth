import type { AppData, Category, Cents, ISODate, Transaction } from '../model';
import { inRange } from '../lib/dates';

export type IgnoreScope = 'budget' | 'everything';
export type Range = { gte: ISODate; lt: ISODate };

/** R3: 'budget' excluye todo lo ignorado; 'everything' solo lo ignorado de todo. */
export const isExcluded = (t: Transaction, scope: IgnoreScope): boolean =>
  scope === 'budget' ? t.ignored !== 'none' : t.ignored === 'everything';

export const categoryIndex = (cats: Category[]) => new Map(cats.map((c) => [c.id, c]));

/** Movimientos de gasto (monto < 0 en categoría que cuenta como gasto). */
export function spendTxns(data: AppData, range: Range, scope: IgnoreScope = 'everything'): Transaction[] {
  const cats = categoryIndex(data.categories);
  return data.transactions.filter((t) => {
    if (t.amount >= 0 || !inRange(t.date, range) || isExcluded(t, scope)) return false;
    const c = cats.get(t.categoryId);
    return c ? c.includeInSpending : true;
  });
}

export const totalSpend = (txns: Transaction[]): Cents => -txns.reduce((a, t) => a + t.amount, 0);

export function totalIncome(data: AppData, range: Range, scope: IgnoreScope = 'everything'): Cents {
  const cats = categoryIndex(data.categories);
  return data.transactions
    .filter((t) => t.amount > 0 && inRange(t.date, range) && !isExcluded(t, scope) && cats.get(t.categoryId)?.group === 'income')
    .reduce((a, t) => a + t.amount, 0);
}

export interface CategorySpend {
  category: Category;
  amount: Cents; // positivo
  count: number;
}

const UNCATEGORIZED: Category = {
  id: 'uncategorized', name: 'Sin categoría', emoji: '❔', color: '#8a8f98', group: 'spending', includeInSpending: true,
};

/** Agrupa gasto por categoría; orden descendente por monto y, en empate, por nombre (spec §5.3). */
export function spendByCategory(txns: Transaction[], categories: Category[]): CategorySpend[] {
  const cats = categoryIndex(categories);
  const acc = new Map<string, CategorySpend>();
  for (const t of txns) {
    const category = cats.get(t.categoryId) ?? UNCATEGORIZED;
    const row = acc.get(category.id) ?? { category, amount: 0, count: 0 };
    row.amount += -t.amount;
    row.count += 1;
    acc.set(category.id, row);
  }
  return [...acc.values()].sort((a, b) =>
    b.amount === a.amount ? a.category.name.localeCompare(b.category.name, 'es') : b.amount - a.amount,
  );
}

export interface TopCategory extends CategorySpend {
  pct: number;
}

/** Top N con % redondeado sobre el total (0 si el total es 0). */
export function topCategories(rows: CategorySpend[], n = 3): TopCategory[] {
  const total = rows.reduce((a, r) => a + r.amount, 0);
  return rows.slice(0, n).map((r) => ({ ...r, pct: total > 0 ? Math.round((r.amount / total) * 100) : 0 }));
}
