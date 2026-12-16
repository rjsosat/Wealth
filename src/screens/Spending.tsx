import { useMemo, useState } from 'react';
import { useStore } from '../store/store';
import { useNav } from '../ui/nav';
import { Card, CatBadge, Header, Money, MonthSwitch, Progress } from '../ui/kit';
import { Bars, Donut } from '../ui/charts';
import { spendByCategory, spendTxns, totalIncome, totalSpend } from '../logic/spending';
import { monthLabel, monthOf, monthRange, shiftMonth } from '../lib/dates';

export function Spending() {
  const { data, today } = useStore();
  const nav = useNav();
  const [month, setMonth] = useState(monthOf(today));

  const { rows, spent, income, prevSpent, history, uncategorized } = useMemo(() => {
    const range = monthRange(month);
    const txns = spendTxns(data, range);
    const rows = spendByCategory(txns, data.categories);
    const history = [-5, -4, -3, -2, -1, 0].map((k) => {
      const m = shiftMonth(month, k);
      return { label: monthLabel(m, false).slice(0, 3), value: totalSpend(spendTxns(data, monthRange(m))), highlight: k === 0 };
    });
    return {
      rows,
      spent: totalSpend(txns),
      income: totalIncome(data, range),
      prevSpent: totalSpend(spendTxns(data, monthRange(shiftMonth(month, -1)))),
      history,
      uncategorized: txns.filter((t) => t.categoryId === 'uncategorized').length,
    };
  }, [data, month]);

  const delta = spent - prevSpent;

  return (
    <>
      <Header title="Gastos" />
      <MonthSwitch month={month} onChange={setMonth} max={monthOf(today)} />
      <Card>
        <Donut slices={rows.map((r) => ({ value: r.amount, color: r.category.color }))}>
          <div>
            <div className="small muted">Gastado</div>
            <div style={{ fontSize: 24, fontWeight: 750 }}><Money c={spent} whole /></div>
          </div>
        </Donut>
        <div className="grid2" style={{ marginTop: 14 }}>
          <div className="stat"><div className="label">Ingresos</div><div className="value pos"><Money c={income} whole /></div></div>
          <div className="stat">
            <div className="label">vs. mes anterior</div>
            <div className={`value ${delta > 0 ? 'neg' : 'pos'}`}>{delta > 0 ? '▲' : '▼'} <Money c={Math.abs(delta)} whole /></div>
          </div>
        </div>
      </Card>

      {uncategorized > 0 && (
        <Card>
          <button className="row" style={{ padding: 0, minHeight: 0 }} onClick={() => nav.showTransactions({ categoryId: 'uncategorized', month })}>
            <span className="badge" style={{ background: 'color-mix(in srgb, var(--warn) 18%, transparent)' }}>🏷️</span>
            <div className="grow"><div className="title">{uncategorized} sin categoría</div><div className="sub">Clasifícalos para un desglose más preciso</div></div>
            <span className="chev">›</span>
          </button>
        </Card>
      )}

      <Card title="Por categoría" flush>
        {rows.length === 0 && <p className="muted small" style={{ padding: '0 16px 8px' }}>Sin gastos en este mes.</p>}
        {rows.map((r) => {
          const pct = spent > 0 ? Math.round((r.amount / spent) * 100) : 0;
          return (
            <button className="row" key={r.category.id} onClick={() => nav.showTransactions({ categoryId: r.category.id, month })}>
              <CatBadge cat={r.category} />
              <div className="grow">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span className="title">{r.category.name}</span>
                  <span className="amount"><Money c={r.amount} /></span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  <div style={{ flex: 1 }}><Progress value={spent ? r.amount / spent : 0} /></div>
                  <span className="small faint num" style={{ width: 34, textAlign: 'right' }}>{pct}%</span>
                </div>
              </div>
            </button>
          );
        })}
      </Card>

      <Card title="Últimos 6 meses">
        <Bars bars={history} />
      </Card>
    </>
  );
}
