import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { Account, AppData, Budget, Category, Cents, Goal, ISODate, Recurring, Rule, Settings, Transaction } from '../model';
import { uid } from '../model';
import { todayISO } from '../lib/dates';
import { applyRules } from '../logic/rules';
import { netWorth, upsertSnapshot } from '../logic/goals';
import { rollForward, type RecurringCandidate } from '../logic/recurring';
import { csvToDrafts, dedupeKey } from '../logic/csv';
import { loadData, loadKey, requestPersistence, saveData, saveKey } from './db';
import { emptyData } from './defaults';
import { buildDemo } from './demo';
import { supabase } from '../remote/client';
import { composeAppData, isCardPayment, resolveRows, type RemoteOwned, type RemoteRaw, type TxRow } from '../remote/mapping';
import { editing, type TransferInput, type TxInput } from '../remote/editing';
import type { AccountDetails, AccountSettingsRow, LedgerAccount } from '../remote/ledger';
import type { ReviewRow } from '../remote/review';
import { loadRemote, writes } from '../remote/repo';
import { toast } from '../ui/toast';
import { Login } from '../screens/Login';

const byDateDesc = (a: Transaction, b: Transaction) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id);

export interface Actions {
  addTransaction(t: Omit<Transaction, 'id' | 'originalName' | 'ignored'> & Partial<Pick<Transaction, 'ignored'>>): void;
  updateTransaction(id: string, patch: Partial<Transaction>): void;
  deleteTransaction(id: string): void;
  splitTransaction(id: string, parts: { amount: Cents; categoryId: string }[]): void;
  upsertRecurring(r: Recurring): void;
  deleteRecurring(id: string): void;
  acceptCandidates(c: RecurringCandidate[]): void;
  dismissCandidate(matchKey: string): void;
  upsertBudget(b: Budget): void;
  upsertRule(r: Rule): void;
  deleteRule(id: string): void;
  /** Aplica las reglas (más una nueva opcional, que también se guarda) a todo el historial. */
  applyRulesToAll(extra?: Rule): number;
  upsertGoal(g: Goal): void;
  deleteGoal(id: string): void;
  moveGoalMoney(id: string, amount: Cents): void;
  upsertAccount(a: Account): void;
  deleteAccount(id: string): void;
  upsertCategory(c: Category): void;
  setSettings(p: Partial<Settings>): void;
  importCSV(text: string, accountId: string): { added: number; skipped: number; errors: string[] };
  loadDemo(): void;
  resetAll(): void;
  replaceAll(d: AppData): void;
}

export interface RemoteStatus {
  email: string | null;
  syncing: boolean;
  error: string | null;
  lastSync: string | null;
  reload(): void;
  signOut(): void;
}

/** Edición de los movimientos y cuentas guardados en Supabase. Cada acción devuelve si se guardó. */
export interface Ledger {
  rows: Map<string, ReviewRow>;
  accounts: LedgerAccount[];
  rules: RemoteRaw['rules'];
  dismissedPairs: Set<string>;
  categoryIds: Set<string>;
  transferCategoryId: string;
  create(t: TxInput): Promise<boolean>;
  edit(id: string, t: TxInput): Promise<boolean>;
  transfer(i: TransferInput): Promise<boolean>;
  convertToTransfer(id: string, side: 'out' | 'in', i: TransferInput): Promise<boolean>;
  markTransfer(outId: string, inId: string): Promise<boolean>;
  categorize(items: { id: string; categoryId: string; title?: string }[]): Promise<boolean>;
  remove(ids: string[]): Promise<boolean>;
  restore(ids: string[]): Promise<boolean>;
  addRule(pattern: string, title: string, categoryId: string): Promise<boolean>;
  dismissPair(key: string): Promise<boolean>;
  saveAccount(a: { id?: string; name: string; kind: Account['kind']; currency: string; include: boolean; aliases: string[]; details: AccountDetails; balance: Cents | null }): Promise<boolean>;
}

