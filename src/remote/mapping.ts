/**
 * Traduce las tablas existentes de Supabase (solo lectura) y las tablas propias de la app
 * (wealth_*) al modelo AppData. Funciones puras: se prueban sin red.
 */
import type {
  AppData, Budget, Category, CategoryGroup, Cents, Goal, ISODate, Recurring, Rule, Settings, Transaction,
} from '../model';
import { monthOf, shiftMonth, todayISO } from '../lib/dates';
import { normalizeName } from '../logic/recurring';
import type { Investment } from '../logic/investments';
import {
  accountsIn, bookHistory, buildBooks, isIncoming, isTransferType, ledgerAccounts, legsOf, resolveAccount, toAccounts,
  type AccountSettingsRow, type BalanceRow, type HoldingRow, type InvestmentDayRow, type LedgerAccount,
} from './ledger';
import type { ReviewRow } from './review';

// ---------- Filas tal como llegan de PostgREST ----------
export interface TxRow {
  id: string; amount: number | string; currency: string; title: string; description: string | null;
  category_id: string | null; payment_method: string | null; date: string; type: string; confirmation: string | null;
  bank_ref?: string | null;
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
  dismissed: string[];
  accountSettings?: AccountSettingsRow[];
  balances?: BalanceRow[];
  investmentDays?: InvestmentDayRow[];
  holdings?: HoldingRow[];
  dismissedPairs?: string[];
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

/** Signo según el tipo: los montos en la base son positivos. */
export const signFor = (type: string): 1 | -1 => (isIncoming(type) ? 1 : -1);

const limaDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' });
/** Fecha local de Lima (UTC−5, sin horario de verano) para un timestamptz. */
export const toLimaDate = (ts: string): ISODate => limaDate.format(new Date(ts));

/** Texto original del banco, si la descripción lo trae como "Bank text: …". */
export function bankText(row: Pick<TxRow, 'title' | 'description'>): string {
  const m = row.description?.match(/Bank text:\s*(.+)$/i);
  return (m ? m[1].split(' · ')[0] : row.title).trim() || row.title;
}

export function mapTransaction(row: TxRow, s: Settings, accountId = row.payment_method ?? ''): Transaction {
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
    accountId,
    categoryId: row.category_id ?? 'uncategorized',
    ignored: conf === 'hidden' || isTransferType(row.type) ? 'everything' : 'none',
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

// ---------- Composición ----------
export const matchKeyOf = (t: Pick<Transaction, 'originalName' | 'name' | 'amount'>) =>
  `${normalizeName(t.originalName || t.name)}|${t.amount < 0 ? '-' : '+'}`;

/** Filas con su cuenta ya identificada, listas para editar y revisar. */
export function resolveRows(raw: RemoteRaw, owned: RemoteOwned): { rows: ReviewRow[]; accounts: LedgerAccount[] } {
  const accounts = ledgerAccounts(raw.accounts, owned.accountSettings ?? [], owned.settings.currency ?? 'PEN');
  const cardCategories = new Set(raw.categories.filter((c) => isCardPayment(c.name)).map((c) => c.id));
  const rows = raw.transactions.map((r) => {
    const cardPayment = !!r.category_id && cardCategories.has(r.category_id);
    return { ...r, cardPayment, accountId: resolveAccount(r, accounts, cardPayment)?.id ?? '' };
  });
  return { rows, accounts };
}

const num = (n: number | string | null) => (n == null ? null : Number(n));

/** Historial ascendente y las posiciones del último día guardado de cada cuenta. */
export function mapInvestments(days: InvestmentDayRow[], holdings: HoldingRow[], balances: BalanceRow[] = []): Record<string, Investment> {
  const out: Record<string, Investment> = {};
  const of = (id: string) => (out[id] ??= { days: [], holdings: [] });
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    of(d.account_id).days.push({ date: d.date, value: Number(d.value), flow: Number(d.net_flow), cash: num(d.cash) ?? undefined });
  }
  // Un saldo guardado después del cierre (p. ej. la rutina nocturna) también vale como valor del día.
  // Pasada la medianoche corresponde al día que acaba de terminar.
  const captured = new Map(days.map((d) => [`${d.account_id}|${d.date}`, Date.parse(d.captured_at)]));
  for (const b of [...balances].sort((x, y) => x.balance_at.localeCompare(y.balance_at))) {
    const inv = out[b.account_id];
    if (!inv) continue;
    const at = Date.parse(b.balance_at);
    const date = toLimaDate(new Date(at - 3 * 3_600_000).toISOString());
    if (date < inv.days[0].date || at <= (captured.get(`${b.account_id}|${date}`) ?? 0)) continue;
    const value = Number(b.balance_cents) / 100;
    const same = inv.days.find((d) => d.date === date);
    if (same) same.value = value;
    else inv.days.push({ date, value, flow: 0, cash: inv.days[inv.days.length - 1].cash });
    inv.days.sort((x, y) => x.date.localeCompare(y.date));
  }
  const latest = new Map<string, string>();
  for (const h of holdings) if (h.date > (latest.get(h.account_id) ?? '')) latest.set(h.account_id, h.date);
  for (const h of holdings) {
    if (h.date !== latest.get(h.account_id)) continue;
    const inv = of(h.account_id);
    inv.holdingsDate = h.date;
    inv.holdings.push({ symbol: h.symbol, name: h.name ?? h.symbol, quantity: Number(h.quantity), price: num(h.price), value: Number(h.value), cost: num(h.cost) });
  }
  for (const inv of Object.values(out)) inv.holdings.sort((a, b) => b.value - a.value);
  return out;
}

export const mentionedAccounts = (r: TxRow, accounts: LedgerAccount[]) => accountsIn(`${r.description ?? ''} ${r.title}`, accounts);

export function composeAppData(raw: RemoteRaw, owned: RemoteOwned, today: ISODate = todayISO()): AppData {
  const s = { ...DEFAULT_REMOTE_SETTINGS, ...owned.settings };
  const recByKey = new Map(owned.recurring.filter((r) => r.matchKey).map((r) => [r.matchKey!, r.id]));
  const { rows, accounts: ledger } = resolveRows(raw, { ...owned, settings: s });
  const books = buildBooks(ledger, rows.flatMap((r) => legsOf(r, ledger, r.cardPayment)), owned.balances ?? [], s, owned.investmentDays);
  const transactions = rows
    .map((row) => mapTransaction(row, s, row.accountId))
    .map((t) => {
      const recurringId = recByKey.get(matchKeyOf(t));
      return recurringId ? { ...t, recurringId } : t;
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const categories = [...raw.categories.map(mapCategory), UNCATEGORIZED];
  const accounts = toAccounts(books, s);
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
    snapshots: bookHistory(books, s, today),
    settings: s,
    dismissedRecurring: owned.dismissed,
    investments: mapInvestments(owned.investmentDays ?? [], owned.holdings ?? [], owned.balances),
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
