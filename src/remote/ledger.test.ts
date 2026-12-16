import { describe, expect, it } from 'vitest';
import { accountsIn, balanceAt, bookHistory, buildBooks, ledgerAccounts, legsOf, resolveAccount, toAccounts } from './ledger';
import { categorySuggester, findDuplicates, findTransfers, needsCategory, type ReviewRow } from './review';
import { timestampFor } from './editing';
import { DEFAULT_REMOTE_SETTINGS, type TxRow } from './mapping';

const S = { ...DEFAULT_REMOTE_SETTINGS, usdRate: 4 };
const accounts = ledgerAccounts(
  [
    { id: 'bank', name: 'Banco', initial_balance: 1000, card_last_4: null, account_type: 'Debit' },
    { id: 'usd', name: 'Banco (USD)', initial_balance: 0, card_last_4: '3333', account_type: 'Debit' },
    { id: 'card', name: 'Tarjeta', initial_balance: 0, card_last_4: '1111', account_type: 'Credit' },
    { id: 'sav', name: 'Ahorro', initial_balance: 500, card_last_4: null, account_type: 'Savings' },
  ],
  [{ account_id: 'bank', currency: 'PEN', include_in_net_worth: true, aliases: ['4444', '0-44'] }], 'PEN',
);
let n = 0;
const row = (p: Partial<TxRow>): TxRow => ({
  id: `t${++n}`, amount: 100, currency: 'PEN', title: 'Comercio', description: null, category_id: 'food', payment_method: 'bank',
  date: '2026-11-10T15:00:00+00:00', type: 'Expense', confirmation: 'Confirmed', bank_ref: null, ...p,
});
const books = (rows: [TxRow, boolean?][], balances: Parameters<typeof buildBooks>[2] = []) =>
  buildBooks(accounts, rows.flatMap(([r, pay]) => legsOf(r, accounts, !!pay)), balances, S);
const balances = (b: ReturnType<typeof books>) => Object.fromEntries(b.map((x) => [x.account.id, balanceAt(x, Infinity)]));

describe('identificar la cuenta', () => {
  it('usa los dígitos cuando el importador guarda un texto libre', () => {
    const r = row({ payment_method: 'Banco Tarjeta de Crédito', description: 'Consumo con número *************1111 en TIENDA' });
    expect(resolveAccount(r, accounts, false)?.id).toBe('card');
    expect(resolveAccount(row({ payment_method: 'Banco Account', description: 'Depósito, cuenta XXX-XXXXXXXX-0-44.' }), accounts, false)?.id).toBe('bank');
  });
  it('no confunde dígitos dentro de otros números ni inventa una cuenta', () => {
    expect(accountsIn('operación 91111 y 11112', accounts)).toEqual([]);
    expect(resolveAccount(row({ payment_method: 'Banco Account', description: 'cuenta 0-57' }), accounts, false)).toBeUndefined();
  });
});

describe('saldos', () => {
  it('una transferencia mueve las dos cuentas y no cambia el total', () => {
    const b = balances(books([[row({ type: 'Transfer Out', amount: 300 })], [row({ type: 'Transfer In', amount: 300, payment_method: 'sav' })]]));
    expect(b).toMatchObject({ bank: 70_000, sav: 80_000 });
  });
  it('el pago de tarjeta baja el banco y la deuda, esté registrado donde esté', () => {
    const buy = row({ payment_method: 'card', amount: 250 });
    const onCard = row({ payment_method: 'card', amount: 200, description: 'Pago a **** 1111 desde cuenta **** 4444' });
    const onBank = row({ payment_method: 'bank', amount: 200, title: 'Pago Tarjeta - 1111' });
    for (const pay of [onCard, onBank]) {
      expect(balances(books([[buy], [pay, true]]))).toMatchObject({ bank: 80_000, card: -5_000 });
    }
  });
  it('convierte según la moneda de cada cuenta', () => {
    const b = books([[row({ payment_method: 'usd', type: 'Income', amount: 100, currency: 'USD' })], [row({ payment_method: 'card', amount: 10, currency: 'USD' })]]);
    expect(balances(b)).toMatchObject({ usd: 10_000, card: -4_000 });
    expect(toAccounts(b, S).find((a) => a.id === 'usd')).toMatchObject({ balance: 40_000, nativeBalance: 10_000, estimated: true });
  });
  it('parte del saldo real confirmado e ignora lo anterior', () => {
    const b = books(
      [[row({ amount: 999, date: '2026-10-01T15:00:00Z' })], [row({ amount: 50, date: '2026-11-12T15:00:00Z' })]],
      [{ account_id: 'bank', balance_at: '2026-11-01T00:00:00Z', balance_cents: 200_000 }],
    );
    expect(balances(b).bank).toBe(195_000);
    // Hacia atrás: antes del gasto de octubre había 999 más.
    expect(balanceAt(b[0], Date.parse('2026-09-30T00:00:00Z'))).toBe(299_900);
    expect(toAccounts(b, S)[0]).toMatchObject({ estimated: false, balanceDate: '2026-10-31' });
  });
  it('no presenta como activo una tarjeta con historial incompleto', () => {
    expect(balances(books([[row({ payment_method: 'card', amount: 500 }), true]])).card).toBe(0);
  });
  it('el historial termina en el patrimonio actual', () => {
    const h = bookHistory(books([[row({ payment_method: 'card', amount: 100 })]]), S, '2026-11-22', 4);
    expect(h).toHaveLength(5);
    expect(h[4]).toEqual({ date: '2026-11-22', assets: 150_000, debts: 10_000 });
    expect(h[0].debts).toBe(0);
  });
});

