/**
 * Libro contable sobre las filas de Supabase: a qué cuenta pertenece cada fila,
 * cuánto mueve en cada cuenta y qué saldo resulta. Funciones puras.
 */
import type { Account, AccountSubtype, Cents, ISODate, NetWorthSnapshot, Settings } from '../model';
import { addDays } from '../lib/dates';
import { isDebtKind } from '../logic/goals';
import type { AccountRow, TxRow } from './mapping';

export interface AccountSettingsRow { account_id: string; currency: string | null; include_in_net_worth: boolean; aliases: string[];
  kind?: Account['kind'] | null; subtype?: AccountSubtype | null; annual_rate?: number | string | null; credit_limit_cents?: number | null;
  closing_day?: number | null; payment_day?: number | null; monthly_payment_cents?: number | null;
}
export interface InvestmentDayRow { account_id: string; date: ISODate; value: number | string; cash: number | string | null; net_flow: number | string; captured_at: string }
export interface HoldingRow { account_id: string; date: ISODate; symbol: string; name: string | null; quantity: number | string; price: number | string | null; value: number | string; cost: number | string | null }
export type AccountDetails = Pick<Account, 'subtype' | 'annualRate' | 'creditLimit' | 'closingDay' | 'paymentDay' | 'monthlyPayment'>;
export interface BalanceRow { account_id: string; balance_at: string; balance_cents: number }

export interface LedgerAccount {
  id: string;
  name: string;
  kind: Account['kind'];
  currency: string;
  initial: Cents;
  include: boolean;
  /** Últimos dígitos (tarjeta o cuenta) que el banco usa para nombrarla. */
  aliases: string[];
  details: AccountDetails;
}

export interface Leg { accountId: string; at: number; amount: Cents; currency: string }

const KIND: Record<string, Account['kind']> = {
  debit: 'checking', credit: 'credit', savings: 'savings', investment: 'investment', loan: 'loan', property: 'property', cash: 'cash', other: 'other',
};
export const ACCOUNT_TYPE: Record<Account['kind'], string> = {
  checking: 'Debit', credit: 'Credit', savings: 'Savings', investment: 'Investment', loan: 'Loan', property: 'Property', cash: 'Cash', other: 'Other',
};

const cents = (n: number | string | null | undefined): Cents => Math.round(Number(n ?? 0) * 100);

