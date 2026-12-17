import type { SupabaseClient } from '@supabase/supabase-js';
import type { Budget, Goal, Recurring, Settings } from '../model';
import type { AccountSettingsRow, BalanceRow, HoldingRow, InvestmentDayRow } from './ledger';
import {
  DEFAULT_REMOTE_SETTINGS, goalFromRow, goalToRow, recurringFromRow, recurringToRow,
  type AccountRow, type BudgetRow, type CategoryRow, type GoalRow, type RecurringRow, type RemoteOwned, type RemoteRaw,
  type RuleRow, type TargetRow, type TxRow,
} from './mapping';

const PAGE = 1000;

/** PostgREST limita cada respuesta; pide páginas hasta agotar la tabla. `order` debe ser único entre filas para no repetir ni saltar. */
async function fetchAll<T>(db: SupabaseClient, table: string, columns: string, order: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = db.from(table).select(columns);
    for (const column of order.split(',')) query = query.order(column, { ascending: true });
    const { data, error } = await query.range(from, from + PAGE - 1);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGE) return out;
  }
}

/** Posiciones recientes: basta con las últimas fotos, no con todo el historial. */
async function fetchHoldings(db: SupabaseClient): Promise<HoldingRow[]> {
  const { data, error } = await db.from('wealth_investment_holdings').select('account_id,date,symbol,name,quantity,price,value,cost')
    .order('date', { ascending: false }).limit(500);
  if (error) throw new Error(`wealth_investment_holdings: ${error.message}`);
  return (data ?? []) as HoldingRow[];
}

export async function loadRemote(db: SupabaseClient): Promise<{ raw: RemoteRaw; owned: RemoteOwned }> {
  const [transactions, categories, accounts, budgets, rules, settings, recurring, goals, targets, dismissed, accountSettings, balances, dismissedPairs, investmentDays, holdings] = await Promise.all([
    fetchAll<TxRow>(db, 'transactions', 'id,amount,currency,title,description,category_id,payment_method,date,type,confirmation,bank_ref', 'id'),
    fetchAll<CategoryRow>(db, 'categories', 'id,name,type,icon,color', 'name'),
    fetchAll<AccountRow>(db, 'accounts', 'id,name,initial_balance,card_last_4,account_type', 'name'),
    fetchAll<BudgetRow>(db, 'budgets', 'id,category_id,limit_amount,currency,period', 'id'),
    fetchAll<RuleRow>(db, 'categorization_rules', 'id,match_pattern,mapped_title,mapped_category_id', 'id'),
    fetchAll<{ data: Partial<Settings> }>(db, 'wealth_settings', 'data', 'user_id'),
    fetchAll<RecurringRow>(db, 'wealth_recurring', '*', 'created_at'),
    fetchAll<GoalRow>(db, 'wealth_goals', '*', 'created_at'),
    fetchAll<TargetRow>(db, 'wealth_budget_targets', 'month,income_cents,bills_cents,everything_else_cents', 'month'),
    fetchAll<{ match_key: string }>(db, 'wealth_dismissed_recurring', 'match_key', 'match_key'),
    fetchAll<AccountSettingsRow>(db, 'wealth_account_settings', 'account_id,currency,include_in_net_worth,aliases,kind,subtype,annual_rate,credit_limit_cents,closing_day,payment_day,monthly_payment_cents', 'account_id'),
    fetchAll<BalanceRow>(db, 'wealth_account_balances', 'account_id,balance_at,balance_cents', 'balance_at,account_id'),
    fetchAll<{ pair_key: string }>(db, 'wealth_dismissed_duplicates', 'pair_key', 'pair_key'),
    fetchAll<InvestmentDayRow>(db, 'wealth_investment_days', 'account_id,date,value,cash,net_flow,captured_at', 'date,account_id'),
    fetchHoldings(db),
  ]);
  return {
    raw: { transactions, categories, accounts, budgets, rules },
    owned: {
      settings: { ...DEFAULT_REMOTE_SETTINGS, ...(settings[0]?.data ?? {}) },
      recurring: recurring.map(recurringFromRow),
      goals: goals.map(goalFromRow),
      targets: targets.map((t) => ({ ...t, income_cents: Number(t.income_cents), bills_cents: Number(t.bills_cents), everything_else_cents: Number(t.everything_else_cents) })),
      dismissed: dismissed.map((d) => d.match_key),
      accountSettings,
      balances,
      investmentDays,
      holdings,
      dismissedPairs: dismissedPairs.map((d) => d.pair_key),
    },
  };
}

const check = ({ error }: { error: { message: string } | null }) => { if (error) throw new Error(error.message); };

/** Escrituras en las tablas propias de la app (wealth_*). Los movimientos se editan en editing.ts. */
export const writes = (db: SupabaseClient) => ({
  saveSettings: async (s: Settings) => check(await db.from('wealth_settings').upsert({ data: s, updated_at: new Date().toISOString() })),
  upsertRecurring: async (rs: Recurring[], categoryIds: Set<string>) =>
    check(await db.from('wealth_recurring').upsert(rs.map((r) => recurringToRow(r, categoryIds)))),
  deleteRecurring: async (id: string) => check(await db.from('wealth_recurring').delete().eq('id', id)),
  dismiss: async (matchKey: string) => check(await db.from('wealth_dismissed_recurring').upsert({ match_key: matchKey })),
  upsertGoal: async (g: Goal) => check(await db.from('wealth_goals').upsert(goalToRow(g))),
  deleteGoal: async (id: string) => check(await db.from('wealth_goals').delete().eq('id', id)),
  saveTargets: async (b: Budget) => check(await db.from('wealth_budget_targets').upsert({
    month: b.month, income_cents: b.income, bills_cents: b.bills, everything_else_cents: b.everythingElse,
  })),
});
