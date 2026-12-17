import { describe, expect, it } from 'vitest';
import type { AppData, Budget, Recurring, Rule, Transaction } from '../model';
import { emptyData } from '../store/defaults';
import { buildDemo } from '../store/demo';
import { plannedTotal, savingsTarget, budgetProgress, suggestAmount } from './budget';
import { computePace, leftToSpend, paceStatus } from './pace';
import { spendByCategory, spendTxns, topCategories } from './spending';
import { applyRules, ruleMatches } from './rules';
import { detectRecurring, formatFrequency, monthlyEquivalent, nextOccurrence, occurrencesBetween } from './recurring';
import { clampGoalTarget, netWorth, splitEvenly, splitIsValid, suggestedMonthly } from './goals';
import { csvToDrafts, parseCSV } from './csv';
import { parseMoney, formatMoney } from '../lib/money';
import { addMonthsClamped, monthRange } from '../lib/dates';

let n = 0;
const tx = (p: Partial<Transaction>): Transaction => ({
  id: `t${++n}`, date: '2026-10-05', name: 'X', originalName: p.name ?? 'X', amount: -1000,
  accountId: 'a', categoryId: 'groceries', ignored: 'none', ...p,
});
const withTx = (txns: Transaction[], extra: Partial<AppData> = {}): AppData => ({ ...emptyData(), transactions: txns, ...extra });

describe('dinero', () => {
  it('parsea formatos latinos y anglosajones', () => {
    expect(parseMoney('1.234,56')).toBe(123456);
    expect(parseMoney('1,234.56')).toBe(123456);
    expect(parseMoney('-12')).toBe(-1200);
    expect(parseMoney('12,5')).toBe(1250);
    expect(parseMoney('(45.10)')).toBe(-4510);
    expect(parseMoney('abc')).toBeNull();
  });
  it('formatea con signo', () => {
    expect(formatMoney(1500, 'USD', { sign: true })).toBe('+$15.00');
    expect(formatMoney(-220557, 'USD')).toBe('-$2,205.57');
    expect(formatMoney(300000, 'USD', { whole: true })).toBe('$3,000');
  });
});

describe('§5.1 presupuesto', () => {
  const b: Budget = { month: '2026-10', income: 500_000, bills: 150_000, everythingElse: 20_000, items: [{ categoryId: 'groceries', amount: 60_000 }, { categoryId: 'restaurants', amount: 30_000 }] };
  it('ahorro = ingreso − (ítems + facturas + resto)', () => {
    expect(plannedTotal(b)).toBe(260_000);
    expect(savingsTarget(b)).toBe(240_000);
  });
  it('reparte el gasto en ítem, facturas y todo lo demás', () => {
    const d = withTx([
      tx({ categoryId: 'groceries', amount: -10_000 }),
      tx({ categoryId: 'utilities', amount: -5_000 }),
      tx({ categoryId: 'shopping', amount: -2_000 }),
      tx({ categoryId: 'shopping', amount: -9_999, ignored: 'budget' }),
    ]);
    const p = budgetProgress(d, b);
    expect(p.items.find((i) => i.categoryId === 'groceries')!.spent).toBe(10_000);
    expect(p.bills.spent).toBe(5_000);
    expect(p.everythingElse.spent).toBe(2_000);
  });
  it('sugiere el promedio de 3 meses redondeado a 10 unidades', () => {
    const d = withTx([
      tx({ date: '2026-07-10', amount: -31_000 }), tx({ date: '2026-08-10', amount: -29_000 }), tx({ date: '2026-09-10', amount: -30_400 }),
    ]);
    expect(suggestAmount(d, 'groceries', '2026-10')).toBe(30_000);
  });
});

