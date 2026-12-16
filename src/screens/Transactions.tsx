import { useMemo, useState } from 'react';
import type { Transaction } from '../model';
import { useLookups, useStore } from '../store/store';
import { useNav } from '../ui/nav';
import { CatBadge, Empty, Header, Money } from '../ui/kit';
import { dayLabel, monthLabel, monthRange, inRange } from '../lib/dates';
import { AddTransactionSheet } from './TransactionSheet';

const PAGE = 80;

export function Transactions() {
  const { data, today, mode } = useStore();
  const { cat, acc } = useLookups();
  const nav = useNav();
  const f = nav.txnFilter;
  const [adding, setAdding] = useState(false);
  const [limit, setLimit] = useState(PAGE);

  const list = useMemo(() => {
    const q = (f.query ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const range = f.month ? monthRange(f.month) : null;
    const splitParents = new Set(data.transactions.filter((t) => t.splitParentId).map((t) => t.splitParentId));
    return data.transactions.filter((t) => {
      // El original de un movimiento dividido se oculta: lo representan sus partes.
      if (splitParents.has(t.id)) return false;
      if (f.categoryId && t.categoryId !== f.categoryId) return false;
      if (f.accountId && t.accountId !== f.accountId) return false;
      if (range && !inRange(t.date, range)) return false;
      if (q) {
        const hay = `${t.name} ${t.originalName} ${t.note ?? ''}`.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.transactions, f]);

  const groups = useMemo(() => {
    const out: { date: string; items: Transaction[]; total: number }[] = [];
    for (const t of list.slice(0, limit)) {
      const g = out[out.length - 1];
      if (g && g.date === t.date) { g.items.push(t); g.total += t.amount; } else out.push({ date: t.date, items: [t], total: t.amount });
    }
    return out;
  }, [list, limit]);

  const activeChips: [string, () => void][] = [];
  if (f.categoryId) activeChips.push([`${cat.get(f.categoryId)?.emoji ?? ''} ${cat.get(f.categoryId)?.name ?? 'Categoría'}`, () => nav.setTxnFilter({ ...f, categoryId: undefined })]);
  if (f.month) activeChips.push([monthLabel(f.month), () => nav.setTxnFilter({ ...f, month: undefined })]);
  if (f.accountId) activeChips.push([acc.get(f.accountId)?.name ?? 'Cuenta', () => nav.setTxnFilter({ ...f, accountId: undefined })]);

  return (
    <>
      <Header title="Movimientos" right={mode === 'local' && <button className="icon-btn filled" aria-label="Agregar movimiento" onClick={() => setAdding(true)}>＋</button>} />
      <input className="search" type="search" placeholder="Buscar" value={f.query ?? ''} enterKeyHint="search"
        onChange={(e) => nav.setTxnFilter({ ...f, query: e.target.value })} />
      <div className="chips">
        {activeChips.map(([label, clear]) => <button key={label} className="chip on" onClick={clear}>{label} ✕</button>)}
        {!f.month && <button className="chip" onClick={() => nav.setTxnFilter({ ...f, month: today.slice(0, 7) })}>Este mes</button>}
        {data.accounts.filter((a) => a.id !== f.accountId).slice(0, 4).map((a) => (
          <button key={a.id} className="chip" onClick={() => nav.setTxnFilter({ ...f, accountId: a.id })}>{a.name}</button>
        ))}
      </div>

      {list.length === 0 && <Empty emoji="🔍" title="No hay movimientos">Prueba con otro filtro o agrega uno con ＋.</Empty>}
      {groups.map((g) => (
        <div key={g.date}>
          <div className="day-head"><span>{dayLabel(g.date, today)}</span><span className="num"><Money c={g.total} sign /></span></div>
          <div className="card flush">
            {g.items.map((t) => {
              const c = cat.get(t.categoryId);
              return (
                <button className="row" key={t.id} onClick={() => nav.openTxn(t.id)} style={t.ignored !== 'none' ? { opacity: 0.55 } : undefined}>
                  <CatBadge cat={c} />
                  <div className="grow">
                    <div className="title">{t.name}</div>
                    <div className="sub">
                      {c?.name ?? 'Sin categoría'}
                      {t.recurringId ? ' · 🔁' : ''}
                      {t.ignored === 'budget' ? ' · fuera del presupuesto' : t.ignored === 'everything' ? ' · ignorado' : ''}
                      {t.pending ? ' · pendiente' : ''}
                    </div>
                  </div>
                  <div className={`amount ${t.amount > 0 ? 'pos' : ''}`}><Money c={t.amount} sign /></div>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {list.length > limit && <button className="btn secondary" style={{ marginTop: 12 }} onClick={() => setLimit((l) => l + PAGE)}>Mostrar más</button>}
      {adding && <AddTransactionSheet onClose={() => setAdding(false)} />}
    </>
  );
}