export function ledgerAccounts(rows: AccountRow[], settings: AccountSettingsRow[], appCurrency: string): LedgerAccount[] {
  const byId = new Map(settings.map((s) => [s.account_id, s]));
  return rows.map((r) => {
    const s = byId.get(r.id);
    return {
      id: r.id,
      name: r.name,
      // El tipo elegido en Wealth manda; la tabla accounts no se modifica.
      kind: s?.kind ?? KIND[(r.account_type ?? '').toLowerCase()] ?? 'other',
      currency: s?.currency ?? (/\bUSD\b|\$/i.test(r.name) ? 'USD' : appCurrency),
      initial: cents(r.initial_balance),
      include: s?.include_in_net_worth ?? true,
      aliases: [...(r.card_last_4 ? [r.card_last_4] : []), ...(s?.aliases ?? [])].filter(Boolean),
      details: {
        subtype: s?.subtype ?? undefined, annualRate: s?.annual_rate == null ? undefined : Number(s.annual_rate),
        creditLimit: s?.credit_limit_cents ?? undefined, closingDay: s?.closing_day ?? undefined, paymentDay: s?.payment_day ?? undefined,
        monthlyPayment: s?.monthly_payment_cents ?? undefined,
      },
    };
  });
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Cuentas nombradas en un texto por sus dígitos, en orden de aparición. */
export function accountsIn(text: string, accounts: LedgerAccount[]): LedgerAccount[] {
  const hits: { a: LedgerAccount; i: number }[] = [];
  for (const a of accounts) {
    const found = a.aliases.map((x) => text.search(new RegExp(`(?<!\\d)${escapeRe(x)}(?!\\d)`))).filter((i) => i >= 0);
    if (found.length) hits.push({ a, i: Math.min(...found) });
  }
  return hits.sort((x, y) => x.i - y.i).map((h) => h.a);
}

const isCard = (a: LedgerAccount | undefined) => a?.kind === 'credit';
export const isIncoming = (type: string) => /^(income|transfer in)$/i.test(type.trim());
export const isTransferType = (type: string) => /^transfer/i.test(type.trim());

/**
 * El importador guarda a veces el id de la cuenta y a veces un texto libre
 * ("BCP Tarjeta de Crédito"); en ese caso la identifican los dígitos de la descripción.
 */
export function resolveAccount(row: TxRow, accounts: LedgerAccount[], cardPayment: boolean): LedgerAccount | undefined {
  const direct = accounts.find((a) => a.id === row.payment_method);
  if (direct) return direct;
  const named = accountsIn(`${row.description ?? ''} ${row.title}`, accounts);
  return cardPayment ? named.find((a) => !isCard(a)) ?? named[0] : named[0];
}

/**
 * Movimientos de saldo de una fila. Un pago de tarjeta es una sola fila en la base,
 * esté registrada en el banco o en la tarjeta: baja el banco y baja la deuda.
 */
export function legsOf(row: TxRow, accounts: LedgerAccount[], cardPayment: boolean): Leg[] {
  const at = Date.parse(row.date);
  const amount = Math.abs(cents(row.amount));
  const currency = row.currency.toUpperCase();
  const own = resolveAccount(row, accounts, cardPayment);
  if (cardPayment && !isTransferType(row.type)) {
    const named = accountsIn(`${row.description ?? ''} ${row.title}`, accounts);
    const card = isCard(own) ? own : named.find(isCard);
    const bank = own && !isCard(own) ? own : named.find((a) => !isCard(a));
    return [
      ...(bank ? [{ accountId: bank.id, at, amount: -amount, currency }] : []),
      ...(card ? [{ accountId: card.id, at, amount, currency }] : []),
    ];
  }
  return own ? [{ accountId: own.id, at, amount: isIncoming(row.type) ? amount : -amount, currency }] : [];
}

/** Conversión entre PEN y USD con el tipo de cambio de Ajustes. */
export function exchange(amount: Cents, from: string, to: string, s: Settings): Cents {
  const rate = s.usdRate || 3.75;
  if (from === to) return amount;
  if (from === 'USD' && to === 'PEN') return Math.round(amount * rate);
  if (from === 'PEN' && to === 'USD') return Math.round(amount / rate);
  return amount;
}

export interface AccountBook { account: LedgerAccount; legs: { at: number; amount: Cents }[]; anchors: { at: number; amount: Cents }[] }

export function buildBooks(accounts: LedgerAccount[], legs: Leg[], balances: BalanceRow[], s: Settings, days: InvestmentDayRow[] = []): AccountBook[] {
  return accounts.map((account) => ({
    account,
    legs: legs.filter((l) => l.accountId === account.id).map((l) => ({ at: l.at, amount: exchange(l.amount, l.currency, account.currency, s) })),
    anchors: [
      ...balances.filter((b) => b.account_id === account.id).map((b) => ({ at: Date.parse(b.balance_at), amount: Number(b.balance_cents) })),
      // El cierre de cada día también es un saldo real; el de hoy vale desde que se tomó.
      ...days.filter((d) => d.account_id === account.id)
        .map((d) => ({ at: Math.min(Date.parse(`${d.date}T23:59:59-05:00`), Date.parse(d.captured_at)), amount: cents(d.value) })),
    ]
      .sort((a, b) => a.at - b.at),
  }));
}

/**
 * Saldo en un instante, en la moneda de la cuenta. Parte del último saldo real confirmado
 * antes de ese instante (o retrocede desde el primero) y aplica los movimientos intermedios.
 */
export function balanceAt(book: AccountBook, when: number): Cents {
  const { anchors, legs, account } = book;
  const sum = (after: number, until: number) => legs.reduce((t, l) => (l.at > after && l.at <= until ? t + l.amount : t), 0);
  if (!anchors.length) {
    const est = account.initial + sum(-Infinity, when);
    // Sin saldo confirmado, una tarjeta "a favor" solo significa que faltan compras antiguas.
    return isDebtKind(account.kind) ? Math.min(0, est) : est;
  }
  const last = [...anchors].reverse().find((a) => a.at <= when);
  return last ? last.amount + sum(last.at, when) : anchors[0].amount - sum(when, anchors[0].at);
}

const limaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' });

export function toAccounts(books: AccountBook[], s: Settings): Account[] {
  return books.map((b) => {
    const native = balanceAt(b, Infinity);
    return {
      ...b.account.details,
      id: b.account.id,
      name: b.account.name,
      kind: b.account.kind,
      balance: exchange(native, b.account.currency, s.currency, s),
      includeInNetWorth: b.account.include,
      currency: b.account.currency,
      nativeBalance: native,
      estimated: b.anchors.length === 0,
      balanceDate: b.anchors.length ? limaDay.format(b.anchors[b.anchors.length - 1].at) : undefined,
    };
  });
}

/** Patrimonio semanal reconstruido desde los libros de cada cuenta. */
export function bookHistory(books: AccountBook[], s: Settings, today: ISODate, weeks = 26): NetWorthSnapshot[] {
  const out: NetWorthSnapshot[] = [];
  for (let w = weeks; w >= 0; w--) {
    const date = addDays(today, -7 * w);
    const when = w === 0 ? Infinity : Date.parse(`${date}T23:59:59-05:00`);
    let assets = 0;
    let debts = 0;
    for (const b of books) {
      if (!b.account.include) continue;
      const v = exchange(balanceAt(b, when), b.account.currency, s.currency, s);
      if (isDebtKind(b.account.kind) && v < 0) debts -= v; else assets += v;
    }
    out.push({ date, assets, debts });
  }
  return out;
}
