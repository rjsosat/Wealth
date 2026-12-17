import { describe, expect, it } from 'vitest';
import { ACCOUNT_TYPES, estimatedYield, loanPlan, nextMonthDay, typeOf } from './accounts';
import { netWorth } from './goals';
import { dayChange, openGain, performance, rangeStart, type InvestmentDay } from './investments';
import { balanceAt, buildBooks, ledgerAccounts, toAccounts } from '../remote/ledger';
import { DEFAULT_REMOTE_SETTINGS, mapInvestments } from '../remote/mapping';

const d = (date: string, value: number, flow = 0): InvestmentDay => ({ date, value, flow });

describe('rendimiento de inversiones', () => {
  it('un aporte sube el valor pero no es ganancia', () => {
    const p = performance([d('2026-11-04', 100), d('2026-11-05', 200, 100), d('2026-11-06', 220)], '0000-00-00');
    expect(p.gain).toBeCloseTo(20);
    expect(p.flow).toBe(100);
    expect(p.pct).toBeCloseTo(0.1);
  });
  it('un retiro no es pérdida', () => {
    const p = performance([d('2026-11-04', 100), d('2026-11-05', 40, -60)], '0000-00-00');
    expect(p.gain).toBeCloseTo(0);
    expect(p.pct).toBeCloseTo(0);
  });
  it('parte del último valor conocido al inicio del periodo', () => {
    const days = [d('2026-12-01', 90), d('2026-12-08', 100), d('2026-12-12', 110), d('2026-12-16', 105)];
    const p = performance(days, rangeStart('1W', '2026-12-16'));
    expect(p.points[0].date).toBe('2026-12-08');
    expect(p.gain).toBe(5);
    expect(rangeStart('1M', '2026-03-31')).toBe('2026-02-28');
  });
  it('conserva fracciones de dólar y tolera historiales cortos', () => {
    expect(dayChange([d('a', 0.9949), d('b', 0.9853)])!.pct).toBeCloseTo(-0.00965, 4);
    expect(dayChange([d('a', 1)])).toBeNull();
    expect(performance([], '0000').gain).toBe(0);
    expect(performance([d('a', 0), d('b', 50, 50), d('c', 55)], '0000').pct).toBeCloseTo(0.1);
  });
  it('ganancia abierta solo con costos conocidos', () => {
    const h = (value: number, cost: number | null) => ({ symbol: 'X', name: 'X', quantity: 1, price: null, value, cost });
    expect(openGain([h(80, 100), h(30, 20), h(999, null)])).toMatchObject({ gain: -10 });
    expect(openGain([h(10, null)])).toBeNull();
  });
});

describe('tipos de cuenta', () => {
  it('cada tipo se reconoce a sí mismo', () => {
    for (const t of ACCOUNT_TYPES) expect(typeOf(t).id).toBe(t.id);
    expect(typeOf({ kind: 'loan' }).id).toBe('personal');
  });
  it('rendimiento con tasa efectiva anual', () => {
    const y = estimatedYield(1_000_000, 12);
    expect(y).toEqual({ month: 9_489, year: 120_000 });
    expect(estimatedYield(-500, 10)).toEqual({ month: 0, year: 0 });
  });
  it('cuotas restantes de un préstamo', () => {
    expect(loanPlan(120_000, 0, 10_000)).toEqual({ months: 12, interestMonth: 0, interestLeft: 0 });
    const p = loanPlan(1_000_000, 12, 100_000);
    expect(p.months).toBe(11);
    expect(p.interestMonth).toBe(9_489);
    expect(loanPlan(1_000_000, 24, 15_000).months).toBeNull();
    expect(loanPlan(0, 10, 100).months).toBe(0);
  });
  it('próximo día de pago', () => {
    expect(nextMonthDay(5, '2026-12-16')).toBe('2027-01-05');
    expect(nextMonthDay(16, '2026-12-16')).toBe('2026-12-16');
    expect(nextMonthDay(31, '2026-02-10')).toBe('2026-02-28');
  });
  it('separa tarjetas de préstamos', () => {
    const a = (kind: 'checking' | 'credit' | 'loan', balance: number) => ({ id: kind, name: kind, kind, balance, includeInNetWorth: true });
    expect(netWorth([a('checking', 1000), a('credit', -200), a('loan', -300)])).toEqual({ assets: 1000, cards: 200, loans: 300, debts: 500, net: 500 });
  });
});

describe('datos del bróker', () => {
  const settings = (kind: 'loan' | null) => [{ account_id: 'a', currency: 'USD', include_in_net_worth: true, aliases: [], kind, annual_rate: '7.5' }];
  const account = [{ id: 'a', name: 'Broker', initial_balance: 0, card_last_4: null, account_type: 'Investment' }];
  const day = (date: string, value: number, captured_at: string) => ({ account_id: 'a', date, value, cash: null, net_flow: 0, captured_at });
  it('el tipo elegido manda sobre el de la tabla original', () => {
    expect(ledgerAccounts(account, settings('loan'), 'PEN')[0]).toMatchObject({ kind: 'loan', details: { annualRate: 7.5 } });
    expect(ledgerAccounts(account, settings(null), 'PEN')[0].kind).toBe('investment');
  });
  it('usa los cierres diarios como saldo y respeta el más reciente', () => {
    const days = [day('2026-12-14', 100, '2026-12-16T12:00:00Z'), day('2026-12-15', 110, '2026-12-16T05:00:00Z')];
    const later = [{ account_id: 'a', balance_at: '2026-12-16T13:00:00Z', balance_cents: 12_000 }];
    const book = (b: typeof later) => buildBooks(ledgerAccounts(account, settings(null), 'PEN'), [], b, DEFAULT_REMOTE_SETTINGS, days);
    expect(balanceAt(book([])[0], Infinity)).toBe(11_000);
    expect(balanceAt(book(later)[0], Infinity)).toBe(12_000);
    expect(balanceAt(book(later)[0], Date.parse('2026-12-15T12:00:00Z'))).toBe(10_000);
    expect(toAccounts(book([]), DEFAULT_REMOTE_SETTINGS)[0].estimated).toBe(false);
  });
  it('la rutina nocturna completa el historial sin pisar un cierre más reciente', () => {
    const days = [day('2026-12-15', 110, '2026-12-16T12:20:00Z'), day('2026-12-16', 115, '2026-12-16T12:25:00Z')];
    const at = (balance_at: string, balance_cents: number) => ({ account_id: 'a', balance_at, balance_cents });
    // 00:50 de Lima del 16 → cierre del 15, ya guardado después. 00:50 del 17 → cierre del 16, más nuevo.
    const inv = mapInvestments(days, [], [at('2026-12-16T05:50:00Z', 1), at('2026-12-17T05:50:00Z', 12_000), at('2026-12-18T05:50:00Z', 12_500)]).a;
    expect(inv.days.map((x) => [x.date, x.value])).toEqual([['2026-12-15', 110], ['2026-12-16', 120], ['2026-12-17', 125]]);
    expect(mapInvestments([], [], [at('2026-12-17T05:50:00Z', 1)])).toEqual({});
  });
  it('muestra solo las posiciones del último día', () => {
    const h = (date: string, symbol: string, value: string) => ({ account_id: 'a', date, symbol, name: null, quantity: '1', price: null, value, cost: '5' });
    const inv = mapInvestments([], [h('2026-12-15', 'OLD', '9'), h('2026-12-16', 'B', '1'), h('2026-12-16', 'A', '7')]).a;
    expect(inv.holdings.map((x) => x.symbol)).toEqual(['A', 'B']);
    expect(inv.holdingsDate).toBe('2026-12-16');
  });
});
