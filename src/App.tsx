import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from './store/store';
import { NavCtx, type Nav, type Page, type Tab, type TxnFilter } from './ui/nav';
import { ToastHost } from './ui/kit';
import { Home } from './screens/Home';
import { Spending } from './screens/Spending';
import { Transactions } from './screens/Transactions';
import { AddTransactionSheet, TransactionSheet } from './screens/TransactionSheet';
import { LedgerSheet } from './screens/LedgerSheet';
import { Review } from './screens/Review';
import { InvestmentPage } from './screens/InvestmentPage';
import { PendingPopup } from './screens/PendingPopup';
import { Recurring } from './screens/Recurring';
import { Budget } from './screens/Budget';
import { Accounts, Goals, NetWorth } from './screens/Wealth';
import { Rules } from './screens/Rules';
import { More, SettingsScreen } from './screens/More';

const icon = (d: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);

const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: 'home', label: 'Inicio', icon: icon(<><path d="M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" /></>) },
  { id: 'spending', label: 'Gastos', icon: icon(<><path d="M12 3a9 9 0 1 0 9 9h-9z" /><path d="M15 3.5A9 9 0 0 1 20.5 9H15z" /></>) },
  { id: 'transactions', label: 'Movimientos', icon: icon(<><path d="M5 7h14M5 12h14M5 17h9" /></>) },
  { id: 'recurring', label: 'Recurrentes', icon: icon(<><path d="M20 12a8 8 0 0 1-13.7 5.6M4 12a8 8 0 0 1 13.7-5.6" /><path d="M18 3v4h-4M6 21v-4h4" /></>) },
  { id: 'more', label: 'Más', icon: icon(<><circle cx="5.5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="18.5" cy="12" r="1.3" /></>) },
];

const PAGES: Record<Page, () => JSX.Element> = {
  budget: Budget, networth: NetWorth, goals: Goals, rules: Rules, accounts: Accounts, settings: SettingsScreen, review: Review, investment: InvestmentPage,
};

export function App() {
  const { ready, ledger } = useStore();
  const [tab, setTabState] = useState<Tab>('home');
  const [page, setPage] = useState<Page | null>(null);
  const [txnId, setTxnId] = useState<string | null>(null);
  const [investmentId, setInvestmentId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [txnFilter, setTxnFilter] = useState<TxnFilter>({});
  const scroller = useRef<HTMLElement>(null);

  // Integra el gesto/botón "atrás" del sistema con las páginas secundarias.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      setTxnId(null);
      setAdding(false);
      setPage((e.state?.p as Page | undefined) ?? null);
      setInvestmentId((e.state?.id as string | undefined) ?? null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const setTab = useCallback((t: Tab) => {
    setTabState((prev) => {
      if (prev === t) scroller.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return t;
    });
    setPage(null);
  }, []);

  const nav = useMemo<Nav>(() => ({
    tab, setTab, page, txnFilter, setTxnFilter, investmentId,
    openInvestment: (id) => { history.pushState({ p: 'investment', id }, ''); setInvestmentId(id); setPage('investment'); },
    open: (p) => { history.pushState({ p }, ''); setPage(p); },
    back: () => { if (history.state?.p) history.back(); else setPage(null); },
    openTxn: (id) => setTxnId(id),
    addTxn: () => setAdding(true),
    showTransactions: (f) => { setTxnFilter(f); setPage(null); setTabState('transactions'); },
  }), [tab, setTab, page, txnFilter, investmentId]);

  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [tab, page]);

  const Screen = page ? PAGES[page] : { home: Home, spending: Spending, transactions: Transactions, recurring: Recurring, more: More }[tab];

  return (
    <NavCtx.Provider value={nav}>
      <div className="app">
        <main className="screen" ref={scroller}>{ready ? <Screen /> : <div className="empty">Cargando…</div>}</main>
        <nav className="tabbar" aria-label="Secciones">
          {TABS.map((t) => (
            <button key={t.id} className={`tab${t.id === tab ? ' active' : ''}`} aria-current={t.id === tab ? 'page' : undefined}
              onClick={() => setTab(t.id)}>
              {t.icon}<span>{t.label}</span>
            </button>
          ))}
        </nav>
        {txnId && (ledger ? <LedgerSheet key={txnId} ledger={ledger} id={txnId} onClose={() => setTxnId(null)} /> : <TransactionSheet id={txnId} onClose={() => setTxnId(null)} />)}
        {adding && (ledger ? <LedgerSheet ledger={ledger} id={null} onClose={() => setAdding(false)} /> : <AddTransactionSheet onClose={() => setAdding(false)} />)}
        <PendingPopup busy={!!txnId || adding || !!page} />
        <ToastHost />
      </div>
    </NavCtx.Provider>
  );
}
