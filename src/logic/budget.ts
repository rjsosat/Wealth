import type { AppData, Budget, Cents, MonthKey } from '../model';
import { monthRange, shiftMonth } from '../lib/dates';
import { categoryIndex, spendTxns, totalIncome } from './spending';

/** Σ ítems + facturas + todo lo demás (spec §5.1). */
export const plannedTotal = (b: Budget): Cents =>
  b.items.reduce((a, i) => a + i.amount, 0) + b.bills + b.everythingElse;

/** El ahorro es el residuo: ingreso − planificado. */
export const savingsTarget = (b: Budget): Cents => b.income - plannedTotal(b);

export const budgetFor = (data: AppData, month: MonthKey): Budget | undefined =>
  data.budgets.find((b) => b.month === month);

export const emptyBudget = (month: MonthKey): Budget => ({ month, income: 0, bills: 0, everythingElse: 0, items: [] });

export interface BudgetLine {
  categoryId: string | null;
  budgeted: Cents;
  spent: Cents;
}

export interface BudgetProgress {
  budget: Budget;
  items: BudgetLine[];
  bills: BudgetLine;
  everythingElse: BudgetLine;
  incomeActual: Cents;
  planned: Cents;
  savings: Cents;
  spentTotal: Cents;
}

export function budgetProgress(data: AppData, budget: Budget): BudgetProgress {
  const range = monthRange(budget.month);
  const txns = spendTxns(data, range, 'budget');
  const cats = categoryIndex(data.categories);
  const itemIds = new Set(budget.items.map((i) => i.categoryId));
  const byCat = new Map<string, Cents>();
  let bills = 0;
  let rest = 0;
  for (const t of txns) {
    const spent = -t.amount;
    if (itemIds.has(t.categoryId)) byCat.set(t.categoryId, (byCat.get(t.categoryId) ?? 0) + spent);
    else if (cats.get(t.categoryId)?.group === 'bills') bills += spent;
    else rest += spent;
  }
  const items = budget.items.map((i) => ({ categoryId: i.categoryId, budgeted: i.amount, spent: byCat.get(i.categoryId) ?? 0 }));
  return {
    budget,
    items,
    bills: { categoryId: null, budgeted: budget.bills, spent: bills },
    everythingElse: { categoryId: null, budgeted: budget.everythingElse, spent: rest },
    incomeActual: totalIncome(data, range, 'budget'),
    planned: plannedTotal(budget),
    savings: savingsTarget(budget),
    spentTotal: items.reduce((a, i) => a + i.spent, 0) + bills + rest,
  };
}

/** Promedio de gasto de la categoría en los 3 meses previos, redondeado a 10 unidades. */
export function suggestAmount(data: AppData, categoryId: string, month: MonthKey): Cents {
  let total = 0;
  for (let k = 1; k <= 3; k++) {
    total += spendTxns(data, monthRange(shiftMonth(month, -k)), 'budget')
      .filter((t) => t.categoryId === categoryId)
      .reduce((a, t) => a - t.amount, 0);
  }
  return Math.round(total / 3 / 1000) * 1000;
}

/** Ingreso promedio de los 3 meses previos (sirve como respaldo del límite de gasto). */
export function averageIncome(data: AppData, month: MonthKey): Cents {
  let total = 0;
  for (let k = 1; k <= 3; k++) total += totalIncome(data, monthRange(shiftMonth(month, -k)), 'budget');
  return Math.round(total / 3);
}
