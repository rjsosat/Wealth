import type { Investment } from './logic/investments';

/** Montos siempre en centavos enteros (spec R1). Gasto < 0, ingreso > 0 (R2). */
export type Cents = number;
/** 'YYYY-MM-DD' en hora local. */
export type ISODate = string;
/** 'YYYY-MM'. */
export type MonthKey = string;

export type AccountKind = 'checking' | 'savings' | 'credit' | 'loan' | 'investment' | 'property' | 'cash' | 'other';
export type IgnoreMode = 'none' | 'budget' | 'everything';
export type CategoryGroup = 'spending' | 'income' | 'bills' | 'transfer';
export type Frequency = 1 | 2 | 4 | 6 | 12 | 24 | 26 | 52 | null;
export type RecurringBucket = 'bill' | 'subscription' | 'income' | 'transfer' | 'other';
export type SpendLimitMode = 'budget' | 'income' | 'custom';

export type AccountSubtype = 'high_yield' | 'mortgage' | 'vehicle' | 'personal';

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  balance: Cents;
  includeInNetWorth: boolean;
  /** Moneda propia de la cuenta y saldo en ella (balance ya está en la moneda de la app). */
  currency?: string;
  nativeBalance?: Cents;
  /** true mientras el usuario no haya confirmado el saldo real. */
  estimated?: boolean;
  /** Día del último saldo real confirmado. */
  balanceDate?: ISODate;
  subtype?: AccountSubtype;
  /** Tasa efectiva anual en %. */
  annualRate?: number;
  creditLimit?: Cents;
  closingDay?: number;
  paymentDay?: number;
  monthlyPayment?: Cents;
}

export interface Category {
  id: string;
  name: string;
  emoji: string;
  color: string;
  group: CategoryGroup;
  includeInSpending: boolean;
}

export interface Transaction {
  id: string;
  date: ISODate;
  name: string;
  originalName: string;
  amount: Cents;
  accountId: string;
  categoryId: string;
  note?: string;
  ignored: IgnoreMode;
  recurringId?: string;
  splitParentId?: string;
  pending?: boolean;
  ruleIds?: string[];
  /** Moneda original cuando difiere de la moneda de la app (el monto ya está convertido). */
  currency?: string;
  /** Monto en la moneda original, en centavos y con signo. */
  originalAmount?: Cents;
}

export interface Recurring {
  id: string;
  name: string;
  amount: Cents;
  frequency: Frequency;
  nextDate: ISODate;
  categoryId: string;
  bucket: RecurringBucket;
  active: boolean;
  manual: boolean;
  estimate: boolean;
  /** Clave de agrupación usada por la detección, para vincular movimientos. */
  matchKey?: string;
}

export interface BudgetItem {
  categoryId: string;
  amount: Cents;
}

export interface Budget {
  month: MonthKey;
  income: Cents;
  bills: Cents;
  everythingElse: Cents;
  items: BudgetItem[];
}

export interface RuleMatch {
  nameContains?: string;
  nameIs?: string;
  amountMin?: Cents;
  amountMax?: Cents;
  accountIds?: string[];
}

export interface RuleActions {
  categoryId?: string;
  rename?: string;
  ignored?: 'budget' | 'everything';
}

export interface Rule {
  id: string;
  priority: number;
  enabled: boolean;
  match: RuleMatch;
  actions: RuleActions;
}

export interface Contribution {
  date: ISODate;
  amount: Cents;
}

export interface Goal {
  id: string;
  name: string;
  emoji: string;
  target: Cents;
  saved: Cents;
  targetDate?: ISODate;
  contributions: Contribution[];
}

export interface NetWorthSnapshot {
  date: ISODate;
  assets: Cents;
  debts: Cents;
}

export interface Settings {
  currency: string;
  spendLimitMode: SpendLimitMode;
  customLimit?: Cents;
  /** Soles por dólar para convertir movimientos en USD (fijo por ahora). */
  usdRate?: number;
}

export interface AppData {
  version: 1;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  recurring: Recurring[];
  budgets: Budget[];
  rules: Rule[];
  goals: Goal[];
  snapshots: NetWorthSnapshot[];
  settings: Settings;
  /** matchKeys de recurrentes sugeridos que el usuario descartó (spec §5.6 paso 7). */
  dismissedRecurring: string[];
  /** Historial y posiciones por cuenta de inversión (solo modo remoto). */
  investments?: Record<string, Investment>;
}

export const uid = (): string =>
  (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