const rr = (p: Partial<ReviewRow>): ReviewRow => ({ ...row(p), accountId: 'bank', cardPayment: false, ...p });

describe('duplicados', () => {
  it('detecta el mismo cargo avisado dos veces con nombres distintos', () => {
    const a = rr({ title: 'TELCO PERU S.A.', amount: 73.4, date: '2026-12-04T12:15:00Z', bank_ref: '0257' });
    const b = rr({ title: 'TELC00099 PE', amount: 73.4, date: '2026-12-04T17:15:00Z', bank_ref: '0575' });
    const [d] = findDuplicates([a, b], new Set());
    expect(d).toMatchObject({ strong: true });
    expect(findDuplicates([a, b], new Set([d.key]))).toEqual([]);
  });
  it('respeta pagos iguales del mismo estado de cuenta', () => {
    const y = (ref: string) => rr({ title: 'Yape Ana Ram', amount: 1, bank_ref: ref });
    expect(findDuplicates([y('rec20261122:1'), y('rec20261122:2')], new Set())).toEqual([]);
  });
  it('compara lo registrado a mano con lo que llega del banco', () => {
    const list = [rr({ title: 'Almuerzo', amount: 35, bank_ref: 'wealth:x' }), rr({ title: 'RESTAURANTE SAC', amount: 35, bank_ref: '0099' })];
    expect(findDuplicates(list, new Set())).toMatchObject([{ strong: false }]);
  });
  it('ignora otra cuenta, otro monto, transferencias y fechas lejanas', () => {
    const a = rr({ bank_ref: '1', amount: 20 });
    expect(findDuplicates([a, rr({ bank_ref: '2', amount: 20, accountId: 'card' }), rr({ bank_ref: '3', amount: 21 }),
      rr({ bank_ref: '4', amount: 20, type: 'Transfer Out' }), rr({ bank_ref: '5', amount: 20, date: '2026-11-14T15:00:00Z' })], new Set())).toEqual([]);
  });
});

describe('transferencias propias', () => {
  it('empareja una salida y una entrada iguales en cuentas distintas', () => {
    const out = rr({ amount: 500 });
    const inn = rr({ amount: 500, type: 'Income', accountId: 'sav', date: '2026-11-11T09:00:00Z' });
    expect(findTransfers([out, inn], new Set())).toMatchObject([{ out: { id: out.id }, in: { id: inn.id } }]);
    expect(findTransfers([out, { ...inn, accountId: 'bank' }], new Set())).toEqual([]);
  });
});

describe('categorías', () => {
  const known = new Set(['food', 'fun', 'health']);
  const past = (title: string, category_id: string) => rr({ title, category_id });
  const pend = (title: string) => rr({ title, category_id: 'uncategorized', confirmation: 'Pending' });
  const rows = [past('CAFE SOL', 'food'), past('CAFE SOL', 'food'), past('PASARELA', 'food'), past('PASARELA', 'fun'), past('APP*PEDIDOS PERU', 'food')];
  const suggest = categorySuggester(rows, [{ id: 'r', match_pattern: 'FARMA ', mapped_title: 'Farmacia', mapped_category_id: 'health' }], known);
  it('aplica reglas, luego historial', () => {
    expect(suggest(pend('Farma 27'))).toEqual({ categoryId: 'health', title: 'Farmacia', reason: 'rule' });
    expect(suggest(pend('Café Sol 12'))).toMatchObject({ categoryId: 'food', reason: 'history' });
    expect(suggest(pend('APP*PEDIDOS'))).toMatchObject({ categoryId: 'food' });
  });
  it('no adivina comercios ambiguos ni desconocidos', () => {
    expect(suggest(pend('PASARELA'))).toBeNull();
    expect(suggest(pend('NUEVO LOCAL'))).toBeNull();
  });
  it('solo pide revisar lo pendiente', () => {
    expect(needsCategory(pend('x'), known)).toBe(true);
    expect(needsCategory(past('x', 'food'), known)).toBe(false);
    expect(needsCategory(rr({ type: 'Transfer In', category_id: null }), known)).toBe(false);
  });
});

describe('fecha al guardar', () => {
  it('conserva la hora si el día no cambia y usa mediodía de Lima si cambia', () => {
    expect(timestampFor('2026-11-10', '2026-11-10T15:00:00+00:00')).toBe('2026-11-10T15:00:00+00:00');
    expect(timestampFor('2026-11-09', '2026-11-10T15:00:00+00:00')).toBe('2026-11-09T12:00:00-05:00');
  });
});
