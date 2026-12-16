/** Escrituras sobre los movimientos y cuentas del usuario en Supabase. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Account, Cents, ISODate } from '../model';
import { uid } from '../model';
import { todayISO } from '../lib/dates';
import { ACCOUNT_TYPE } from './ledger';
import { toLimaDate, type AccountRow, type RuleRow, type TxRow } from './mapping';

const TX_COLUMNS = 'id,amount,currency,title,description,category_id,payment_method,date,type,confirmation,bank_ref';

export interface TxInput {
  type: 'Expense' | 'Income' | 'Transfer Out' | 'Transfer In';
  amount: Cents;
  currency: string;
  title: string;
  description: string | null;
  categoryId: string;
  accountId: string;
  date: ISODate;
  hidden?: boolean;
}

export interface TransferInput {
  fromId: string; toId: string;
  amount: Cents; currency: string;
  /** Lo que llega, si la cuenta destino usa otra moneda. */
  received: Cents; receivedCurrency: string;
  date: ISODate;
  categoryId: string;
}

/** Conserva la hora original si el día no cambió; hoy usa la hora actual; otro día, mediodía de Lima. */
export function timestampFor(date: ISODate, original?: string): string {
  if (original && toLimaDate(original) === date) return original;
  return date === todayISO() ? new Date().toISOString() : `${date}T12:00:00-05:00`;
}

const amountOf = (c: Cents) => (Math.abs(c) / 100).toFixed(2);

const toRow = (t: TxInput, original?: string) => ({
  type: t.type, amount: amountOf(t.amount), currency: t.currency, title: t.title, description: t.description,
  category_id: t.categoryId, payment_method: t.accountId || null, date: timestampFor(t.date, original),
  confirmation: t.hidden || t.type.startsWith('Transfer') ? 'Hidden' : 'Confirmed',
});

/** Título fijo a propósito: el trigger de reglas reescribe filas "Hidden" cuyo texto coincide con un comercio. */
const TRANSFER_TITLE = 'Transferencia entre cuentas';

const transferLeg = (group: string, side: 'out' | 'in', i: TransferInput, date: string) => ({
  id: uid(), bank_ref: `wealth:${group}:${side}`, title: TRANSFER_TITLE, description: null,
  type: side === 'out' ? 'Transfer Out' : 'Transfer In',
  amount: amountOf(side === 'out' ? i.amount : i.received), currency: side === 'out' ? i.currency : i.receivedCurrency,
  payment_method: side === 'out' ? i.fromId : i.toId, category_id: i.categoryId, date, confirmation: 'Hidden',
});

function must<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  if (data == null) throw new Error('La base no devolvió datos.');
  return data;
}

const one = <T>(rows: T[]): T => {
  if (rows.length !== 1) throw new Error('El movimiento ya no existe. Sincroniza e inténtalo de nuevo.');
  return rows[0];
};

export const editing = (db: SupabaseClient) => {
  const update = async (id: string, patch: Record<string, unknown>) =>
    one(must(await db.from('transactions').update(patch).eq('id', id).select(TX_COLUMNS)) as TxRow[]);
  return {
    async create(t: TxInput): Promise<TxRow> {
      const id = uid();
      return one(must(await db.from('transactions').insert({ ...toRow(t), id, bank_ref: `wealth:${id}` }).select(TX_COLUMNS)) as TxRow[]);
    },
    edit: (row: TxRow, t: TxInput) => update(row.id, toRow(t, row.date)),
    async createTransfer(i: TransferInput): Promise<TxRow[]> {
      const group = uid();
      const date = timestampFor(i.date);
      return must(await db.from('transactions').insert([transferLeg(group, 'out', i, date), transferLeg(group, 'in', i, date)]).select(TX_COLUMNS)) as TxRow[];
    },
    /** Convierte un gasto o ingreso en transferencia creando el otro lado. */
    async convertToTransfer(row: TxRow, side: 'out' | 'in', i: TransferInput): Promise<TxRow[]> {
      const other = transferLeg(uid(), side === 'out' ? 'in' : 'out', i, row.date);
      const created = one(must(await db.from('transactions').insert(other).select(TX_COLUMNS)) as TxRow[]);
      try {
        const own = await update(row.id, {
          type: side === 'out' ? 'Transfer Out' : 'Transfer In', category_id: i.categoryId, confirmation: 'Hidden',
          payment_method: side === 'out' ? i.fromId : i.toId,
        });
        return [own, created];
      } catch (e) {
        await db.from('transactions').delete().eq('id', created.id);
        throw e;
      }
    },
    /** Dos filas que ya existen y son los dos lados de una transferencia. */
    async markTransfer(out: { id: string; accountId: string }, inn: { id: string; accountId: string }, before: TxRow, categoryId: string): Promise<TxRow[]> {
      const base = { category_id: categoryId, confirmation: 'Hidden' };
      const a = await update(out.id, { ...base, type: 'Transfer Out', payment_method: out.accountId });
      try {
        return [a, await update(inn.id, { ...base, type: 'Transfer In', payment_method: inn.accountId })];
      } catch (e) {
        await update(out.id, { type: before.type, category_id: before.category_id, confirmation: before.confirmation, payment_method: before.payment_method });
        throw e;
      }
    },
    categorize: (id: string, categoryId: string, title?: string) =>
      update(id, { category_id: categoryId, confirmation: 'Confirmed', ...(title ? { title } : {}) }),
    async remove(ids: string[]): Promise<void> { must(await db.rpc('wealth_delete_transactions', { p_ids: ids })); },
    async restore(ids: string[]): Promise<TxRow[]> {
      must(await db.rpc('wealth_restore_transactions', { p_ids: ids }));
      return must(await db.from('transactions').select(TX_COLUMNS).in('id', ids)) as TxRow[];
    },
    async addRule(pattern: string, title: string, categoryId: string): Promise<RuleRow> {
      return one(must(await db.from('categorization_rules').insert({ match_pattern: pattern, mapped_title: title, mapped_category_id: categoryId })
        .select('id,match_pattern,mapped_title,mapped_category_id')) as RuleRow[]);
    },
    async addAccount(name: string, kind: Account['kind']): Promise<AccountRow> {
      return one(must(await db.from('accounts').insert({ id: uid(), name, initial_balance: 0, account_type: ACCOUNT_TYPE[kind] })
        .select('id,name,initial_balance,card_last_4,account_type')) as AccountRow[]);
    },
    async saveAccountSettings(s: { account_id: string; currency: string; include_in_net_worth: boolean; aliases: string[] }): Promise<void> {
      const { error } = await db.from('wealth_account_settings').upsert(s);
      if (error) throw new Error(error.message);
    },
    async setBalance(accountId: string, cents: Cents): Promise<{ account_id: string; balance_at: string; balance_cents: number }> {
      const row = { account_id: accountId, balance_at: new Date().toISOString(), balance_cents: cents };
      const { error } = await db.from('wealth_account_balances').insert(row);
      if (error) throw new Error(error.message);
      return row;
    },
    async dismissPair(key: string): Promise<void> {
      const { error } = await db.from('wealth_dismissed_duplicates').upsert({ pair_key: key });
      if (error) throw new Error(error.message);
    },
  };
};
