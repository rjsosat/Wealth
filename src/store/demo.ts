import type { AppData, Budget, ISODate, Recurring, Transaction } from '../model';
import { uid } from '../model';
import { addDays, addMonthsClamped, daysInMonth, monthOf, shiftMonth, toISO, parseISO } from '../lib/dates';
import { detectRecurring } from '../logic/recurring';
import { applyRules } from '../logic/rules';
import { netWorth } from '../logic/goals';
import { emptyData } from './defaults';

/** PRNG determinista para que la demo sea estable. */
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Datos ficticios: todos los comercios y montos son inventados. */
export function buildDemo(today: ISODate): AppData {
  const rand = rng(20261017);
  const between = (min: number, max: number) => Math.round((min + rand() * (max - min)) * 100);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const data = emptyData();

  const checking = { id: uid(), name: 'Cuenta corriente', kind: 'checking' as const, balance: 325_040, includeInNetWorth: true };
  const savings = { id: uid(), name: 'Cuenta de ahorro', kind: 'savings' as const, balance: 1_240_000, includeInNetWorth: true };
  const card = { id: uid(), name: 'Tarjeta de crédito', kind: 'credit' as const, balance: -118_075, includeInNetWorth: true };
  const loan = { id: uid(), name: 'Préstamo del auto', kind: 'loan' as const, balance: -890_000, includeInNetWorth: true };
  const invest = { id: uid(), name: 'Inversiones', kind: 'investment' as const, balance: 2_150_000, includeInNetWorth: true };
  data.accounts = [checking, savings, card, loan, invest];

  data.rules = [
    { id: uid(), priority: 1, enabled: true, match: { nameContains: 'cafe' }, actions: { categoryId: 'coffee' } },
    { id: uid(), priority: 2, enabled: true, match: { nameContains: 'taxi' }, actions: { categoryId: 'transport' } },
  ];

  const txns: Transaction[] = [];
  const add = (date: ISODate, name: string, amount: number, categoryId: string, accountId = card.id) => {
    if (date > today) return;
    txns.push({ id: uid(), date, name, originalName: name, amount, accountId, categoryId, ignored: 'none' });
  };

  const startMonth = shiftMonth(monthOf(today), -4);
  // Sueldo quincenal (cada 14 días) desde un viernes cercano al inicio.
  let payday = addDays(`${startMonth}-01`, 4);
  while (payday <= today) { add(payday, 'Nómina Empresa Andina', 245_000, 'salary', checking.id); payday = addDays(payday, 14); }

  for (let k = 0; k <= 4; k++) {
    const m = shiftMonth(startMonth, k);
    const day = (d: number) => `${m}-${String(Math.min(d, daysInMonth(m))).padStart(2, '0')}`;
    add(day(1), 'Inmobiliaria Los Robles', -115_000, 'housing', checking.id);
    add(day(2), 'Transferencia a ahorro', -30_000, 'transfer', checking.id);
    add(day(3), 'Gimnasio Central', -3_500, 'fun');
    add(day(5), 'CineStream', -1_299, 'subscriptions');
    add(day(8), 'Electra Norte', -between(58, 96), 'utilities', checking.id);
    add(day(12), 'Fibranet Hogar', -4_500, 'phone', checking.id);
    add(day(18), 'Móvil Plus', -2_500, 'phone');
    add(day(20), 'Pago tarjeta de crédito', -60_000, 'card-payment', checking.id);
    add(day(21), 'SonoraBox', -999, 'subscriptions');
    add(day(26), 'Seguros Atlas', -11_000, 'insurance', checking.id);
    const dim = daysInMonth(m);
    for (let d = 1; d <= dim; d++) {
      const date = day(d);
      if (rand() < 0.28) add(date, pick(['Supermercado La Huerta', 'Mercado Fresco']), -between(28, 125), 'groceries');
      if (rand() < 0.3) add(date, pick(['Café Aroma', 'Café del Parque']), -between(3.2, 6.8), 'uncategorized');
      if (rand() < 0.16) add(date, pick(['Trattoria Nonna', 'Sushi Koi', 'Taquería El Sol', 'Parrilla Don Tito']), -between(16, 68), 'restaurants');
      if (rand() < 0.1) add(date, 'Gasolinera Ruta 9', -between(35, 62), 'transport');
      if (rand() < 0.06) add(date, 'Taxi Ciudad', -between(8, 22), 'uncategorized');
      if (rand() < 0.07) add(date, pick(['Mercadia Online', 'Tienda Nube Azul', 'Librería Central']), -between(18, 140), 'shopping');
      if (rand() < 0.03) add(date, 'Farmacia Vida', -between(9, 45), 'health');
      if (rand() < 0.03) add(date, 'Cine Plaza', -between(12, 30), 'fun');
    }
    if (k === 2) add(day(14), 'Reembolso de seguro', 8_500, 'other-income', checking.id);
  }
  data.transactions = txns.map((t) => applyRules(t, data.rules)).sort((a, b) => b.date.localeCompare(a.date));

  // Recurrentes detectados automáticamente y aceptados en la demo.
  const cands = detectRecurring(data.transactions, data.categories, new Set(), new Set(), today);
  const recurring: Recurring[] = cands.map((c) => ({
    id: uid(), name: c.name, amount: c.amount, frequency: c.frequency, nextDate: c.nextDate, categoryId: c.categoryId,
    bucket: c.bucket, active: true, manual: false, estimate: c.estimate, matchKey: c.matchKey,
  }));
  const link = new Map<string, string>();
  cands.forEach((c, i) => c.transactionIds.forEach((id) => link.set(id, recurring[i].id)));
  data.transactions = data.transactions.map((t) => (link.has(t.id) ? { ...t, recurringId: link.get(t.id) } : t));
  data.recurring = recurring;

  const budget = (month: string): Budget => ({
    month, income: 490_000, bills: 150_000, everythingElse: 25_000,
    items: [
      { categoryId: 'groceries', amount: 55_000 }, { categoryId: 'restaurants', amount: 25_000 },
      { categoryId: 'coffee', amount: 6_000 }, { categoryId: 'transport', amount: 20_000 },
      { categoryId: 'shopping', amount: 20_000 }, { categoryId: 'fun', amount: 8_000 },
      { categoryId: 'subscriptions', amount: 2_500 },
    ],
  });
  data.budgets = [budget(shiftMonth(monthOf(today), -1)), budget(monthOf(today))];

  data.goals = [
    { id: uid(), name: 'Fondo de emergencia', emoji: '🛟', target: 1_000_000, saved: 420_000, targetDate: addMonthsClamped(today, 10),
      contributions: [{ date: addDays(today, -40), amount: 30_000 }, { date: addDays(today, -10), amount: 30_000 }] },
    { id: uid(), name: 'Viaje a Japón', emoji: '🗾', target: 350_000, saved: 90_000, targetDate: addMonthsClamped(today, 8), contributions: [] },
  ];

  const now = netWorth(data.accounts);
  const snaps = [];
  for (let w = 26; w >= 0; w--) {
    const date = toISO(new Date(parseISO(today).getTime() - w * 7 * 86_400_000));
    const drift = 1 - w * 0.012 + (rand() - 0.5) * 0.02;
    snaps.push({ date, assets: Math.round(now.assets * drift), debts: Math.round(now.debts * (1 + w * 0.01)) });
  }
  data.snapshots = snaps;
  return data;
}