interface Store {
  data: AppData;
  ready: boolean;
  today: ISODate;
  actions: Actions;
  mode: 'local' | 'remote';
  remote: RemoteStatus | null;
  /** Solo en modo remoto. */
  ledger: Ledger | null;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('StoreProvider ausente');
  return s;
}

function useToday() {
  const [today, setToday] = useState(todayISO);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') setToday(todayISO()); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  return today;
}

const replaceById = <T extends { id: string }>(list: T[], item: T) =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [...list, item];

export function StoreProvider({ children }: { children: ReactNode }) {
  return supabase ? <RemoteStoreProvider>{children}</RemoteStoreProvider> : <LocalStoreProvider>{children}</LocalStoreProvider>;
}

// ======================================================================
// Modo local: IndexedDB en el dispositivo (comportamiento original).
// ======================================================================

function hydrate(d: AppData, today: ISODate): AppData {
  return { ...emptyData(), ...d, recurring: d.recurring.map((r) => (r.active ? rollForward(r, today) : r)) };
}

function LocalStoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppData>(emptyData);
  const [ready, setReady] = useState(false);
  const today = useToday();
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    let alive = true;
    loadData().then((d) => {
      if (!alive) return;
      setData(d ? hydrate(d, todayISO()) : buildDemo(todayISO()));
      setReady(true);
      void requestPersistence();
    });
    return () => { alive = false; };
  }, []);

  // R6: guarda cada cambio (con un pequeño debounce para ráfagas de edición).
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => void saveData(data), 200);
    return () => clearTimeout(t);
  }, [data, ready]);

  const set = useCallback((fn: (d: AppData) => AppData) => setData((d) => fn(d)), []);

  const withSnapshot = (d: AppData): AppData => {
    const nw = netWorth(d.accounts);
    return { ...d, snapshots: upsertSnapshot(d.snapshots, { date: todayISO(), assets: nw.assets, debts: nw.debts }) };
  };

  const actions = useMemo<Actions>(() => ({
    addTransaction: (t) => set((d) => {
      const tx = applyRules({ ignored: 'none', ...t, id: uid(), originalName: t.name }, d.rules);
      return { ...d, transactions: [tx, ...d.transactions].sort(byDateDesc) };
    }),
    updateTransaction: (id, patch) => set((d) => ({
      ...d, transactions: d.transactions.map((t) => (t.id === id ? { ...t, ...patch } : t)).sort(byDateDesc),
    })),
    deleteTransaction: (id) => set((d) => ({
      ...d, transactions: d.transactions.filter((t) => t.id !== id && t.splitParentId !== id),
    })),
    splitTransaction: (id, parts) => set((d) => {
      const parent = d.transactions.find((t) => t.id === id);
      if (!parent) return d;
      const children = parts.map((p, i) => ({
        ...parent, id: uid(), amount: p.amount, categoryId: p.categoryId, splitParentId: parent.id,
        name: `${parent.name} (${i + 1}/${parts.length})`, ruleIds: undefined,
      }));
      const rest = d.transactions.map((t) => (t.id === id ? { ...t, ignored: 'everything' as const } : t));
      return { ...d, transactions: [...rest, ...children].sort(byDateDesc) };
    }),
    upsertRecurring: (r) => set((d) => ({ ...d, recurring: replaceById(d.recurring, r) })),
    deleteRecurring: (id) => set((d) => ({
      ...d,
      recurring: d.recurring.filter((r) => r.id !== id),
      transactions: d.transactions.map((t) => (t.recurringId === id ? { ...t, recurringId: undefined } : t)),
    })),
    acceptCandidates: (cands) => set((d) => {
      const created = cands.map(candidateToRecurring);
      const link = new Map<string, string>();
      cands.forEach((c, i) => c.transactionIds.forEach((id) => link.set(id, created[i].id)));
      return {
        ...d, recurring: [...d.recurring, ...created],
        transactions: d.transactions.map((t) => (link.has(t.id) ? { ...t, recurringId: link.get(t.id) } : t)),
      };
    }),
    dismissCandidate: (key) => set((d) => ({ ...d, dismissedRecurring: [...new Set([...d.dismissedRecurring, key])] })),
    upsertBudget: (b) => set((d) => ({ ...d, budgets: [...d.budgets.filter((x) => x.month !== b.month), b] })),
    upsertRule: (r) => set((d) => ({ ...d, rules: replaceById(d.rules, r) })),
    deleteRule: (id) => set((d) => ({ ...d, rules: d.rules.filter((r) => r.id !== id) })),
    applyRulesToAll: (extra) => {
      const d = dataRef.current;
      const rules = extra ? [...d.rules.filter((r) => r.id !== extra.id), extra] : d.rules;
      let changed = 0;
      const transactions = d.transactions.map((t) => {
        if (t.splitParentId) return t;
        const n = applyRules(t, rules);
        if (n.categoryId !== t.categoryId || n.name !== t.name || n.ignored !== t.ignored) changed++;
        return n;
      });
      const next = { ...d, rules, transactions };
      dataRef.current = next;
      setData(next);
      return changed;
    },
    upsertGoal: (g) => set((d) => ({ ...d, goals: replaceById(d.goals, g) })),
    deleteGoal: (id) => set((d) => ({ ...d, goals: d.goals.filter((g) => g.id !== id) })),
    moveGoalMoney: (id, amount) => set((d) => ({ ...d, goals: d.goals.map((g) => (g.id === id ? moveMoney(g, amount) : g)) })),
    upsertAccount: (a) => set((d) => withSnapshot({ ...d, accounts: replaceById(d.accounts, a) })),
    deleteAccount: (id) => set((d) => withSnapshot({ ...d, accounts: d.accounts.filter((a) => a.id !== id) })),
    upsertCategory: (c) => set((d) => ({ ...d, categories: replaceById(d.categories, c) })),
    setSettings: (p) => set((d) => ({ ...d, settings: { ...d.settings, ...p } })),
    importCSV: (text, accountId) => {
      const { drafts, errors } = csvToDrafts(text);
      const d = dataRef.current;
      const seen = new Set(d.transactions.map(dedupeKey));
      const byName = new Map(d.categories.map((c) => [c.name.toLowerCase(), c.id]));
      const accByName = new Map(d.accounts.map((a) => [a.name.toLowerCase(), a.id]));
      const fresh: Transaction[] = [];
      let skipped = 0;
      for (const dr of drafts) {
        const key = dedupeKey(dr);
        if (seen.has(key)) { skipped++; continue; }
        seen.add(key);
        fresh.push(applyRules({
          id: uid(), date: dr.date, name: dr.name, originalName: dr.name, amount: dr.amount, ignored: 'none',
          accountId: (dr.account && accByName.get(dr.account.toLowerCase())) || accountId,
          categoryId: (dr.category && byName.get(dr.category.toLowerCase())) || (dr.amount > 0 ? 'other-income' : 'uncategorized'),
        }, d.rules));
      }
      set((x) => ({ ...x, transactions: [...fresh, ...x.transactions].sort(byDateDesc) }));
      return { added: fresh.length, skipped, errors };
    },
    loadDemo: () => setData(buildDemo(todayISO())),
    resetAll: () => setData(emptyData()),
    replaceAll: (d) => setData(hydrate(d, todayISO())),
  }), [set]);

  const value = useMemo<Store>(() => ({ data, ready, today, actions, mode: 'local', remote: null, ledger: null }), [data, ready, today, actions]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const candidateToRecurring = (c: RecurringCandidate): Recurring => ({
  id: uid(), name: c.name, amount: c.amount, frequency: c.frequency, nextDate: c.nextDate, categoryId: c.categoryId,
  bucket: c.bucket, active: true, manual: false, estimate: c.estimate, matchKey: c.matchKey,
});

function moveMoney(g: Goal, amount: Cents): Goal {
  const saved = g.saved + amount;
  if (saved < 0) return g;
  return { ...g, saved, contributions: [...g.contributions, { date: todayISO(), amount }] };
}

// ======================================================================
// Modo remoto: Supabase.
// ======================================================================

interface RemoteCache { raw: RemoteRaw; owned: RemoteOwned; savedAt: string }

function RemoteStoreProvider({ children }: { children: ReactNode }) {
  const db = supabase!;
  const today = useToday();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [raw, setRaw] = useState<RemoteRaw | null>(null);
  const [owned, setOwned] = useState<RemoteOwned | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const ownedRef = useRef(owned);
  ownedRef.current = owned;
  const rawRef = useRef(raw);
  rawRef.current = raw;

  useEffect(() => {
    db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = db.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, [db]);

  const reload = useCallback(async () => {
    setSyncing(true);
    setError(null);
    try {
      const fresh = await loadRemote(db);
      setRaw(fresh.raw);
      setOwned(fresh.owned);
      const savedAt = new Date().toISOString();
      setLastSync(savedAt);
      void saveKey<RemoteCache>('remote-cache', { ...fresh, savedAt });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  }, [db]);

  useEffect(() => {
    if (!session) return;
    let alive = true;
    // Muestra primero la copia offline, luego sincroniza.
    loadKey<RemoteCache>('remote-cache').then((c) => {
      if (!alive) return;
      if (c && !rawRef.current) { setRaw(c.raw); setOwned(c.owned); setLastSync(c.savedAt); }
      void reload();
      void requestPersistence();
    });
    return () => { alive = false; };
  }, [session, reload]);

  // Mantiene la copia offline al día con los cambios propios.
  useEffect(() => {
    if (!raw || !owned) return;
    const t = setTimeout(() => void saveKey<RemoteCache>('remote-cache', { raw, owned, savedAt: lastSync ?? new Date().toISOString() }), 300);
    return () => clearTimeout(t);
  }, [raw, owned, lastSync]);

  const data = useMemo(() => {
    if (!raw || !owned) return emptyData();
    const composed = composeAppData(raw, owned, today);
    return { ...composed, recurring: composed.recurring.map((r) => (r.active ? rollForward(r, today) : r)) };
  }, [raw, owned, today]);
  const dataRef = useRef(data);
  dataRef.current = data;

  const actions = useMemo<Actions>(() => {
    const w = writes(db);
    const save = (p: Promise<void>) => p.catch((e: unknown) => toast(`No se pudo guardar: ${e instanceof Error ? e.message : e}`));
    const patchOwned = (fn: (o: RemoteOwned) => RemoteOwned) => setOwned((o) => (o ? fn(o) : o));
    const categoryIds = () => new Set((rawRef.current?.categories ?? []).map((c) => c.id));
    // En modo remoto estas ediciones pasan por `ledger`; aquí solo queda lo que aún no se puede cambiar.
    const readOnly = (what: string) => () => toast(`${what[0].toUpperCase()}${what.slice(1)} no se editan desde aquí.`);
    const txRO = readOnly('los movimientos');
    return {
      addTransaction: txRO,
      updateTransaction: txRO,
      deleteTransaction: txRO,
      splitTransaction: txRO,
      upsertRule: readOnly('las reglas'),
      deleteRule: readOnly('las reglas'),
      applyRulesToAll: () => { readOnly('las reglas')(); return 0; },
      upsertAccount: readOnly('las cuentas'),
      deleteAccount: readOnly('las cuentas'),
      upsertCategory: readOnly('las categorías'),
      importCSV: () => ({ added: 0, skipped: 0, errors: ['Solo lectura: la importación está desactivada mientras Wealth usa Supabase.'] }),
      loadDemo: readOnly('los datos'),
      resetAll: readOnly('los datos'),
      replaceAll: readOnly('los datos'),

      upsertRecurring: (r) => { patchOwned((o) => ({ ...o, recurring: replaceById(o.recurring, r) })); save(w.upsertRecurring([r], categoryIds())); },
      deleteRecurring: (id) => { patchOwned((o) => ({ ...o, recurring: o.recurring.filter((r) => r.id !== id) })); save(w.deleteRecurring(id)); },
      acceptCandidates: (cands) => {
        const created = cands.map(candidateToRecurring);
        patchOwned((o) => ({ ...o, recurring: [...o.recurring, ...created] }));
        save(w.upsertRecurring(created, categoryIds()));
      },
      dismissCandidate: (key) => { patchOwned((o) => ({ ...o, dismissed: [...new Set([...o.dismissed, key])] })); save(w.dismiss(key)); },
      upsertBudget: (b) => {
        const current = dataRef.current.budgets.find((x) => x.month === b.month);
        if (JSON.stringify(current?.items ?? []) !== JSON.stringify(b.items)) {
          toast('Los límites por categoría vienen de tu base (solo lectura). Se guardaron ingreso, facturas y resto.');
        }
        const target = { month: b.month, income_cents: b.income, bills_cents: b.bills, everything_else_cents: b.everythingElse };
        patchOwned((o) => ({ ...o, targets: [...o.targets.filter((t) => t.month !== b.month), target] }));
        save(w.saveTargets(b));
      },
      upsertGoal: (g) => { patchOwned((o) => ({ ...o, goals: replaceById(o.goals, g) })); save(w.upsertGoal(g)); },
      deleteGoal: (id) => { patchOwned((o) => ({ ...o, goals: o.goals.filter((g) => g.id !== id) })); save(w.deleteGoal(id)); },
      moveGoalMoney: (id, amount) => {
        const g = ownedRef.current?.goals.find((x) => x.id === id);
        if (!g) return;
        const next = moveMoney(g, amount);
        if (next === g) return;
        patchOwned((o) => ({ ...o, goals: replaceById(o.goals, next) }));
        save(w.upsertGoal(next));
      },
      setSettings: (p) => {
        const next = { ...(ownedRef.current?.settings ?? {}), ...p } as Settings;
        patchOwned((o) => ({ ...o, settings: next }));
        save(w.saveSettings(next));
      },
    };
  }, [db]);

  const ledger = useMemo<Ledger | null>(() => {
    if (!raw || !owned) return null;
    const { rows, accounts } = resolveRows(raw, owned);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const e = editing(db);
    const attempt = async (fn: () => Promise<void>): Promise<boolean> => {
      try { await fn(); return true; } catch (err) {
        toast(`No se pudo guardar: ${err instanceof Error ? err.message : err}`);
        return false;
      }
    };
    const merge = (changed: TxRow[]) => setRaw((r) => {
      if (!r) return r;
      const ids = new Set(changed.map((c) => c.id));
      return { ...r, transactions: [...r.transactions.filter((t) => !ids.has(t.id)), ...changed] };
    });
    const need = (id: string) => {
      const row = byId.get(id);
      if (!row) throw new Error('El movimiento ya no existe.');
      return row;
    };
    const transferCategoryId = raw.categories.find((c) => c.type.toLowerCase() === 'transfer' && !isCardPayment(c.name))?.id ?? 'uncategorized';
    return {
      rows: byId, accounts, rules: raw.rules, transferCategoryId,
      dismissedPairs: new Set(owned.dismissedPairs ?? []),
      categoryIds: new Set(raw.categories.map((c) => c.id)),
      create: (t) => attempt(async () => merge([await e.create(t)])),
      edit: (id, t) => attempt(async () => merge([await e.edit(need(id), t)])),
      transfer: (i) => attempt(async () => merge(await e.createTransfer(i))),
      convertToTransfer: (id, side, i) => attempt(async () => merge(await e.convertToTransfer(need(id), side, i))),
      markTransfer: (a, b) => attempt(async () => merge(await e.markTransfer(need(a), need(b), need(a), transferCategoryId))),
      categorize: (items) => attempt(async () => {
        const results = await Promise.allSettled(items.map((i) => e.categorize(i.id, i.categoryId, i.title)));
        merge(results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])));
        const failed = results.filter((r) => r.status === 'rejected').length;
        if (failed) throw new Error(`${failed} de ${items.length} movimientos no se actualizaron.`);
      }),
      remove: (ids) => attempt(async () => {
        await e.remove(ids);
        setRaw((r) => (r ? { ...r, transactions: r.transactions.filter((t) => !ids.includes(t.id)) } : r));
      }),
      restore: (ids) => attempt(async () => merge(await e.restore(ids))),
      addRule: (pattern, title, categoryId) => attempt(async () => {
        const rule = await e.addRule(pattern, title, categoryId);
        setRaw((r) => (r ? { ...r, rules: [...r.rules, rule] } : r));
      }),
      dismissPair: (key) => attempt(async () => {
        await e.dismissPair(key);
        setOwned((o) => (o ? { ...o, dismissedPairs: [...(o.dismissedPairs ?? []), key] } : o));
      }),
      saveAccount: (a) => attempt(async () => {
        let id = a.id;
        if (!id) {
          const row = await e.addAccount(a.name, a.kind);
          id = row.id;
          setRaw((r) => (r ? { ...r, accounts: [...r.accounts, row] } : r));
        }
        const d = a.details;
        const settings: AccountSettingsRow = {
          account_id: id, currency: a.currency, include_in_net_worth: a.include, aliases: a.aliases, kind: a.kind, subtype: d.subtype ?? null,
          annual_rate: d.annualRate ?? null, credit_limit_cents: d.creditLimit ?? null, closing_day: d.closingDay ?? null,
          payment_day: d.paymentDay ?? null, monthly_payment_cents: d.monthlyPayment ?? null,
        };
        await e.saveAccountSettings(settings);
        setOwned((o) => (o ? { ...o, accountSettings: [...(o.accountSettings ?? []).filter((x) => x.account_id !== id), settings] } : o));
        if (a.balance != null) {
          const balance = await e.setBalance(id, a.balance);
          setOwned((o) => (o ? { ...o, balances: [...(o.balances ?? []), balance] } : o));
        }
      }),
    };
  }, [raw, owned, db]);

  const remote = useMemo<RemoteStatus>(() => ({
    email: session?.user.email ?? null,
    syncing,
    error,
    lastSync,
    reload: () => void reload(),
    signOut: () => {
      void saveKey('remote-cache', null);
      setRaw(null);
      setOwned(null);
      void db.auth.signOut();
    },
  }), [session, syncing, error, lastSync, reload, db]);

  const value = useMemo<Store>(
    () => ({ data, ready: !!raw && !!owned, today, actions, mode: 'remote', remote, ledger }),
    [data, raw, owned, today, actions, remote, ledger],
  );

  if (session === undefined) return <div className="empty" style={{ paddingTop: 80 }}>Cargando…</div>;
  if (!session) return <Login client={db} />;
  if (!raw && error) {
    return (
      <div className="empty" style={{ paddingTop: 80 }}>
        <div className="e">⚠️</div>
        <p>No se pudo cargar tu información.</p>
        <p className="small muted">{error}</p>
        <button className="btn" onClick={() => void reload()}>Reintentar</button>
      </div>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Atajos de lectura usados por varias pantallas. */
export function useLookups() {
  const { data } = useStore();
  return useMemo(() => ({
    cat: new Map(data.categories.map((c) => [c.id, c])),
    acc: new Map(data.accounts.map((a) => [a.id, a])),
    rec: new Map(data.recurring.map((r) => [r.id, r])),
  }), [data.categories, data.accounts, data.recurring]);
}
