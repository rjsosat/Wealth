/**
 * Traduce las tablas existentes de Supabase (solo lectura) y las tablas propias de la app
 * (wealth_*) al modelo AppData. Funciones puras: se prueban sin red.
 */
import type {
  Account, AppData, Budget, Category, CategoryGroup, Cents, Goal, ISODate, NetWorthSnapshot, Recurring, Rule, Settings, Transaction,
} from '../model';
import { addDays, monthOf, shiftMonth, todayISO } from '../lib/dates';
import { normalizeName } from '../logic/recurring';
import { isDebtKind } from '../logic/goals';

// ---------- Filas tal como llegan de PostgREST ----------
export interface TxRow {
  id: string; amount: number | string; currency: string; title: string; description: string | null;
  category_id: string | null; payment_method: string | null; date: string; type: string; confirmation: string | null;
}
export interface CategoryRow { id: string; name: string; type: string; icon: string | null; color: string | null }
export interface AccountRow { id: string; name: string; initial_balance: number | string | null; card_last_4: string | null; account_type: string | null }
export interface BudgetRow { id: string; category_id: string | null; limit_amount: number | string; currency: string; period: string | null }
export interface RuleRow { id: string; match_pattern: string; mapped_title: string; mapped_category_id: string | null }

export interface RecurringRow {
  id: string; name: string; amount_cents: number; frequency: number | null; next_date: string; category_id: string | null;
  bucket: Recurring['bucket']; active: boolean; manual: boolean; estimate: boolean; match_key: string | null;
}
export interface GoalRow {
  id: string; name: string; emoji: string; target_cents: number; saved_cents: number; target_date: string | null;
  contributions: { date: ISODate; amount: Cents }[];
}
export interface TargetRow { month: string; income_cents: number; bills_cents: number; everything_else_cents: number }
export interface SnapshotRow { date: string; assets_cents: number; debts_cents: number }

/** Tablas existentes (solo lectura). */
export interface RemoteRaw {
  transactions: TxRow[];
  categories: CategoryRow[];
  accounts: AccountRow[];
  budgets: BudgetRow[];
  rules: RuleRow[];
}

/** Tablas propias de la app (lectura y escritura). */
export interface RemoteOwned {
  settings: Settings;
  recurring: Recurring[];
  goals: Goal[];
  targets: TargetRow[];
  snapshots: NetWorthSnapshot[];
  dismissed: string[];
}

export const DEFAULT_REMOTE_SETTINGS: Settings = { currency: 'PEN', spendLimitMode: 'budget', usdRate: 3.75 };

// ---------- Conversión ----------
export const toCents = (n: number | string | null | undefined): Cents => Math.round(Number(n ?? 0) * 100);

/** Convierte a la moneda de la app. Solo USD tiene tipo de cambio por ahora. */
export function convert(cents: Cents, currency: string | null | undefined, s: Settings): Cents {
  const cur = (currency ?? s.currency).toUpperCase();
  if (cur === s.currency) return cents;
  if (cur === 'USD' && s.currency === 'PEN') return Math.round(cents * (s.usdRate ?? DEFAULT_REMOTE_SETTINGS.usdRate!));
  return cents;
}

const NEGATIVE_TYPES = new Set(['expense', 'transfer out']);
const POSITIVE_TYPES = new Set(['income', 'transfer in']);

/** Signo según el tipo: los montos en la base son positivos. */
export const signFor = (type: string): 1 | -1 => {
  const t = type.trim().toLowerCase();
  if (POSITIVE_TYPES.has(t)) return 1;
  if (NEGATIVE_TYPES.has(t)) return -1;
  return -1;
};

const limaDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Fecha local de Lima (UTC−5, sin horario de verano) para un timestamptz. */
export const toLimaDate = (ts: string): ISODate => limaDate.format(new Date(ts));

/** Texto original del banco, si la descripción lo trae como "Bank text: …". */
export function bankText(row: Pick<TxRow, 'title' | 'description'>): string {
  const m = row.description?.match(/Bank text:\s*(.+)$/i);
  return (m ? m[1].split(' · ')[0] : row.title).trim() || row.title;
}

export function mapTransaction(row: TxRow, s: Settings): Transaction {
  const sign = signFor(row.type);
  const original = sign * Math.abs(toCents(row.amount));
  const currency = (row.currency || s.currency).toUpperCase();
  const conf = (row.confirmation ?? '').toLowerCase();
  return {
    id: row.id,
    date: toLimaDate(row.date),
    name: row.title,
    originalName: bankText(row),
    amount: convert(original, currency, s),
    accountId: row.payment_method ?? '',
    categoryId: row.category_id ?? 'uncategorized',
    ignored: conf === 'hidden' ? 'everything' : 'none',
    pending: conf === 'pending' || conf === 'unconfirmed' ? true : undefined,
    ...(currency !== s.currency ? { currency, originalAmount: original } : {}),
  };
}

