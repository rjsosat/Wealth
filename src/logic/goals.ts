import type { Account, Cents, Goal, ISODate, NetWorthSnapshot } from '../model';
import { monthsBetween } from '../lib/dates';

/** Límites de meta (spec §5.7). */
export const MIN_GOAL_TARGET: Cents = 100;
export const MAX_GOAL_TARGET: Cents = 2_000_000_000;

export const clampGoalTarget = (c: Cents): Cents => Math.min(MAX_GOAL_TARGET, Math.max(MIN_GOAL_TARGET, Math.round(c)));

export const goalProgress = (g: Goal): number => (g.target > 0 ? Math.min(1, Math.max(0, g.saved / g.target)) : 0);

export function suggestedMonthly(g: Goal, today: ISODate): Cents | null {
  if (!g.targetDate) return null;
  const left = g.target - g.saved;
  if (left <= 0) return 0;
  return Math.ceil(left / Math.max(1, monthsBetween(today, g.targetDate)));
}

export const canWithdraw = (g: Goal, amount: Cents) => amount > 0 && amount <= g.saved;

export const isDebtKind = (k: Account['kind']) => k === 'credit' || k === 'loan';

/** Spec §5.8. */
export function netWorth(accounts: Account[]): { assets: Cents; debts: Cents; cards: Cents; loans: Cents; net: Cents } {
  let assets = 0;
  let cards = 0;
  let loans = 0;
  for (const a of accounts) {
    if (!a.includeInNetWorth) continue;
    // Una tarjeta con saldo a favor suma como activo.
    if (a.kind === 'credit' && a.balance < 0) cards -= a.balance;
    else if (a.kind === 'loan' && a.balance < 0) loans -= a.balance;
    else assets += a.balance;
  }
  const debts = cards + loans;
  return { assets, debts, cards, loans, net: assets - debts };
}

export function upsertSnapshot(list: NetWorthSnapshot[], snap: NetWorthSnapshot): NetWorthSnapshot[] {
  const rest = list.filter((s) => s.date !== snap.date);
  return [...rest, snap].sort((a, b) => a.date.localeCompare(b.date));
}

/** Divide un monto en partes cuya suma es exacta; la última absorbe el redondeo (spec §5.9). */
export function splitEvenly(total: Cents, parts: number): Cents[] {
  const n = Math.max(2, Math.floor(parts));
  const base = Math.trunc(total / n);
  const out = new Array<Cents>(n).fill(base);
  out[n - 1] = total - base * (n - 1);
  return out;
}

export const splitIsValid = (total: Cents, parts: Cents[]) =>
  parts.length >= 2 && parts.every((p) => p !== 0 && Math.sign(p) === Math.sign(total)) && parts.reduce((a, b) => a + b, 0) === total;