describe('§5.2 ritmo de gasto', () => {
  it('umbrales de estado', () => {
    expect(paceStatus(100_000, 90_000)).toEqual({ pct: 10, status: 'excellent' });
    expect(paceStatus(100_000, 96_000).status).toBe('good');
    expect(paceStatus(100_000, 100_000).status).toBe('good');
    expect(paceStatus(100_000, 104_000).status).toBe('fair');
    expect(paceStatus(100_000, 110_000).status).toBe('over');
    expect(paceStatus(0, 0)).toEqual({ pct: -6, status: 'over' });
  });
  it('proyecta ritmo diario + recurrentes pendientes', () => {
    const rec: Recurring = { id: 'r', name: 'Renta', amount: -50_000, frequency: 12, nextDate: '2026-10-25', categoryId: 'housing', bucket: 'bill', active: true, manual: true, estimate: false };
    const d = withTx(
      Array.from({ length: 10 }, (_, i) => tx({ date: `2026-10-${String(i + 1).padStart(2, '0')}`, amount: -1_000 })),
      { recurring: [rec], settings: { currency: 'USD', spendLimitMode: 'custom', customLimit: 100_000 } },
    );
    const p = computePace(d, '2026-10', '2026-10-10');
    expect(p.actual).toBe(10_000);
    // 10.000 + 1.000/día × 21 días + 50.000 de renta
    expect(p.projected).toBe(81_000);
    expect(p.status).toBe('excellent');
    expect(leftToSpend(p, false)).toMatchObject({ remaining: 90_000, perDay: Math.floor(90_000 / 21), kind: 'left' });
  });
});

describe('§5.3 top categorías', () => {
  it('ordena por monto y desempata por nombre, con % redondeado', () => {
    const d = withTx([
      tx({ categoryId: 'restaurants', amount: -3_000 }), tx({ categoryId: 'groceries', amount: -3_000 }),
      tx({ categoryId: 'coffee', amount: -1_000 }), tx({ categoryId: 'fun', amount: -500 }),
    ]);
    const rows = spendByCategory(spendTxns(d, monthRange('2026-10')), d.categories);
    const top = topCategories(rows);
    expect(top.map((t) => t.category.id)).toEqual(['restaurants', 'groceries', 'coffee']);
    expect(top.map((t) => t.pct)).toEqual([40, 40, 13]);
  });
  it('total 0 ⇒ 0 %', () => expect(topCategories([])).toEqual([]));
});

describe('§5.4 reglas', () => {
  const r1: Rule = { id: 'r1', priority: 1, enabled: true, match: { nameContains: 'CAFÉ' }, actions: { categoryId: 'coffee' } };
  const r2: Rule = { id: 'r2', priority: 2, enabled: true, match: { nameContains: 'cafe', amountMax: 1_000 }, actions: { categoryId: 'fun', rename: 'Café chico' } };
  it('compara sin mayúsculas ni acentos y con monto absoluto', () => {
    expect(ruleMatches(r1, tx({ name: 'cafe aroma' }))).toBe(true);
    expect(ruleMatches(r2, tx({ name: 'Café', amount: -1_500 }))).toBe(false);
  });
  it('la primera regla gana el campo; las siguientes solo escriben campos libres', () => {
    const out = applyRules(tx({ name: 'Café Aroma', amount: -500 }), [r2, r1]);
    expect(out.categoryId).toBe('coffee');
    expect(out.name).toBe('Café chico');
    expect(out.ruleIds).toEqual(['r1', 'r2']);
  });
  it('una regla sin condiciones no coincide', () => {
    expect(ruleMatches({ ...r1, match: {} }, tx({}))).toBe(false);
  });
});