// ---------- Categorías ----------
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const NAME_EMOJI: [RegExp, string][] = [
  [/comida|restaur|food/, '🍔'], [/transporte|taxi|auto/, '🚗'], [/hobb/, '🎮'], [/regalo/, '🎁'], [/sueldo|salario|planilla/, '💼'],
  [/yape/, '📲'], [/viaje/, '✈️'], [/hogar|casa/, '🏠'], [/ropa/, '👕'], [/comision|banco/, '🏦'], [/celular|telefono/, '📱'],
  [/salud|medic|farmacia/, '💊'], [/inversion/, '📈'], [/tarjeta/, '💳'], [/transferencia/, '↔️'], [/salida|bar|fiesta/, '🍻'],
  [/gym|gimnasio/, '🏋️'], [/servicio|luz|agua/, '⚡'], [/educa/, '📚'], [/mascota/, '🐾'], [/super|mercado/, '🛒'],
];
const ICON_EMOJI: Record<string, string> = {
  car: '🚗', 'fast-food-outline': '🍔', 'game-controller-outline': '🎮', 'gift-outline': '🎁', 'cash-outline': '💵', 'phone-portrait-outline': '📱',
};
const PALETTE = ['#e8a33d', '#e86a4a', '#3d8be8', '#d6559b', '#a35ad6', '#2fb3a3', '#8a9a3d', '#c98a3d', '#4fb3c9', '#6a5acd'];

export function categoryEmoji(row: Pick<CategoryRow, 'name' | 'icon'>): string {
  const n = fold(row.name);
  for (const [re, e] of NAME_EMOJI) if (re.test(n)) return e;
  return (row.icon && ICON_EMOJI[row.icon]) || '🏷️';
}

/** Pagar la tarjeta mueve dinero entre cuentas: contarlo como gasto duplicaría las compras ya registradas en la tarjeta. */
export const isCardPayment = (name: string) => /pago.*tarjeta|tarjeta.*pago/.test(fold(name));

export function mapCategory(row: CategoryRow, i: number): Category {
  const t = row.type.toLowerCase();
  const group: CategoryGroup = t === 'income' ? 'income' : t === 'transfer' || isCardPayment(row.name) ? 'transfer' : 'spending';
  return {
    id: row.id, name: row.name, emoji: categoryEmoji(row), color: row.color || PALETTE[i % PALETTE.length],
    group, includeInSpending: group === 'spending',
  };
}

const UNCATEGORIZED: Category = { id: 'uncategorized', name: 'Sin categoría', emoji: '❔', color: '#8a8f98', group: 'spending', includeInSpending: true };

// ---------- Cuentas ----------
const KIND: Record<string, Account['kind']> = { debit: 'checking', credit: 'credit', savings: 'savings' };
export const accountCurrency = (name: string) => (/\bUSD\b|\$/i.test(name) ? 'USD' : null);

/** Saldo calculado = saldo inicial + movimientos de la cuenta (ya convertidos). */
export function mapAccounts(rows: AccountRow[], txns: Transaction[], s: Settings): Account[] {
  const sums = new Map<string, Cents>();
  for (const t of txns) sums.set(t.accountId, (sums.get(t.accountId) ?? 0) + t.amount);
  return rows.map((r) => ({
    id: r.id,
    name: r.card_last_4 && !r.name.includes(r.card_last_4) ? `${r.name} ·${r.card_last_4}` : r.name,
    kind: KIND[(r.account_type ?? '').toLowerCase()] ?? 'other',
    balance: convert(toCents(r.initial_balance), accountCurrency(r.name) ?? s.currency, s) + (sums.get(r.id) ?? 0),
    includeInNetWorth: true,
  }));
}

// ---------- Presupuestos ----------
/** Límites mensuales por categoría (tabla existente) + metas de ingreso/facturas del mes (tabla propia). */
export function mapBudgets(rows: BudgetRow[], targets: TargetRow[], months: string[], s: Settings): Budget[] {
  const items = rows
    .filter((r) => r.category_id && (r.period ?? 'monthly').toLowerCase() === 'monthly')
    .map((r) => ({ categoryId: r.category_id!, amount: convert(toCents(r.limit_amount), r.currency, s) }));
  const sortedTargets = [...targets].sort((a, b) => a.month.localeCompare(b.month));
  return months.map((month) => {
    // El objetivo vigente es el del mes, o el último definido antes.
    const t = [...sortedTargets].reverse().find((x) => x.month <= month);
    return { month, income: t?.income_cents ?? 0, bills: t?.bills_cents ?? 0, everythingElse: t?.everything_else_cents ?? 0, items };
  });
}

