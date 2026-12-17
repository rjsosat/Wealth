import { createContext, useContext } from 'react';
import type { MonthKey } from '../model';

export type Tab = 'home' | 'spending' | 'transactions' | 'recurring' | 'more';
export type Page = 'budget' | 'networth' | 'goals' | 'rules' | 'accounts' | 'settings' | 'review' | 'investment';

export interface TxnFilter {
  query?: string;
  categoryId?: string;
  accountId?: string;
  month?: MonthKey;
  showIgnored?: boolean;
}

export interface Nav {
  tab: Tab;
  setTab(t: Tab): void;
  /** Abre una página secundaria (se apila sobre la tab actual). */
  open(p: Page): void;
  back(): void;
  page: Page | null;
  /** Página de una cuenta de inversión. */
  openInvestment(accountId: string): void;
  investmentId: string | null;
  openTxn(id: string): void;
  /** Abre el formulario de alta. */
  addTxn(): void;
  showTransactions(f: TxnFilter): void;
  txnFilter: TxnFilter;
  setTxnFilter(f: TxnFilter): void;
}

export const NavCtx = createContext<Nav | null>(null);
export const useNav = () => {
  const n = useContext(NavCtx);
  if (!n) throw new Error('NavCtx ausente');
  return n;
};
