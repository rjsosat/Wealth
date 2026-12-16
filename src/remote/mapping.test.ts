import { describe, expect, it } from 'vitest';
import {
  bankText, composeAppData, convert, DEFAULT_REMOTE_SETTINGS, deriveNetWorthHistory, mapBudgets, mapCategory, mapTransaction,
  signFor, toLimaDate, type RemoteOwned, type RemoteRaw, type TxRow,
} from './mapping';

const S = { ...DEFAULT_REMOTE_SETTINGS, usdRate: 3.5 };
const row = (p: Partial<TxRow>): TxRow => ({
  id: 'x', amount: 34, currency: 'PEN', title: 'Comercio Uno - Pago qr', description: null, category_id: 'cat-2',
  payment_method: 'acc-1', date: '2026-08-29T18:37:00+00:00', type: 'Expense', confirmation: 'Confirmed', ...p,
});

describe('mapeo de transacciones', () => {
  it('aplica el signo según el tipo', () => {
    expect([signFor('Expense'), signFor('Transfer Out'), signFor('Income'), signFor('Transfer In')]).toEqual([-1, -1, 1, 1]);
  });
  it('convierte a centavos y respeta la fecha de Lima', () => {
    const t = mapTransaction(row({ amount: '2534.96', type: 'Income', date: '2026-09-01T03:30:00+00:00' }), S);
    expect(t.amount).toBe(253496);
    // 03:30 UTC del 1/9 son las 22:30 del 31/8 en Lima.
    expect(t.date).toBe('2026-08-31');
    expect(toLimaDate('2026-08-31T13:08:00+00:00')).toBe('2026-08-31');
  });
  it('convierte USD a PEN y guarda el monto original', () => {
    const t = mapTransaction(row({ amount: 100, currency: 'USD' }), S);
    expect(t.amount).toBe(-35000);
    expect(t).toMatchObject({ currency: 'USD', originalAmount: -10000 });
    expect(convert(1000, 'PEN', S)).toBe(1000);
  });
  it('oculta lo marcado como Hidden y extrae el texto del banco', () => {
    const t = mapTransaction(row({ confirmation: 'Hidden', type: 'Transfer Out', description: 'From Scotiabank app screenshot, 22/11/2026. Bank text: Yape-persona · Transfer to BCP' }), S);
    expect(t.ignored).toBe('everything');
    expect(t.originalName).toBe('Yape-persona');
    expect(bankText({ title: 'Plaza Vea', description: null })).toBe('Plaza Vea');
  });
});

describe('mapeo de categorías y presupuestos', () => {
  it('agrupa por tipo y trata el pago de tarjeta como transferencia', () => {
    expect(mapCategory({ id: 'cat-5', name: 'Sueldo', type: 'Income', icon: 'cash-outline', color: null }, 0)).toMatchObject({ group: 'income', emoji: '💼', includeInSpending: false });
    expect(mapCategory({ id: 'p', name: 'Pago Tarjeta', type: 'Expense', icon: null, color: '#59c7bc' }, 1)).toMatchObject({ group: 'transfer', includeInSpending: false, color: '#59c7bc' });
    expect(mapCategory({ id: 'cat-2', name: 'Comida', type: 'Expense', icon: null, color: null }, 2)).toMatchObject({ group: 'spending', emoji: '🍔' });
  });
  it('aplica el objetivo vigente del mes o del último anterior', () => {
    const budgets = mapBudgets(
      [{ id: 'b', category_id: 'cat-2', limit_amount: 200, currency: 'PEN', period: 'monthly' }],
      [{ month: '2026-10', income_cents: 500000, bills_cents: 100000, everything_else_cents: 0 }],
      ['2026-09', '2026-10', '2026-11'], S,
    );
    expect(budgets.map((b) => b.income)).toEqual([0, 500000, 500000]);
    expect(budgets[2].items).toEqual([{ categoryId: 'cat-2', amount: 20000 }]);
  });
});

describe('composición', () => {
  const raw: RemoteRaw = {
    transactions: [
      row({ id: 't1', amount: 50, type: 'Expense', payment_method: 'card', date: '2026-11-20T15:00:00+00:00' }),
      row({ id: 't2', amount: 1000, type: 'Income', payment_method: 'deb', category_id: 'cat-5', date: '2026-11-01T15:00:00+00:00' }),
    ],
    categories: [{ id: 'cat-2', name: 'Comida', type: 'Expense', icon: null, color: null }, { id: 'cat-5', name: 'Sueldo', type: 'Income', icon: null, color: null }],
    accounts: [
      { id: 'deb', name: 'Cuenta Sueldo', initial_balance: 100, card_last_4: null, account_type: 'Debit' },
      { id: 'card', name: 'Amex', initial_balance: 0, card_last_4: '0000', account_type: 'Credit' },
    ],
    budgets: [],
    rules: [{ id: 'r', match_pattern: 'IZI*YOPO', mapped_title: 'Yopo', mapped_category_id: 'cat-2' }],
  };
  const owned: RemoteOwned = { settings: S, recurring: [], goals: [], targets: [], snapshots: [], dismissed: [] };

  it('calcula saldos de cuentas desde los movimientos', () => {
    const d = composeAppData(raw, owned, '2026-11-22');
    expect(d.accounts.find((a) => a.id === 'deb')).toMatchObject({ kind: 'checking', balance: 110000 });
    expect(d.accounts.find((a) => a.id === 'card')).toMatchObject({ kind: 'credit', balance: -5000, name: 'Amex ·0000' });
    expect(d.rules[0]).toMatchObject({ match: { nameContains: 'IZI*YOPO' }, actions: { rename: 'Yopo', categoryId: 'cat-2' } });
    expect(d.categories.some((c) => c.id === 'uncategorized')).toBe(true);
    expect(d.budgets.some((b) => b.month === '2026-12')).toBe(true);
  });
  it('reconstruye el patrimonio hacia atrás', () => {
    const d = composeAppData(raw, owned, '2026-11-22');
    const hist = deriveNetWorthHistory(d.accounts, d.transactions, [], '2026-11-22', 4);
    expect(hist.at(-1)).toEqual({ date: '2026-11-22', assets: 110000, debts: 5000 });
    // Antes del 1/11 no había sueldo ni compra.
    expect(hist[0]).toEqual({ date: '2026-10-25', assets: 10000, debts: 0 });
  });
});