export const mapRule = (r: RuleRow, i: number): Rule => ({
  id: r.id, priority: i + 1, enabled: true,
  match: { nameContains: r.match_pattern },
  actions: { rename: r.mapped_title || undefined, categoryId: r.mapped_category_id ?? undefined },
});

// ---------- Historial de patrimonio ----------
/**
 * Serie semanal derivada de los movimientos (saldo de cada cuenta al cierre de cada semana),
 * completada con los snapshots guardados, que tienen prioridad en su fecha.
 */
export function deriveNetWorthHistory(accounts: Account[], txns: Transaction[], stored: NetWorthSnapshot[], today: ISODate, weeks = 26): NetWorthSnapshot[] {
  const kinds = new Map(accounts.map((a) => [a.id, a.kind]));
  const balances = new Map(accounts.map((a) => [a.id, a.balance]));
  const sorted = [...txns].sort((a, b) => b.date.localeCompare(a.date));
  const out: NetWorthSnapshot[] = [];
  let i = 0;
  for (let w = 0; w <= weeks; w++) {
    const date = addDays(today, -7 * w);
    // Revierte los movimientos posteriores a `date` para obtener el saldo en esa fecha.
    while (i < sorted.length && sorted[i].date > date) {
      const t = sorted[i++];
      if (balances.has(t.accountId)) balances.set(t.accountId, balances.get(t.accountId)! - t.amount);
    }
    let assets = 0;
    let debts = 0;
    for (const [id, bal] of balances) {
      const k = kinds.get(id)!;
      if (isDebtKind(k)) debts += Math.max(0, -bal); else assets += bal;
    }
    out.push({ date, assets, debts });
  }
  const byDate = new Map(out.map((s) => [s.date, s]));
  for (const s of stored) byDate.set(s.date, s);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- Composición ----------
export const matchKeyOf = (t: Pick<Transaction, 'originalName' | 'name' | 'amount'>) =>
  `${normalizeName(t.originalName || t.name)}|${t.amount < 0 ? '-' : '+'}`;

export function composeAppData(raw: RemoteRaw, owned: RemoteOwned, today: ISODate = todayISO()): AppData {
  const s = { ...DEFAULT_REMOTE_SETTINGS, ...owned.settings };
  const recByKey = new Map(owned.recurring.filter((r) => r.matchKey).map((r) => [r.matchKey!, r.id]));
  const transactions = raw.transactions
    .map((row) => mapTransaction(row, s))
    .map((t) => {
      const recurringId = recByKey.get(matchKeyOf(t));
      return recurringId ? { ...t, recurringId } : t;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const categories = [...raw.categories.map(mapCategory), UNCATEGORIZED];
  const accounts = mapAccounts(raw.accounts, transactions, s);
  const first = transactions.length ? monthOf(transactions[transactions.length - 1].date) : monthOf(today);
  const months: string[] = [];
  for (let m = first; m <= shiftMonth(monthOf(today), 1); m = shiftMonth(m, 1)) months.push(m);
  return {
    version: 1,
    accounts,
    categories,
    transactions,
    recurring: owned.recurring,
    budgets: mapBudgets(raw.budgets, owned.targets, months, s),
    rules: raw.rules.map(mapRule),
    goals: owned.goals,
    snapshots: deriveNetWorthHistory(accounts, transactions, owned.snapshots, today),
    settings: s,
    dismissedRecurring: owned.dismissed,
  };
}

// ---------- Filas propias ↔ modelo ----------
export const recurringFromRow = (r: RecurringRow): Recurring => ({
  id: r.id, name: r.name, amount: Number(r.amount_cents), frequency: r.frequency as Recurring['frequency'], nextDate: r.next_date,
  categoryId: r.category_id ?? 'uncategorized', bucket: r.bucket, active: r.active, manual: r.manual, estimate: r.estimate,
  matchKey: r.match_key ?? undefined,
});
export const recurringToRow = (r: Recurring, knownCategories: Set<string>) => ({
  id: r.id, name: r.name, amount_cents: r.amount, frequency: r.frequency, next_date: r.nextDate,
  category_id: knownCategories.has(r.categoryId) ? r.categoryId : null,
  bucket: r.bucket, active: r.active, manual: r.manual, estimate: r.estimate, match_key: r.matchKey ?? null,
});
export const goalFromRow = (g: GoalRow): Goal => ({
  id: g.id, name: g.name, emoji: g.emoji, target: Number(g.target_cents), saved: Number(g.saved_cents),
  targetDate: g.target_date ?? undefined, contributions: g.contributions ?? [],
});
export const goalToRow = (g: Goal) => ({
  id: g.id, name: g.name, emoji: g.emoji, target_cents: g.target, saved_cents: g.saved, target_date: g.targetDate ?? null, contributions: g.contributions,
});
export const snapshotFromRow = (s: SnapshotRow): NetWorthSnapshot => ({ date: s.date, assets: Number(s.assets_cents), debts: Number(s.debts_cents) });