describe('§5.6 recurrentes', () => {
  it('formatea frecuencia como veces por año', () => {
    expect(formatFrequency(12)).toBe('Mensual');
    expect(formatFrequency(26)).toBe('Quincenal');
    expect(formatFrequency(3)).toBe('3 veces/año');
    expect(formatFrequency(null)).toBe('Irregular');
    expect(monthlyEquivalent(-1_000, 52)).toBe(-4_333);
  });
  it('calcula próxima fecha ajustando fin de mes', () => {
    expect(nextOccurrence('2026-01-31', 12)).toBe('2026-02-28');
    expect(nextOccurrence('2026-10-03', 24)).toBe('2026-10-15');
    expect(nextOccurrence('2026-10-15', 24)).toBe('2026-11-01');
    expect(addMonthsClamped('2026-08-31', 1)).toBe('2026-09-30');
    const r: Recurring = { id: 'r', name: 'x', amount: -1, frequency: 52, nextDate: '2026-10-01', categoryId: 'fun', bucket: 'subscription', active: true, manual: true, estimate: false };
    expect(occurrencesBetween(r, '2026-10-01', '2026-10-31')).toEqual(['2026-10-08', '2026-10-15', '2026-10-22', '2026-10-29']);
  });
  it('detecta un cargo mensual con monto variable como estimado', () => {
    const txns = ['2026-06-08', '2026-07-08', '2026-08-08', '2026-09-08', '2026-10-08'].map((date, i) =>
      tx({ date, name: 'Electra Norte 0042', amount: -(6_000 + i * 900), categoryId: 'utilities' }));
    txns.push(tx({ date: '2026-09-15', name: 'Ferretería', amount: -2_000 }));
    const found = detectRecurring(txns, emptyData().categories, new Set(), new Set(), '2026-10-17');
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ frequency: 12, nextDate: '2026-11-08', estimate: true, bucket: 'bill' });
  });
  it('no sugiere los descartados ni patrones irregulares', () => {
    const txns = ['2026-08-01', '2026-08-04', '2026-09-20', '2026-10-01'].map((date) => tx({ date, name: 'Kiosco' }));
    expect(detectRecurring(txns, emptyData().categories, new Set(), new Set(), '2026-10-17')).toHaveLength(0);
  });
});

describe('§5.7–5.9 metas, patrimonio y división', () => {
  it('acota metas entre 1 y 20 M', () => {
    expect(clampGoalTarget(5)).toBe(100);
    expect(clampGoalTarget(9e12)).toBe(2_000_000_000);
  });
  it('aporte mensual sugerido', () => {
    expect(suggestedMonthly({ id: 'g', name: 'g', emoji: '', target: 120_000, saved: 0, targetDate: '2027-10-17', contributions: [] }, '2026-10-17')).toBe(10_000);
  });
  it('patrimonio = activos − deudas', () => {
    expect(netWorth([
      { id: '1', name: 'a', kind: 'checking', balance: 100_000, includeInNetWorth: true },
      { id: '2', name: 'b', kind: 'credit', balance: -30_000, includeInNetWorth: true },
      { id: '3', name: 'c', kind: 'savings', balance: 999_999, includeInNetWorth: false },
    ])).toEqual({ assets: 100_000, debts: 30_000, cards: 30_000, loans: 0, net: 70_000 });
  });
  it('la última parte absorbe el redondeo', () => {
    expect(splitEvenly(-1_000, 3)).toEqual([-333, -333, -334]);
    expect(splitIsValid(-1_000, [-333, -333, -334])).toBe(true);
    expect(splitIsValid(-1_000, [-500, -400])).toBe(false);
  });
});

describe('§5.10 CSV', () => {
  it('respeta comillas y detecta separador', () => {
    expect(parseCSV('a;b\n"x;1";2\n')).toEqual([['a', 'b'], ['x;1', '2']]);
  });
  it('detecta DD/MM y montos con coma', () => {
    const r = csvToDrafts('Fecha,Descripción,Monto\n25/09/2026,"Supermercado, centro","-45,90"\n03/10/2026,Nómina,"2.450,00"\n');
    expect(r.errors).toEqual([]);
    expect(r.drafts).toEqual([
      { date: '2026-09-25', name: 'Supermercado, centro', amount: -4590, category: undefined, account: undefined },
      { date: '2026-10-03', name: 'Nómina', amount: 245000, category: undefined, account: undefined },
    ]);
  });
  it('informa columnas faltantes', () => {
    expect(csvToDrafts('foo,bar\n1,2').errors[0]).toMatch(/Faltan columnas/);
  });
});

describe('demo', () => {
  it('genera datos coherentes y recurrentes detectados', () => {
    const d = buildDemo('2026-10-17');
    expect(d.transactions.length).toBeGreaterThan(200);
    expect(d.transactions.every((t) => t.date <= '2026-10-17')).toBe(true);
    expect(d.recurring.length).toBeGreaterThanOrEqual(8);
    expect(d.transactions.some((t) => t.categoryId === 'coffee')).toBe(true); // regla de demo aplicada
    const p = computePace(d, '2026-10', '2026-10-17');
    expect(p.limit).toBeGreaterThan(0);
    expect(p.projected).toBeGreaterThanOrEqual(p.actual);
  });
});
